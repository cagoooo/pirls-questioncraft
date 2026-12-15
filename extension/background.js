// 背景程式：截圖、讀取全文、右鍵選單、快捷鍵、打開工作台、送到 PaGamO。
import { getShots, setShots, KEYS, getSettings, saveSettings, logError } from './lib/store.js';
import { upgradeDefaultModel } from './lib/gemini.js';
import { parseYouTubeId, startFromUrl } from './lib/youtube.js';

const WORKBENCH_URL = chrome.runtime.getURL('workbench/workbench.html');
const MAX_SHOTS = 10;

// ---------- 安裝與選單 ----------
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await chrome.storage.local.remove('pendingUpdateVer').catch(() => {});
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({ id: 'pirls-text', title: '用這段文字出 PIRLS 題組', contexts: ['selection'] });
  chrome.contextMenus.create({ id: 'pirls-capture', title: '截取這個畫面出 PIRLS 題組', contexts: ['page', 'image'] });
  chrome.contextMenus.create({ id: 'pirls-page', title: '讀取這頁全文出 PIRLS 題組（部落格、新聞）', contexts: ['page'] });
  chrome.contextMenus.create({ id: 'open-workbench', title: '開啟工作台', contexts: ['action'] });
  chrome.contextMenus.create({ id: 'open-options', title: '設定（Gemini 金鑰）', contexts: ['action'] });
  if (reason === 'install') chrome.runtime.openOptionsPage();
  if (reason === 'update') {
    // v0.3.0 起預設改用 Flash-Lite：老師沒有手動選過模型的話，自動換過去
    const next = upgradeDefaultModel(await getSettings());
    if (next) await saveSettings({ model: next });
  }
});

// Chrome 背景抓好商店新版時記下版本號，讓設定頁／工作台／小視窗顯示「一鍵立即套用」（免開開發人員模式）
if (chrome.runtime.onUpdateAvailable) {
  chrome.runtime.onUpdateAvailable.addListener((details) => {
    const ver = details?.version || '';
    if (ver) chrome.storage.local.set({ pendingUpdateVer: ver }).catch(() => {});
  });
}

function checkStoreUpdate() {
  return new Promise((resolve) => {
    if (!chrome.runtime.requestUpdateCheck) {
      return resolve({ ok: false, error: '目前瀏覽器不支援即時檢查更新。' });
    }
    try {
      chrome.runtime.requestUpdateCheck((status, details) => {
        const err = chrome.runtime.lastError;
        if (err) return resolve({ ok: false, error: err.message || '檢查更新失敗。' });
        const version = details?.version || '';
        if (status === 'update_available' && version) {
          chrome.storage.local.set({ pendingUpdateVer: version }).catch(() => {});
        }
        resolve({ ok: true, status: status || 'no_update', version });
      });
    } catch (e) {
      resolve({ ok: false, error: e?.message ?? String(e) });
    }
  });
}

async function applyStoreUpdate() {
  await chrome.storage.local.remove('pendingUpdateVer').catch(() => {});
  setTimeout(() => chrome.runtime.reload(), 120);
  return { ok: true };
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === 'pirls-text') return useSelection(info, tab);
  if (info.menuItemId === 'pirls-capture') return startCapture(tab);
  if (info.menuItemId === 'pirls-page') return readFullPage(tab);
  if (info.menuItemId === 'open-workbench') return openWorkbench();
  if (info.menuItemId === 'open-options') return chrome.runtime.openOptionsPage();
});

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'capture-region') return;
  const target = tab ?? (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  startCapture(target);
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.target === 'audio-recorder') return false;
  (async () => {
    switch (msg?.type) {
      case 'START_CAPTURE':
        return startCapture(msg.tab ?? sender.tab);
      case 'READ_PAGE':
        return readFullPage(msg.tab ?? sender.tab);
      case 'USE_VIDEO':
        return useVideo(msg.tab ?? sender.tab);
      case 'START_AUDIO_RECORDING':
        return startAudioRecording(msg.tab ?? sender.tab);
      case 'STOP_AUDIO_RECORDING':
        return stopAudioRecording(msg.sessionId);
      case 'AUDIO_RECORDING_UPDATE': {
        // 隱藏頁只能使用 runtime API，持久儲存由背景程式代辦。
        if (sender.url !== chrome.runtime.getURL('offscreen/audio.html')) return { ok: false, error: '不合法的錄音狀態來源。' };
        const { recordingState: current } = await chrome.storage.local.get('recordingState');
        const next = msg.state;
        if (!next?.sessionId || current?.sessionId !== next.sessionId) return { ok: false, error: '錄音工作已變更。' };
        const allowed = { starting: ['recording', 'error'], recording: ['stopping', 'complete', 'error'], stopping: ['complete', 'error'] };
        if (!allowed[current.status]?.includes(next.status)) return { ok: false, error: '錄音狀態已改變。' };
        const values = { recordingState: next };
        if (next.status === 'complete') {
          if (!msg.audio?.base64 || msg.audio.id !== next.id || msg.audio.startedAt !== next.startedAt) return { ok: false, error: '錄音資料不完整。' };
          values.recordingAudio = msg.audio;
        }
        await chrome.storage.local.set(values);
        return { ok: true };
      }
      case 'AUDIO_RECORDING_COMPLETE':
        await openWorkbench();
        return { ok: true };
      case 'OPEN_WORKBENCH':
        await openWorkbench();
        return { ok: true };
      case 'SEND_TO_PAGAMO':
        return sendToPagamo();
      case 'CHECK_STORE_UPDATE':
        return checkStoreUpdate();
      case 'APPLY_STORE_UPDATE':
        return applyStoreUpdate();
      default:
        return undefined;
    }
  })().then(sendResponse, async (e) => {
    await logError(`訊息 ${msg?.type}`, e);
    sendResponse({ ok: false, error: e?.message ?? String(e) });
  });
  return true;
});

