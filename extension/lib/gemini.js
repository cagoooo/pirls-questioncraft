// 直接呼叫 Google Gemini API（用老師自己的金鑰）。金鑰只會送到 generativelanguage.googleapis.com。
import { canonicalUrl, rangeLabel } from './youtube.js';
import { imagePrompt, textPrompt, videoPrompt, rewritePrompt, gradeOf, ensureParagraphs, RESPONSE_SCHEMA, REWRITE_SCHEMA, PIRLS_LEVELS, LEVEL_LABEL, expectedDistribution } from './prompt.js';

const API = 'https://generativelanguage.googleapis.com/v1beta';
const TIMEOUT_MS = 180_000;

export class GeminiError extends Error {
  constructor(message, { status, detail } = {}) {
    super(message);
    this.status = status;
    this.detail = detail;
  }
}

function friendlyError(status, detail) {
  const d = String(detail || '');
  if (status === 400 && /api key not valid|API_KEY_INVALID/i.test(d)) return '金鑰無效：請到「設定」重新貼上金鑰（注意前後不要有空白）。';
  if (status === 400 && /location is not supported|User location/i.test(d)) return '這個地區目前無法使用 Gemini 免費 API。';
  // YouTube 影片（v0.9.0）：私人、不公開、已刪除或有年齡限制的影片，Gemini 讀不到
  if (status === 400 && /youtube|video|file_uri|fileUri|file_data/i.test(d)) return `AI 讀不到這部影片：只能用「公開」的 YouTube 影片（不公開、私人、已刪除或有年齡限制的都不行）。也可能是這個 AI 模型不支援影片，可到「設定」改選 Flash 再試。（${d.slice(0, 120)}）`;
  if (status === 429 && /video|youtube/i.test(d)) return '今天的免費影片額度可能用完了（每天最多 8 小時影片），明天會自動恢復；也可以只選影片的一段再試。';
  if (status === 401 || status === 403) return '金鑰沒有使用權限：可能被停用、刪除，或限制了不能用 Gemini。請到 Google AI Studio 檢查。';
  if (status === 404) return '這個 AI 模型已停用或不存在：請到「設定」按「測試金鑰」，自動換成可用的模型。';
  if (status === 429 && /limit:\s*0\b/i.test(d)) return '這把金鑰沒有免費額度（常見於用學校信箱申請的金鑰）：請登出學校帳號，改用個人 Gmail 到 Google AI Studio 重新申請金鑰，再貼到「設定」。';
  if (status === 429) return '免費額度暫時用完：請等一分鐘再試；若一直出現，可能已達今天的上限，明天會自動恢復。（剛申請的金鑰就出現這個訊息，多半是用學校信箱申請的，請改用個人 Gmail 重新申請。）';
  if (status === 413) return '圖片太大或太多張：請減少截圖張數再試。';
  if (status >= 500) return 'Google 的 AI 伺服器忙碌中，請稍後再試。';
  return `Gemini 回傳錯誤（${status}）：${d.slice(0, 200)}`;
}