// ---------- 截圖 ----------
// v0.4.0 起：截下整個畫面 → 直接跳到工作台分頁，在工作台框選範圍。
// 不再把框選畫面塞進別人的網頁（電子書、PDF、Google 文件等常常塞不進去，舊版會看起來「沒反應」）。
async function startCapture(tab) {
  try {
    if (!tab?.id) throw new Error('找不到目前的分頁，請先點一下要截圖的網頁再試。');
    const count = (await getShots()).length;
    if (count >= MAX_SHOTS) {
      await notice(`最多 ${MAX_SHOTS} 張截圖，請先刪掉一些再截。`);
      await openWorkbench();
      return { ok: false, error: `最多 ${MAX_SHOTS} 張截圖` };
    }
    let dataUrl;
    try {
      dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 92 });
    } catch (e) {
      await logError('截圖', e);
      await notice(`這個頁面不允許截圖（Chrome 設定頁、新分頁、擴充功能商店等）。請換到要出題的網頁再按一次。（${e?.message ?? e}）`);
      await openWorkbench();
      return { ok: false, error: e?.message ?? String(e) };
    }
    await archiveDraft();
    await addShot({ dataUrl, title: tab.title ?? '', url: tab.url ?? '', needsCrop: true, autoCrop: true });
    await chrome.storage.local.set({ sourceMode: 'image' });
    await openWorkbench();
    return { ok: true };
  } catch (e) {
    await logError('截圖流程', e);
    await notice(`截圖沒有成功：${e?.message ?? e}`);
    await openWorkbench().catch(() => {});
    return { ok: false, error: e?.message ?? String(e) };
  }
}

// 新素材進來時，把右邊的舊題組收進「上一份」並清空，避免新文章配到舊題目（工作台可一鍵還原）
async function archiveDraft() {
  const { [KEYS.draft]: draft } = await chrome.storage.local.get(KEYS.draft);
  if (!draft?.data) return;
  await chrome.storage.local.set({ prevDraft: { ...draft, archivedAt: Date.now() } });
  await chrome.storage.local.remove(KEYS.draft);
}

async function notice(text) {
  await chrome.storage.local.set({ lastNotice: text });
}

async function addShot(shot) {
  const shots = await getShots();
  shots.push({ id: crypto.randomUUID(), ts: Date.now(), ...shot });
  await setShots(shots);
  return shots.length;
}

// ---------- 反白文字 ----------
async function useSelection(info, tab) {
  let text = info.selectionText ?? '';
  try {
    // selectionText 會吃掉換行，盡量從網頁拿保留段落的版本
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tab.id, frameIds: [info.frameId ?? 0] },
      func: () => String(window.getSelection?.() ?? ''),
    });
    if (res?.result && res.result.trim().length >= text.trim().length * 0.8) text = res.result;
  } catch { /* PDF 等頁面拿不到，就用 selectionText */ }
  await archiveDraft();
  await chrome.storage.local.set({
    [KEYS.text]: { text: text.trim(), title: tab?.title ?? '', url: tab?.url ?? '', ts: Date.now() },
    sourceMode: 'text',
  });
  await openWorkbench();
}

// ---------- YouTube 影片出題（v0.9.0） ----------
async function hasAudioDocument() {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [chrome.runtime.getURL('offscreen/audio.html')] });
  return contexts.length > 0;
}