async function call(path, { key, method = 'GET', body, timeout = TIMEOUT_MS } = {}) {
  if (!key) throw new GeminiError('還沒有設定 Gemini 金鑰，請先到「設定」貼上金鑰。');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  let res;
  try {
    res = await fetch(`${API}/${path}`, {
      method,
      headers: { 'x-goog-api-key': key.trim(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
  } catch (e) {
    if (e?.name === 'AbortError') throw new GeminiError(`等太久了（超過 ${Math.round(timeout / 60000)} 分鐘），請減少截圖張數、只選影片的一段，或稍後再試。`);
    throw new GeminiError('網路連線失敗：請確認電腦有連上網路。');
  } finally {
    clearTimeout(timer);
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = json?.error?.message ?? res.statusText;
    throw new GeminiError(friendlyError(res.status, detail), { status: res.status, detail });
  }
  return json;
}

// 暫時性伺服器錯誤稍候重試兩次；額度、權限與其他錯誤立刻回報。
async function retryTemporary(action, onRetry) {
  for (let attempt = 0; ; attempt++) {
    try { return await action(); }
    catch (e) {
      if (!(e?.status >= 500 && e.status < 600) || attempt >= 2) throw e;
      onRetry?.();
      await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
    }
  }
}

/** 使用老師自己的金鑰將音訊辨識為文字。 */
export async function transcribeAudio({ key, model, mimeType, base64 }) {
  if (!model) throw new GeminiError('請先到設定頁測試金鑰並選擇模型。');
  const json = await call(`models/${model}:generateContent`, {
    key, method: 'POST', timeout: 300_000,
    body: { contents: [{ role: 'user', parts: [
      { inline_data: { mime_type: mimeType, data: base64 } },
      { text: '請將音訊中聽得見的語音完整轉成逐字稿，保留原本語言，中文使用繁體字與適當標點。無法辨識處標示「聽不清楚」，不要猜測或補充內容。只輸出逐字稿。' },
    ] }] },
  });
  const candidate = json?.candidates?.[0];
  if (candidate?.finishReason && candidate.finishReason !== 'STOP') throw new GeminiError(`音訊辨識未完成（${candidate.finishReason}），請縮短音訊後重試。`);
  const text = (candidate?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('').trim();
  if (!text) throw new GeminiError('沒有辨識到語音，請確認音訊內容或更換檔案。');
  return text;
}

/** 請 Gemini 直接讀取 YouTube 網址的聲音；不下載影片，也不依賴字幕。 */
export async function transcribeYouTube({ key, model, video }) {
  if (!model || !video?.id) throw new GeminiError('缺少 AI 模型或影片網址。');
  const json = await call(`models/${model}:generateContent`, {
    key, method: 'POST', timeout: 300_000,
    body: { contents: [{ role: 'user', parts: [videoPart(video), {
      text: '請依影片聲音完整轉錄這次提供的範圍，保留原本語言，中文使用繁體字和適當標點。只寫聽得見的語音，聽不清楚處標示「聽不清楚」，禁止根據標題或畫面猜測對話，不要摘要、翻譯或補充內容。若沒有可辨識的語音，只回覆「無法辨識語音」。',
    }] }] },
  });
  const candidate = json?.candidates?.[0];
  if (candidate?.finishReason && candidate.finishReason !== 'STOP') throw new GeminiError(`影片語音辨識未完成（${candidate.finishReason}），請縮小影片範圍後重試。`);
  const text = (candidate?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('').trim();
  if (!text || text === '無法辨識語音') throw new GeminiError('AI 沒有成功辨識這部影片的語音，請換一段影片或稍後再試。');
  return text;
}

/** 將已核對的逐字稿整理成繁體中文閱讀文章，逐字稿本身另行保存。 */
export async function articleFromTranscript({ key, model, transcript, grade = '' }) {
  if (!model || !transcript?.trim()) throw new GeminiError('請先設定模型並提供逐字稿。');
  const level = gradeOf(grade);
  const json = await call(`models/${model}:generateContent`, {
    key, method: 'POST', timeout: 180_000,
    body: { contents: [{ role: 'user', parts: [{ text: `請根據以下逐字稿整理一篇適合閱讀理解的繁體中文文章${level ? `，適合${level.label}閱讀` : ''}。逐字稿可能是其他語言，請譯成台灣常用繁體中文。保留原有事實、人物與事件順序，不得增加逐字稿沒有的資訊、猜測不清楚的內容，或把提問當作事實。將口語整理成通順、有段落的文章；只輸出文章，不加說明。\n\n<逐字稿>\n${transcript}\n</逐字稿>` }] }] },
  });
  const candidate = json?.candidates?.[0];
  if (candidate?.finishReason && candidate.finishReason !== 'STOP') throw new GeminiError(`文章整理未完成（${candidate.finishReason}），請縮短逐字稿後重試。`);
  const text = (candidate?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('').trim();
  if (!text) throw new GeminiError('AI 沒有產生文章，請再試一次。');
  return text;
}

// ---------- 模型清單 ----------
const EXCLUDE = /(tts|image|embedding|live|audio|robotics|computer-use|aqa|learnlm|gemma|vision|thinking-exp|native)/i;

function rank(name) {
  const id = name.replace(/^models\//, '');
  const lite = /flash-lite/.test(id);
  const flash = /flash/.test(id);
  const pro = /pro/.test(id);
  // 預設最快的 Flash-Lite（2026-11-07 阿凱老師實測 Flash 太慢），其次 Flash，最後 Pro
  const cls = lite ? 0 : flash ? 1 : pro ? 2 : 3;
  const ver = Number(id.match(/gemini-(\d+(?:\.\d+)?)/)?.[1] ?? 0);
  const preview = /preview|exp/.test(id) ? 1 : 0;
  const alias = /latest/.test(id) ? 1 : 0;
  return [cls, preview, alias, -ver, id.length];
}

function compare(a, b) {
  const ra = rank(a);
  const rb = rank(b);
  for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] - rb[i];
  return a.localeCompare(b);
}

export const sortModels = (ids) => [...ids].filter((id) => id.startsWith('gemini-') && !EXCLUDE.test(id)).sort(compare);

/** 舊版預設的模型若不是老師自己選的，升級後改成目前的預設（最快的）。回傳新模型或 null。 */
export function upgradeDefaultModel(settings) {
  if (!settings?.apiKey || settings.modelChosenByUser || !settings.models?.length) return null;
  // 0.10.12：設定頁測試金鑰時實際呼叫成功的模型，不要再換回清單第 1 個（第 1 個可能剛好沒額度）
  if (settings.modelTested && settings.modelTested === settings.model) return null;
  const best = sortModels(settings.models)[0];
  return best && best !== settings.model ? best : null;
}

export async function listModels(key) {
  const out = [];
  let pageToken = '';
  do {
    const json = await call(`models?pageSize=1000${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`, { key, timeout: 30_000 });
    for (const m of json.models ?? []) {
      const id = String(m.name ?? '').replace(/^models\//, '');
      if (!id.startsWith('gemini-') || EXCLUDE.test(id)) continue;
      if (!(m.supportedGenerationMethods ?? []).includes('generateContent')) continue;
      out.push(id);
    }
    pageToken = json.nextPageToken ?? '';
  } while (pageToken);
  return [...new Set(out)].sort(compare);
}

/** 測試金鑰：列出模型，再依偏好順序實際呼叫，找出第一個真的能用（有免費額度）的模型。 */
export async function testKey(key, preferred) {
  const models = await listModels(key);
  if (!models.length) throw new GeminiError('這把金鑰看不到任何可用的 Gemini 模型。');
  const order = preferred && models.includes(preferred) ? [preferred, ...models.filter((m) => m !== preferred)] : models;
  let lastErr;
  for (const model of order.slice(0, 4)) {
    try {
      await call(`models/${model}:generateContent`, {
        key,
        method: 'POST',
        timeout: 60_000,
        body: { contents: [{ role: 'user', parts: [{ text: '請只回覆兩個字：OK' }] }] },
      });
      return { model, models };
    } catch (e) {
      lastErr = e;
      if (e.status === 400 || e.status === 401 || e.status === 403) throw e; // 金鑰本身有問題，換模型也沒用
    }
  }
  throw lastErr ?? new GeminiError('找不到可以使用的模型。');
}

// ---------- 出題 ----------
function parseCandidate(json) {
  const block = json?.promptFeedback?.blockReason;
  if (block) throw new GeminiError(`AI 拒絕處理這份內容（${block}），請換一段文章試試。`);
  const cand = json?.candidates?.[0];
  if (!cand) throw new GeminiError('AI 沒有回傳內容，請再試一次。');
  if (cand.finishReason === 'SAFETY' || cand.finishReason === 'RECITATION') {
    throw new GeminiError(`AI 因內容限制（${cand.finishReason}）停止回答，請換一段文章或減少截圖範圍。`);
  }
  const text = (cand.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('');
  if (cand.finishReason === 'MAX_TOKENS') throw new GeminiError('文章太長，AI 的回答被截斷了。請縮小截圖範圍或分成兩篇。');
  try {
    return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch {
    throw new GeminiError('AI 回傳的格式不正確，請再試一次。');
  }
}

export function normalize(raw) {
  const s = (v) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());
  return {
    title: s(raw?.title),
    articleContent: s(raw?.articleContent),
    questions: (Array.isArray(raw?.questions) ? raw.questions : []).map((q) => ({
      question: s(q?.question),
      options: Array.isArray(q?.options) ? q.options.map(s) : [],
      correctAnswerIndex: Number(q?.correctAnswerIndex),
      explanation: s(q?.explanation),
      answerEvidence: s(q?.answerEvidence),
      pirlsLevel: s(q?.pirlsLevel),
    })),
  };
}

/** 回傳 { fatal: [...], warnings: [...] }。fatal＝不能用；warnings＝可用但要提醒老師。 */
export function checkResult(data, questionMode) {
  const fatal = [];
  const warnings = [];
  if (!data.articleContent) fatal.push('沒有整理出文章內容。');
  if (!data.questions.length) fatal.push('沒有產生任何題目。');
  data.questions.forEach((q, i) => {
    const n = `第 ${i + 1} 題`;
    if (!q.question) fatal.push(`${n}題幹空白。`);
    if (q.options.length !== 4 || q.options.some((o) => !o)) fatal.push(`${n}不是剛好 4 個選項。`);
    if (!Number.isInteger(q.correctAnswerIndex) || q.correctAnswerIndex < 0 || q.correctAnswerIndex > 3) fatal.push(`${n}正確答案不是第 1～4 項。`);
    if (!PIRLS_LEVELS.includes(q.pirlsLevel)) fatal.push(`${n}的 PIRLS 層次不正確。`);
  });
  const want = expectedDistribution(questionMode);
  const total = Object.values(want).reduce((a, b) => a + b, 0);
  if (data.questions.length !== total) warnings.push(`題數是 ${data.questions.length} 題，不是預期的 ${total} 題。`);
  const got = Object.fromEntries(PIRLS_LEVELS.map((l) => [l, 0]));
  data.questions.forEach((q) => { if (q.pirlsLevel in got) got[q.pirlsLevel]++; });
  const off = PIRLS_LEVELS.filter((l) => got[l] !== want[l]);
  if (off.length) warnings.push(`PIRLS 四層次分配不平均（${PIRLS_LEVELS.map((l) => `${LEVEL_LABEL[l]}${got[l]}`).join('・')}）。`);
  return { fatal, warnings };
}

const FORMAT_HINT = `JSON 格式：{"title": 文章標題, "articleContent": 文章全文, "questions": [{"question": 題幹, "options": [四個選項], "answerEvidence": 答案依據（只給老師看，引用原文）, "correctAnswerIndex": 正解索引 0～3, "explanation": 解析, "pirlsLevel": ${PIRLS_LEVELS.map((l) => `"${l}"`).join(' | ')}}]}`;

const FORMAT_HINT_TEXT = FORMAT_HINT.replace('"articleContent": 文章全文, ', '');
const OPTION_ORDER_NOTE = '（補充說明：題目上傳到 PaGamO 後，選項順序會被隨機打亂。所以 explanation 裡不要用 A、B、C、D 或「第幾個選項」來指稱選項；explanation 是閱讀引導，也不可以寫出答案，只指出要回到哪裡、找什麼。）';
const TEXT_MODE_NOTE = '（補充說明：這次不需要輸出 articleContent 欄位，系統會自動放入上方 <ARTICLE> 的原文。請直接輸出 title 與 questions，把心力放在出好題目。）';
const TEXT_SCHEMA = {
  ...RESPONSE_SCHEMA,
  properties: { title: RESPONSE_SCHEMA.properties.title, questions: RESPONSE_SCHEMA.properties.questions },
  required: ['title', 'questions'],
  propertyOrdering: ['title', 'questions'],
};

const ORDER = Object.fromEntries(PIRLS_LEVELS.map((l, i) => [l, i]));

// 不把 API 原始回覆或儲存例外直接顯示給使用者，避免帶出私密內容。
// 仍保留原 Error、status 與 detail，讓呼叫端按需診斷。
function markVideoFailure(error, stage, transcript = '', saved = false) {
  const e = error instanceof Error ? error : new GeminiError('處理失敗。');
  const code = Number.isInteger(e.status) && e.status >= 100 && e.status <= 599 ? e.status : null;
  const labels = { video: '影片讀取', transcription: '影片語音辨識', save: '逐字稿儲存', article: '文章整理', questions: '出題' };
  let guidance = '請稍後重試。';
  if (stage === 'save') guidance = '無法將逐字稿儲存在本機，請檢查瀏覽器儲存空間。';
  else if (code === 429) guidance = 'Google 回報額度或請求次數限制，請稍後再試。';
  else if (code === 401 || code === 403) guidance = 'Google 拒絕這項請求，請檢查金鑰與影片的存取條件。';
  else if (code === 404) guidance = 'Google 找不到目前選用的模型，請在設定頁測試金鑰。';
  else if (code === 400 || code === 413) guidance = 'Google 無法處理這項請求，請檢查素材或縮短影片範圍。';
  else if (code && code >= 500) guidance = 'Google 處理時發生伺服器錯誤，可稍後再試或縮短影片範圍。';
  e.stage = stage;
  if (transcript) e.videoTranscript = transcript;
  e.message = `${labels[stage]}失敗${code ? `（HTTP ${code}）` : ''}：${guidance}${saved ? '逐字稿已保存，可以先下載。' : ''}`;
  return e;
}

/**
 * 依年級改寫文章（對應網站後端 rewrite-for-grade）。images 或 text 擇一。
 * 回傳 { title, articleContent }。
 */
export async function rewriteForGrade({ key, model, images = [], text = '', grade, onStatus }) {
  if (!model) throw new GeminiError('還沒有選擇 AI 模型，請到「設定」按「測試金鑰」。');
  const g = gradeOf(grade);
  if (!g) throw new GeminiError(`不認得的年級：${grade}`);
  onStatus?.(`AI 正在把文章改寫成${g.label}的版本…`);
  const parts = [
    ...images.map((img) => ({ inline_data: { mime_type: img.mimeType, data: img.base64 } })),
    { text: rewritePrompt({ text: images.length ? '' : text, grade }) },
  ];
  const request = (useSchema) => call(`models/${model}:generateContent`, {
    key,
    method: 'POST',
    body: {
      contents: [{ role: 'user', parts: useSchema ? parts : [...parts, { text: 'JSON 格式：{"title": 標題, "articleContent": 改寫後的全文}' }] }],
      generationConfig: useSchema
        ? { responseMimeType: 'application/json', responseSchema: REWRITE_SCHEMA, temperature: 0.5 }
        : { responseMimeType: 'application/json', temperature: 0.5 },
    },
  });
  let json;
  try {
    json = await retryTemporary(() => request(true), () => onStatus?.('文章改寫暫時失敗，稍候自動重試…'));
  } catch (e) {
    if (e.status !== 400 || /api key|API_KEY/i.test(e.detail ?? '')) throw e;
    json = await retryTemporary(() => request(false), () => onStatus?.('文章改寫暫時失敗，稍候自動重試…'));
  }
  const out = parseCandidate(json) ?? {};
  const articleContent = ensureParagraphs(out.articleContent);
  if (!articleContent) throw new GeminiError('AI 沒有成功改寫文章，請再試一次。');
  return { title: String(out.title ?? '').trim(), articleContent };
}

/**
 * 出題。images: [{ mimeType, base64 }]；或 text: 文章。
 * grade（'1'～'9'，7～9 是國中）：先依年級改寫文章，再用改寫後的文章依同一個年級出題。
 * 回傳 { data, warnings, model, grade, originalTitle }。
 */
export async function generateQuestions({ key, model, availableModels = [], images = [], text = '', video = null, questionMode, languageMode, grade = '', onStatus, onVideoTranscript, onVideoArticle }) {
  if (!model) throw new GeminiError('還沒有選擇 AI 模型，請到「設定」按「測試金鑰」。');
  // 影片：一次看完影片、寫摘要、出題；年級直接寫進影片提示詞，不另外改寫
  if (video) {
    try {
      return await generateFromSource({ key, model, video, questionMode, languageMode, grade, onStatus });
    } catch (firstError) {
      if (!(firstError?.status >= 500)) throw markVideoFailure(firstError, 'video');
      // 伺服器 5xx 可能是暫時錯誤；只重試一次，避免無限重送或消耗過多額度。
      onStatus?.('影片讀取暫時失敗，正在自動重試…');
      await new Promise(resolve => setTimeout(resolve, 1000));
      try {
        return await generateFromSource({ key, model, video, questionMode, languageMode, grade, onStatus });
      } catch (retryError) {
        if (!(retryError?.status >= 500)) throw markVideoFailure(retryError, 'video');
        // 再試官方支援的網址輸入：先專注辨識語音，之後才整理文章與出題。
        onStatus?.('正在直接辨識影片語音，再整理成閱讀文章…');
        let transcript = '';
        let stage = 'transcription';
        let saved = false;
        try {
          let usedModel = model;
          try {
            transcript = await transcribeYouTube({ key, model: usedModel, video });
          } catch (error) {
            // 僅限 5xx，並從這把金鑰的模型清單選一個不同的 Flash；額度或權限錯誤不換模型。
            const choices = Array.isArray(availableModels) ? sortModels(availableModels.filter(m => typeof m === 'string')) : [];
            const flash = choices.filter(m => m !== model && /flash/i.test(m));
            const alternative = flash.find(m => !/flash-lite/i.test(m)) || flash[0];
            if (!(error?.status >= 500 && error.status < 600) || !alternative) throw error;
            usedModel = alternative;
            onStatus?.(`原模型無法讀取影片，正在改用 ${usedModel} 辨識語音…`);
            transcript = await transcribeYouTube({ key, model: usedModel, video });
          }
          // 先讓呼叫端保存逐字稿；後續文章整理或出題出錯仍可取回。
          stage = 'save';
          if (onVideoTranscript) { await onVideoTranscript(transcript, video); saved = true; }
          return await resumeVideoQuestions({ key, model: usedModel, transcript, questionMode, languageMode, grade, onStatus, onVideoArticle, saved });
        } catch (fallbackError) {
          if (fallbackError?.stage) throw fallbackError;
          throw markVideoFailure(fallbackError, stage, transcript, saved);
        }
      }
    }
  }
  if (grade) {
    const rewritten = await rewriteForGrade({ key, model, images, text, grade, onStatus });
    const result = await generateFromSource({ key, model, text: rewritten.articleContent, questionMode, languageMode, grade, onStatus });
    if (!result.data.title && rewritten.title) result.data.title = rewritten.title;
    return { ...result, grade };
  }
  return generateFromSource({ key, model, images, text, questionMode, languageMode, grade: '', onStatus });
}

/** YouTube 影片的請求內容：file_data 放影片網址，片段用 video_metadata 的秒數。 */
/** 從已保存的逐字稿或同一年級的文章接續，避免重新讀取影片。 */
export async function resumeVideoQuestions({ key, model, transcript, article = '', questionMode, languageMode, grade = '', onStatus, onVideoArticle, saved = true }) {
  if (!transcript?.trim()) throw new GeminiError('找不到可接續的逐字稿。');
  let stage = 'article';
  try {
    if (!article) {
      onStatus?.('正在根據已保存的逐字稿整理閱讀文章…');
      article = await retryTemporary(() => articleFromTranscript({ key, model, transcript, grade }),
        () => onStatus?.('文章整理暫時失敗，稍候自動重試…'));
      await onVideoArticle?.(article, grade);
    }
    stage = 'questions';
    const result = await generateFromSource({ key, model, text: article, questionMode, languageMode, grade, onStatus });
    return { ...result, transcript, videoAudioFallback: true, warnings: [...result.warnings, '此題組由影片語音整理，未以畫面作為依據；請對照影片檢查辨識與文章。'] };
  } catch (e) {
    throw markVideoFailure(e, stage, transcript, saved);
  }
}

export function videoPart({ id, start = null, end = null }) {
  const part = { file_data: { file_uri: canonicalUrl(id) } };
  const meta = {};
  if (start != null) meta.start_offset = `${Math.floor(start)}s`;
  if (end != null) meta.end_offset = `${Math.floor(end)}s`;
  if (Object.keys(meta).length) part.video_metadata = meta;
  return part;
}

async function generateFromSource({ key, model, images = [], text = '', video = null, questionMode, languageMode, grade = '', onStatus }) {
  const isText = !images.length && !video;
  const prompt = video
    ? videoPrompt({ questionMode, languageMode, grade, title: video.title, rangeText: rangeLabel(video.start ?? null, video.end ?? null) })
    : isText ? textPrompt({ text, questionMode, languageMode, grade }) : imagePrompt({ questionMode, languageMode });
  const parts = [
    ...(video ? [videoPart(video)] : []),
    ...images.map((img) => ({ inline_data: { mime_type: img.mimeType, data: img.base64 } })),
    { text: prompt },
    // 文字模式：原文由程式自己放回，不讓 AI 逐字抄一遍（長文章可省下大量時間）
    ...(isText ? [{ text: TEXT_MODE_NOTE }] : []),
    // PaGamO 預設打亂選項順序：講解不能用 A／B／C／D 代稱
    { text: OPTION_ORDER_NOTE },
  ];
  const schema = isText ? TEXT_SCHEMA : RESPONSE_SCHEMA;
  const hint = isText ? FORMAT_HINT_TEXT : FORMAT_HINT;
  let note = '';
  let last;
  let useSchema = true;
  for (let attempt = 1; attempt <= 2; attempt++) {
    onStatus?.(attempt === 1 ? (video ? 'AI 正在看影片並出題…（影片越長越久）' : 'AI 正在閱讀並出題…') : '第一次結果不符合規定，AI 正在重新出題…');
    const request = () => call(`models/${model}:generateContent`, {
      key,
      timeout: video ? 300_000 : undefined, // 影片要看比較久：給 5 分鐘
      method: 'POST',
      body: {
        contents: [{ role: 'user', parts: [...parts, ...(useSchema ? [] : [{ text: hint }]), ...(note ? [{ text: note }] : [])] }],
        generationConfig: useSchema
          ? { responseMimeType: 'application/json', responseSchema: schema, temperature: 0.7 }
          : { responseMimeType: 'application/json', temperature: 0.7 },
      },
    });
    let json;
    try {
      try {
        json = video ? await request() : await retryTemporary(request, () => onStatus?.('出題暫時失敗，稍候自動重試…'));
      } catch (e) {
        // 少數模型不接受完整的格式規定 → 改用一般 JSON 模式再試一次（內容一樣會由 checkResult 把關）
        if (!useSchema || e.status !== 400 || /api key|API_KEY/i.test(e.detail ?? '')) throw e;
        useSchema = false;
        json = video ? await request() : await retryTemporary(request, () => onStatus?.('出題暫時失敗，稍候自動重試…'));
      }
    } catch (e) {
      // 0.10.12：重新出題時遇到額度、忙碌或逾時，第一次可用的題目不要丟掉（警告照樣顯示給老師）
      if (last && !last.fatal.length) return last;
      throw e;
    }
    let data;
    try {
      data = normalize(parseCandidate(json));
    } catch (e) {
      if (last && !last.fatal.length) return last; // 0.10.12：重出的格式壞掉，退回第一次可用的題目
      throw e;
    }
    if (isText) data.articleContent = text; // 與網站相同：文字模式一律保留老師提供的原文
    if (video) data.articleContent = ensureParagraphs(data.articleContent); // 影片摘要也要分段
    data.questions.sort((a, b) => (ORDER[a.pirlsLevel] ?? 9) - (ORDER[b.pirlsLevel] ?? 9));
    const check = checkResult(data, questionMode);
    last = { data, warnings: check.warnings, fatal: check.fatal, model };
    if (!check.fatal.length && !check.warnings.length) return last;
    note = `⚠️ 你上一次的輸出不符合規定：${[...check.fatal, ...check.warnings].join(' ')} 請嚴格依照題數與 PIRLS 層次分配重新輸出完整 JSON。`;
  }
  if (last.fatal.length) throw new GeminiError(`AI 產生的題目有問題：${last.fatal.slice(0, 3).join(' ')} 請再試一次。`);
  return last;
}