async function startAudioRecording(tab) {
  const id = parseYouTubeId(tab?.url);
  if (!id || !tab?.id) return { ok: false, error: '請先開啟並播放 YouTube 影片，再按工具列圖示開始擷取。' };
  const { recordingState } = await chrome.storage.local.get('recordingState');
  if (['starting', 'recording', 'stopping'].includes(recordingState?.status)) {
    if (await hasAudioDocument()) return { ok: false, error: '已有音訊正在擷取或儲存，請稍候。' };
    // Chrome 關閉或擴充功能重載後，隱藏錄音頁不再存在；舊狀態不能永久鎖住按鈕。
    await chrome.storage.local.set({ recordingState: { ...recordingState, status: 'error', error: '上次錄音因瀏覽器或擴充功能重新啟動而中斷。' } });
  }
  const [probe] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => {
    const video = document.querySelector('video');
    if (document.querySelector('.ad-showing')) return { error: '目前正在播放廣告，請等影片開始後再擷取。' };
    if (!video || video.paused || video.ended || video.readyState < 2) return { error: '請先播放影片，確認聽得到聲音，再開始擷取。' };
    return { start: Math.floor(video.currentTime), duration: video.duration };
  } });
  if (probe?.result?.error) return { ok: false, error: probe.result.error };
  if (!probe?.result) return { ok: false, error: '無法讀取影片播放狀態。' };
  const state = { status: 'starting', sessionId: crypto.randomUUID(), id, tabId: tab.id, title: (tab.title || '').replace(/ - YouTube$/, ''), start: probe.result.start, startedAt: Date.now() };
  await chrome.storage.local.set({ recordingState: state });
  try {
    if (!(await hasAudioDocument())) await chrome.offscreen.createDocument({ url: 'offscreen/audio.html', reasons: ['USER_MEDIA'], justification: '依使用者要求擷取影片分頁正在播放的聲音，供轉文字使用' });
    const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });
    const response = await chrome.runtime.sendMessage({ target: 'audio-recorder', type: 'AUDIO_START', streamId, state });
    if (!response?.ok) throw new Error(response?.error || '無法開始擷取音訊。');
    // 播放到結尾時自動結束；分頁關閉由音軌 ended 處理。
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, args: [state.sessionId], func: (sessionId) => {
      const video = document.querySelector('video');
      if (!video) return;
      if (window.__pirlsAudioEnded) window.__pirlsAudioEnded.video.removeEventListener('ended', window.__pirlsAudioEnded.handler);
      const handler = () => chrome.runtime.sendMessage({ type: 'STOP_AUDIO_RECORDING', sessionId }).catch(() => {});
      window.__pirlsAudioEnded = { video, handler };
      video.addEventListener('ended', handler, { once: true });
    } });
    return { ok: true };
  } catch (error) {
    await chrome.storage.local.set({ recordingState: { ...state, status: 'error', error: error.message } });
    if (await hasAudioDocument()) await chrome.offscreen.closeDocument().catch(() => {});
    return { ok: false, error: error.message };
  }
}

async function stopAudioRecording(expectedSessionId) {
  if (!(await hasAudioDocument())) {
    const { recordingState } = await chrome.storage.local.get('recordingState');
    if (['starting', 'recording', 'stopping'].includes(recordingState?.status)) await chrome.storage.local.set({ recordingState: { ...recordingState, status: 'error', error: '錄音已因瀏覽器或擴充功能重新啟動而中斷。' } });
    return { ok: false, error: '目前沒有進行中的音訊擷取。' };
  }
  const { recordingState } = await chrome.storage.local.get('recordingState');
  if (expectedSessionId && recordingState?.sessionId !== expectedSessionId) return { ok: false, error: '這段擷取已結束。' };
  if (recordingState?.status === 'starting') return { ok: false, error: '錄音正在啟動，請稍候再停止。' };
  if (recordingState?.tabId) await chrome.scripting.executeScript({ target: { tabId: recordingState.tabId }, func: () => {
    if (window.__pirlsAudioEnded) {
      window.__pirlsAudioEnded.video.removeEventListener('ended', window.__pirlsAudioEnded.handler);
      delete window.__pirlsAudioEnded;
    }
  } }).catch(() => {});
  const res = await chrome.runtime.sendMessage({ target: 'audio-recorder', type: 'AUDIO_STOP' });
  return res || { ok: false, error: '無法停止擷取。' };
}

async function useVideo(tab) {
  const id = parseYouTubeId(tab?.url);
  if (!id) return { ok: false, error: '這一頁不是 YouTube 影片。請先打開要出題的影片。' };
  let start = startFromUrl(tab.url);
  try {
    // 影片已經播到一半：從目前播放的位置開始（老師可以在工作台改）
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => { const v = document.querySelector('video'); return v ? Math.floor(v.currentTime) : null; },
    });
    if (!start && res?.result > 5) start = res.result;
  } catch { /* 讀不到就從頭 */ }
  await archiveDraft();
  await chrome.storage.local.set({
    [KEYS.video]: { url: `https://www.youtube.com/watch?v=${id}`, id, start: start || null, end: null, title: (tab.title || '').replace(/ - YouTube$/, ''), author: '' },
    sourceMode: 'video',
  });
  await openWorkbench();
  return { ok: true };
}

// ---------- 讀取這頁全文 ----------
const DRIVE_PDF_VIEW = /^https:\/\/drive\.google\.com\/file\/d\/[^/]+\/(view|preview)/;
async function readFullPage(tab) {
  if (!tab?.id) return { ok: false, error: '找不到目前的分頁。' };
  let result;
  try {
    // Google 雲端硬碟的 PDF 預覽：捲到才載入文字，要先自動捲完全部頁面（v0.10.11）
    const drivePdf = DRIVE_PDF_VIEW.test(tab.url || '');
    const res = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: drivePdf ? ['content/extract-drive-pdf.js'] : ['vendor/Readability.js', 'content/extract-article.js'],
    });
    result = res?.[res.length - 1]?.result;
  } catch (e) {
    await logError('讀取全文', e);
    await chrome.storage.local.set({ lastNotice: `這個頁面無法讀取全文（例如 PDF 檢視器、Chrome 設定頁）。請改用「截取這個畫面」截圖出題。` });
    await openWorkbench();
    return { ok: false, error: e?.message };
  }
  const text = (result?.text ?? '').trim();
  if (text.length < 80) {
    await chrome.storage.local.set({ lastNotice: '這一頁找不到足夠的文章文字（可能文章是圖片或掃描檔）。請改用「截取這個畫面」截圖出題。' });
    await openWorkbench();
    return { ok: false, error: 'too-short' };
  }
  await archiveDraft();
  await chrome.storage.local.set({
    [KEYS.text]: { text, title: result.title || tab.title || '', url: result.url || tab.url || '', ts: Date.now(), from: 'page' },
    sourceMode: 'text',
  });
  // 雲端硬碟 PDF 沒讀滿全部頁數（例如捲動逾時）：提醒老師檢查最後幾頁
  if (result.method === 'drive-pdf' && result.totalPages && result.pages < result.totalPages) {
    await chrome.storage.local.set({ lastNotice: `雲端硬碟 PDF 只讀到 ${result.pages}／${result.totalPages} 頁，請檢查文章最後面有沒有缺；缺的部分可以改用「截取這個畫面」補上。` });
  }
  await openWorkbench();
  return { ok: true, length: text.length };
}

// ---------- 送到 PaGamO 批量上傳頁 ----------
// 工作台先把 xlsx 存成 pagamoPending，這裡負責打開頁面、處理登入，頁面載入完成後注入 content/pagamo-upload.js。
const PAGAMO_BATCH_URL = 'https://www.pagamo.org/api/teacher_console/questions/add_questions/batch';
const PAGAMO_TRACK = 'pagamoTrack'; // session：{ tabId, hops }
const MAX_HOPS = 3; // 自動導回批量上傳頁的次數上限，避免沒登入時一直跳來跳去

async function sendToPagamo() {
  let tab;
  try {
    const [existing] = await chrome.tabs.query({ url: 'https://www.pagamo.org/api/teacher_console/questions/add_questions/*' });
    if (existing) {
      tab = await chrome.tabs.update(existing.id, { url: PAGAMO_BATCH_URL, active: true });
      await chrome.windows.update(existing.windowId, { focused: true });
    }
  } catch { /* 找不到就開新分頁 */ }
  if (!tab) tab = await chrome.tabs.create({ url: PAGAMO_BATCH_URL });
  await chrome.storage.session.set({ [PAGAMO_TRACK]: { tabId: tab.id, hops: 0 } });
  // 頁面可能在記下分頁之前就載完了（網路很快時），這裡主動補檢查一次
  const now = await chrome.tabs.get(tab.id).catch(() => null);
  if (now?.status === 'complete' && now.url && now.url !== 'about:blank') handlePagamoTab(tab.id, now);
  return { ok: true, tabId: tab.id };
}

chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.status !== 'complete') return;
  handlePagamoTab(tabId, tab);
  handlePagamoOverview(tabId, tab);
});

// 上傳檢查通過後會跳到「題目總覽」：有 pagamoWatch（15 分鐘內）就注入 content/pagamo-overview.js 標出剛上傳的題目
const PAGAMO_OVERVIEW_URL = 'https://www.pagamo.org/api/teacher_console/questions/overview';
async function handlePagamoOverview(tabId, tab) {
  if (!(tab.url ?? '').startsWith(PAGAMO_OVERVIEW_URL)) return;
  const { pagamoWatch: watch } = await chrome.storage.local.get('pagamoWatch');
  if (!watch) return;
  if (Date.now() - watch.ts > 15 * 60 * 1000) {
    await chrome.storage.local.remove('pagamoWatch');
    return;
  }
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content/pagamo-overview.js'] });
  } catch (e) {
    await logError('PaGamO 題目總覽', e);
  }
}

let pagamoBusy = false;
async function handlePagamoTab(tabId, tab) {
  if (pagamoBusy) return;
  const { [PAGAMO_TRACK]: track } = await chrome.storage.session.get(PAGAMO_TRACK);
  if (!track || track.tabId !== tabId) return;
  const { pagamoPending: pending } = await chrome.storage.local.get('pagamoPending');
  if (!pending || Date.now() - pending.ts > 10 * 60 * 1000) {
    await chrome.storage.session.remove(PAGAMO_TRACK);
    return;
  }
  const url = tab.url ?? '';
  if (!/^https:\/\/www\.pagamo\.org\//.test(url)) return;
  pagamoBusy = true;
  try {
    if (url.startsWith(PAGAMO_BATCH_URL)) {
      await chrome.scripting.executeScript({ target: { tabId }, files: ['content/pagamo-upload.js'] });
      await chrome.storage.session.remove(PAGAMO_TRACK);
    } else if (/sign_in|login/i.test(url) || track.hops >= MAX_HOPS) {
      // 還沒登入：提示老師先登入，登入後回到 PaGamO 任一頁就會自動導回批量上傳頁
      await chrome.scripting.executeScript({ target: { tabId }, func: showLoginHint, args: [track.hops >= MAX_HOPS] });
      if (track.hops >= MAX_HOPS) await chrome.storage.session.set({ [PAGAMO_TRACK]: { ...track, hops: 0 } });
    } else {
      await chrome.storage.session.set({ [PAGAMO_TRACK]: { ...track, hops: track.hops + 1 } });
      await chrome.tabs.update(tabId, { url: PAGAMO_BATCH_URL });
    }
  } catch (e) {
    await logError('送到 PaGamO', e);
  } finally {
    pagamoBusy = false;
  }
}

// 注入到 PaGamO 頁面執行（不能用外面的變數）
function showLoginHint(stuck) {
  if (document.querySelector('[data-pirls-pagamo]')) return;
  const box = document.createElement('div');
  box.setAttribute('data-pirls-pagamo', '');
  box.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;width:min(680px,calc(100vw - 24px));'
    + 'font:15px/1.6 "Noto Sans TC","Microsoft JhengHei",sans-serif;color:#3D2E1E;background:#FDF0D0;border:1.5px solid #3D2E1E;'
    + 'border-radius:16px;box-shadow:0 5px 0 #3D2E1E;padding:12px 16px;';
  box.textContent = stuck
    ? '🔑 PIRLS 小幫手：一直進不了「批量上傳」。請確認已登入 PaGamO，而且這個帳號已開通教師權限；處理好後會自動帶你過去並放好檔案（10 分鐘內有效）。'
    : '🔑 PIRLS 小幫手：請先登入 PaGamO 教師帳號，登入後會自動帶你到「批量上傳」並放好檔案（10 分鐘內有效）。';
  if (stuck) {
    const link = document.createElement('a');
    link.href = 'https://helpcenter.pagamo.org/tc/%E6%95%99%E5%B8%AB%E6%AC%8A%E9%99%90%E7%94%B3%E8%AB%8B%E9%96%8B%E9%80%9A';
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = '教師權限開通說明';
    link.style.cssText = 'margin-left:6px;color:#7A3E1E;font-weight:700;text-decoration:underline;';
    box.append(link);
  }
  document.documentElement.appendChild(box);
}

// ---------- 工作台 ----------
async function openWorkbench() {
  // getContexts 不需要 tabs 權限就能找到自己開的頁面
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['TAB'] });
  const existing = contexts.find((c) => c.documentUrl?.startsWith(WORKBENCH_URL) && c.tabId >= 0);
  if (existing) {
    await chrome.tabs.update(existing.tabId, { active: true });
    await chrome.windows.update(existing.windowId, { focused: true });
    return existing;
  }
  return chrome.tabs.create({ url: WORKBENCH_URL });
}
