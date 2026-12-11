// 擴充套件的回歸測試：PaGamO 檔案必須與網站版完全一致、範本與提示詞不可與網站版分歧。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const XLSX = require('xlsx');
const root = path.resolve(__dirname, '..');
const ext = (p) => path.join(root, 'extension', p);
let checks = 0;

// ---- 1. 範本同步 ----
const tplJson = JSON.parse(fs.readFileSync(path.join(root, 'src/lib/pagamoTemplates.json'), 'utf8'));
const extCtx = { XLSX, console };
extCtx.globalThis = extCtx;
vm.createContext(extCtx);
vm.runInContext(fs.readFileSync(ext('lib/pagamoTemplates.js'), 'utf8'), extCtx);
assert.deepEqual(JSON.parse(JSON.stringify(extCtx.PAGAMO_TEMPLATES)), tplJson, '擴充套件範本與網站不一致，請執行 node tools/sync-extension.cjs');
checks++;
vm.runInContext(fs.readFileSync(ext('lib/pagamo.js'), 'utf8'), extCtx);
const { buildWorkbook, validate, toBytes } = extCtx.PirlsPagamo;

// 內建的 SheetJS 版本要與網站相同
const vendorSrc = fs.readFileSync(ext('vendor/xlsx.full.min.js'), 'utf8');
assert.ok(vendorSrc.includes(`version="${XLSX.version}"`), `vendor/xlsx.full.min.js 不是 ${XLSX.version}`);
checks++;

// ---- 2. 載入網站版 buildPaGamOWorkbook ----
const cache = new Map();
function load(file) {
  const full = path.resolve(root, file);
  if (cache.has(full)) return cache.get(full);
  const module = { exports: {} };
  const js = ts.transpileModule(fs.readFileSync(full, 'utf8'), { compilerOptions: { esModuleInterop: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }).outputText;
  vm.runInNewContext(js, { module, exports: module.exports, console, require: (id) => {
    if (id.endsWith('.json')) return require(path.resolve(path.dirname(full), id));
    if (id.startsWith('.')) return load(path.relative(root, path.resolve(path.dirname(full), id + '.ts')));
    return require(id);
  } }, { filename: full });
  cache.set(full, module.exports);
  return module.exports;
}
const { buildPaGamOWorkbook } = load('src/lib/buildPaGamOWorkbook.ts');

const roundtrip = (wb) => XLSX.read(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', bookSST: true }), { type: 'buffer' });
const rowsOf = (wb) => XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: null, blankrows: true });
const make = (count) => ({
  title: '測試文章：小水滴的旅行',
  articleContent: '第一段。\n第二段，含"引號"與😀。',
  questions: Array.from({ length: count }, (_, i) => ({
    question: `第${i + 1}題：中文，"引號"\n第二行`,
    options: ['=SUM(1,2)', '+123', '-456', '@文字'],
    correctAnswerIndex: i % 4,
    explanation: `解析 ${i + 1}`,
    pirlsLevel: 'locate & retrieve',
  })),
});

for (const count of [8, 10]) {
  for (const group of [false, true]) {
    const data = make(count);
    const site = roundtrip(buildPaGamOWorkbook(data, group));
    const mine = roundtrip(buildWorkbook(data, { group, subject: '閱讀素養題組', book: '資訊冊', chapter: '資訊章' }));
    assert.deepEqual(mine.SheetNames, site.SheetNames);
    assert.deepEqual(rowsOf(mine), rowsOf(site), `${group ? '題組' : '選擇題'} ${count} 題與網站版不一致`);
    assert.deepEqual(mine.Sheets[mine.SheetNames[0]]['!merges'], site.Sheets[site.SheetNames[0]]['!merges']);
    for (const [addr, cell] of Object.entries(mine.Sheets[mine.SheetNames[0]])) if (!addr.startsWith('!')) assert.equal(cell.f, undefined, `${addr} 被當成公式`);
    checks++;

    // 自訂分類寫在正確欄位
    const custom = rowsOf(roundtrip(buildWorkbook(data, { group, subject: '國語', book: '115上', chapter: data.title })));
    const r = custom[10];
    assert.deepEqual([r[1], r[2], r[3]], ['國語', '115上', data.title]);
    if (group) {
      assert.equal(r[5], data.title);
      assert.equal(r[6], data.articleContent);
      assert.equal(custom[11][0], '1_1');
      assert.equal(custom.length, 10 + 1 + count);
    } else {
      assert.equal(custom.length, 10 + count);
    }
    // 選項隨機：v 寫在「選項排列」欄；預設（不給）是 x，與網站版相同
    const randomRows = rowsOf(roundtrip(buildWorkbook(data, { group, randomOptions: true })));
    const col = group ? 23 : 20;
    assert.ok(randomRows.slice(group ? 11 : 10).every((row) => row[col] === 'v'));
    assert.ok(custom.slice(group ? 11 : 10).every((row) => row[col] === 'x'));
    // toBytes 產生的是合法 xlsx
    const bytes = toBytes(data, { group });
    assert.ok(bytes.byteLength > 1000);
    assert.equal(rowsOf(XLSX.read(bytes, { type: 'array' })).length, custom.length);
    checks++;
  }
}

// 錯誤資料要被擋下
const bad = make(8);
bad.questions[2].options = ['a', 'b', 'c'];
bad.questions[3].correctAnswerIndex = 4;
assert.equal(validate(bad).length, 2);
assert.throws(() => buildWorkbook(bad, {}));
checks++;

// ---- 2a. 題組附圖（v0.7.0）：檔名寫在文章列「內容多媒體檔名」（第 8 欄），多張用 & 分隔；沒附圖時與網站版完全相同 ----
{
  const d = make(8);
  const media = ['pirls20261114120000_1.jpg', 'pirls20261114120000_2.jpg'];
  const rows = rowsOf(roundtrip(buildWorkbook(d, { group: true, contentMedia: media })));
  assert.equal(rows[9][7], '內容多媒體檔名', '範本第 10 列第 8 欄應是「內容多媒體檔名」');
  assert.equal(rows[10][7], media.join('&'), '文章列要寫上附圖檔名');
  assert.ok(rows.slice(11).every((r) => r[7] === null), '題目列不放附圖');
  const plain = rowsOf(roundtrip(buildWorkbook(d, { group: true, contentMedia: [] })));
  assert.equal(plain[10][7], null);
  assert.deepEqual(plain, rowsOf(roundtrip(buildPaGamOWorkbook(d, true))), '沒附圖時要與網站版相同');
  // 一般選擇題沒有文章列，給了附圖也不寫
  const choice = rowsOf(roundtrip(buildWorkbook(d, { group: false, contentMedia: media })));
  assert.deepEqual(choice, rowsOf(roundtrip(buildPaGamOWorkbook(d, false))));
  // 檔名規則：只收英數、JPG／PNG／MP3、不可重複
  assert.throws(() => buildWorkbook(d, { group: true, contentMedia: ['中文.jpg'] }));
  assert.throws(() => buildWorkbook(d, { group: true, contentMedia: ['a.gif'] }));
  assert.throws(() => buildWorkbook(d, { group: true, contentMedia: ['a.jpg', 'a.jpg'] }));
  checks++;
}

// ---- 2a-2. 壓縮檔：Excel＋圖片打包後，用 SheetJS 內建的 ZIP 讀取器讀回來要一模一樣 ----
{
  vm.runInContext(fs.readFileSync(ext('lib/zip.js'), 'utf8'), Object.assign(extCtx, { TextEncoder }));
  const { makeZip, crc32 } = extCtx.PirlsZip;
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xCBF43926, 'CRC32 標準測試值');
  const xlsx = new Uint8Array(toBytes(make(8), { group: true, contentMedia: ['p_1.jpg'] }));
  const img = Uint8Array.from({ length: 5000 }, (_, i) => (i * 37) % 256);
  const zip = makeZip([{ name: 'PIRLS_PaGamO_題組_小水滴.xlsx', bytes: xlsx }, { name: 'p_1.jpg', bytes: img }]);
  const cfb = XLSX.CFB.read(Buffer.from(zip), { type: 'buffer' });
  // SheetJS 的讀取器不看「檔名是 UTF-8」的旗標（會當 Latin-1 讀），也會多列一個自己的內部項目，這裡轉回來比對
  const utf8 = (n) => Buffer.from(n, 'latin1').toString('utf8');
  const entries = cfb.FileIndex.filter((f) => f.type === 2 && !f.name.startsWith('\u0001'));
  const names = entries.map((f) => utf8(f.name));
  assert.deepEqual(names.sort(), ['PIRLS_PaGamO_題組_小水滴.xlsx', 'p_1.jpg'].sort(), '壓縮檔內的檔名（含中文）');
  const get = (n) => Buffer.from(entries.find((f) => utf8(f.name) === n).content);
  assert.ok(get('p_1.jpg').equals(Buffer.from(img)), '圖片內容不變');
  const back = XLSX.read(get('PIRLS_PaGamO_題組_小水滴.xlsx'), { type: 'buffer' });
  assert.equal(rowsOf(back)[10][7], 'p_1.jpg', '壓縮檔裡的 Excel 可以正常讀取');
  checks++;
}

// ---- 2b. LoiLoNote 測驗卡（v1.2.0 題組：questionOnly 文章＋radio 單選題）----
vm.runInContext(fs.readFileSync(ext('lib/loilo.js'), 'utf8'), extCtx);
const loilo = extCtx.PirlsLoilo;
const LOILO_OFFICIAL_HEADERS = ['Question Type', 'Question', 'Answer Required', 'Score', 'Correct answer(s)', 'Explanation',
  'Choices or Correct Answer 1', 'Choices or Correct Answer 2', 'Choices or Correct Answer 3', 'Choices or Correct Answer 4', '…'];
{
  const data = make(8);
  const wb = roundtrip(loilo.buildWorkbook(data));
  assert.deepEqual(wb.SheetNames, ['Import']);
  const rows = rowsOf(wb);
  assert.equal(rows[0][0], 'v1.2.0', 'A1 要是官方版本字串');
  assert.deepEqual(rows[1], LOILO_OFFICIAL_HEADERS, '第 2 列要與官方範例檔欄名相同');
  assert.equal(rows.length, 2 + 1 + 8);
  assert.equal(rows[2][0], 'questionOnly');
  assert.ok(rows[2][1].includes(data.title) && rows[2][1].includes(data.articleContent), '文章項目要含標題與全文');
  assert.ok(rows[2].slice(2).every((v) => v === null), 'questionOnly 只填 B 欄');
  data.questions.forEach((q, i) => {
    const r = rows[3 + i];
    assert.deepEqual(r.slice(0, 10), ['radio', q.question, 1, 1, q.correctAnswerIndex + 1, q.explanation, ...q.options]);
    assert.equal(typeof r[4], 'number', '正確答案要是數字');
  });
  for (const [addr, cell] of Object.entries(wb.Sheets.Import)) if (!addr.startsWith('!')) assert.equal(cell.f, undefined, `LoiLoNote ${addr} 被當成公式`);
  assert.equal(loilo.fileName(data), '測試文章：小水滴的旅行.xlsx');
  checks++;

  // 長文章：自動分段，每段少於 1000 字，內容不遺漏
  const para = '小水滴從海面升起，變成雲，又落到山上。'.repeat(12);
  const longData = { ...make(8), articleContent: Array.from({ length: 8 }, (_, k) => `第${k + 1}段：${para}`).join('\n') };
  const longRows = rowsOf(roundtrip(loilo.buildWorkbook(longData)));
  const passages = longRows.filter((r) => r[0] === 'questionOnly').map((r) => r[1]);
  assert.ok(passages.length >= 2, '長文要分成多段');
  assert.ok(passages.every((p) => p.length <= 999), '每段都要少於 1000 字');
  const joined = passages.join('').replace(/\s/g, '');
  longData.articleContent.split('\n').forEach((line) => assert.ok(joined.includes(line.replace(/\s/g, '')), '分段後漏了文章內容'));
  assert.equal(longRows.length, 2 + passages.length + 8);
  assert.ok(longRows.slice(2, 2 + passages.length).every((r) => r[0] === 'questionOnly'), '文章要排在所有題目前面');
  checks++;

  // 題組檔（九欄）：必須與網站「匯出 Loilonote」逐格相同
  const { buildPlatformWorkbook, LOILO_HEADERS } = load('src/lib/platformExports.ts');
  assert.equal(JSON.stringify(loilo.LEGACY_HEADERS), JSON.stringify(LOILO_HEADERS), '九欄欄名與網站不一致');
  for (const count of [8, 10]) {
    const d = make(count);
    const site = roundtrip(buildPlatformWorkbook(d, 'loilonote'));
    const mine = roundtrip(loilo.buildLegacyWorkbook(d));
    assert.deepEqual(mine.SheetNames, site.SheetNames);
    assert.deepEqual(rowsOf(mine), rowsOf(site), `LoiLoNote 九欄 ${count} 題與網站版不一致`);
    for (const [addr, cell] of Object.entries(mine.Sheets[mine.SheetNames[0]])) if (!addr.startsWith('!')) assert.equal(cell.f, undefined, `九欄 ${addr} 被當成公式`);
  }
  assert.throws(() => loilo.buildLegacyWorkbook(bad));
  checks++;

  // 沒有文章就不放 questionOnly；錯誤資料要擋下
  const noArticle = rowsOf(roundtrip(loilo.buildWorkbook({ ...make(3), articleContent: '' })));
  assert.equal(noArticle.length, 2 + 3);
  assert.equal(noArticle[2][0], 'radio');
  assert.equal(loilo.validate(bad).length, 2);
  const tooLong = make(2);
  tooLong.questions[0].question = '字'.repeat(1000);
  assert.equal(loilo.validate(tooLong).length, 1);
  assert.throws(() => loilo.buildWorkbook(tooLong));
  checks++;
}

// ---- 3. 提示詞不可與網站後端分歧 ----
function backendLines(file) {
  const src = fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
  // 一個檔案可能有好幾個 definePrompt：全部取出來
  const bodies = [...src.matchAll(/prompt: `([\s\S]*?)`,\n\}\);/g)].map((m) => m[1]);
  assert.ok(bodies.length, `${file} 找不到提示詞`);
  return bodies.join('\n').replace(/\\`/g, '`').split('\n').map((l) => l.trim())
    .filter((l) => l && !l.includes('{{') && !l.includes('{{{'));
}

(async () => {
  const prompt = await import(path.join(root, 'extension/lib/prompt.js').replace(/\\/g, '/').replace(/^/, 'file:///'));
  const gemini = await import(path.join(root, 'extension/lib/gemini.js').replace(/\\/g, '/').replace(/^/, 'file:///'));
  const opts = [['8-questions', 'zh-TW'], ['10-questions', 'en'], ['5-questions', 'zh-TW']];
  const imageAll = opts.map(([questionMode, languageMode]) => prompt.imagePrompt({ questionMode, languageMode })).join('\n');
  const textAll = [
    ...opts.map(([questionMode, languageMode]) => prompt.textPrompt({ text: 'X', questionMode, languageMode })),
    prompt.textPrompt({ text: 'X', questionMode: '8-questions', languageMode: 'zh-TW', grade: '3' }),
  ].join('\n');
  for (const line of backendLines('functions/src/flows/generate-from-images.ts')) assert.ok(imageAll.includes(line), `圖片提示詞少了：${line}`);
  for (const line of backendLines('functions/src/flows/generate-from-text.ts')) assert.ok(textAll.includes(line), `文字提示詞少了：${line}`);
  checks++;

  // ---- 3b. 依年級改寫：三份年級標準一致、改寫提示詞與後端一致、年級段落只在選了年級時出現 ----
  const gradeSrc = JSON.parse(fs.readFileSync(path.join(root, 'src/lib/gradeLevels.json'), 'utf8'));
  const gradeFn = JSON.parse(fs.readFileSync(path.join(root, 'functions/src/flows/grade-levels.json'), 'utf8'));
  assert.equal(JSON.stringify(gradeFn), JSON.stringify(gradeSrc), 'functions 的年級標準和 src/lib/gradeLevels.json 不同，請執行 npm run sync:extension');
  assert.equal(JSON.stringify(prompt.GRADE_LEVELS), JSON.stringify(gradeSrc), '擴充套件的年級標準和 src/lib/gradeLevels.json 不同，請執行 npm run sync:extension');
  assert.equal(gradeSrc.map((g) => g.id).join(','), '1,2,3,4,5,6,7,8,9');
  for (const g of gradeSrc) assert.ok(['國小', '國中'].includes(g.stage), `年級 ${g.id} 少了 stage`);
  assert.ok(prompt.rewritePrompt({ text: 'X', grade: '8' }).includes('你是國中國文老師'), '國中年級要用國中國文老師的角色');
  assert.ok(prompt.rewritePrompt({ text: 'X', grade: '3' }).includes('你是國小國語文老師'));
  for (const g of gradeSrc) assert.ok(g.label && g.short && g.rewrite.length && g.questions.length, `年級 ${g.id} 資料不完整`);
  const rewriteAll = gradeSrc.flatMap((g) => [prompt.rewritePrompt({ text: 'X', grade: g.id }), prompt.rewritePrompt({ grade: g.id })]).join('\n');
  for (const line of backendLines('functions/src/flows/rewrite-for-grade.ts')) assert.ok(rewriteAll.includes(line), `改寫提示詞少了：${line}`);
  for (const g of gradeSrc) {
    const tp = prompt.textPrompt({ text: 'X', questionMode: '8-questions', languageMode: 'zh-TW', grade: g.id });
    assert.ok(tp.includes(`# 🎒 適讀年級：${g.label}`));
    for (const l of g.questions) assert.ok(tp.includes(`- ${l}`), `年級出題標準沒放進提示詞：${l}`);
    const rp = prompt.rewritePrompt({ text: '原文', grade: g.id });
    for (const l of g.rewrite) assert.ok(rp.includes(`- ${l}`), `年級改寫標準沒放進提示詞：${l}`);
    assert.ok(rp.includes('<ARTICLE>\n原文\n</ARTICLE>'));
  }
  assert.ok(!prompt.textPrompt({ text: 'X', questionMode: '8-questions', languageMode: 'zh-TW' }).includes('適讀年級'), '沒選年級時不可出現年級段落');
  assert.ok(!prompt.rewritePrompt({ grade: '2' }).includes('<ARTICLE>'), '圖片改寫不應有 ARTICLE 區塊');
  assert.throws(() => prompt.rewritePrompt({ text: 'X', grade: '10' }));
  // 沒分段的改寫結果要自動分段；已分段的不動
  const blob = '學校後面有一塊長滿雜草的空地。那裡的雜草又高又亂，看起來很可怕。大家走過去的時候都沒有注意它。去年秋天，自然老師有一個很棒的好想法。他笑著說：「我們一起來種菜吧！」同學們戴上手套一起拔草。泥土裡有很多石頭，鋤頭常常卡住。過了兩個月，小白菜終於長大了。';
  const paras = prompt.ensureParagraphs(blob).split('\n\n');
  assert.equal(paras.length, 3);
  assert.equal(paras.join(''), blob);
  assert.ok(paras[1].includes('種菜吧！」同學們'), '引號要跟著句子，不可被切開');
  assert.equal(prompt.ensureParagraphs('第一段。\n\n第二段。'), '第一段。\n\n第二段。');
  assert.equal(prompt.ensureParagraphs('短短一句。'), '短短一句。');
  const tsSrc = fs.readFileSync(path.join(root, 'functions/src/flows/rewrite-for-grade.ts'), 'utf8').replace(/\r\n/g, '\n');
  const jsSrc = fs.readFileSync(path.join(root, 'extension/lib/prompt.js'), 'utf8').replace(/\r\n/g, '\n');
  const re = (src) => (src.match(/const sentences = t\.match\((.*?)\) \?\?/) || [])[1];
  assert.ok(re(tsSrc) && re(tsSrc) === re(jsSrc), '網站與擴充套件的自動分段規則不同');
  checks++;

  // ---- 3c. YouTube 影片出題（v0.9.0） ----
  const yt = await import(path.join(root, 'extension/lib/youtube.js').replace(/\\/g, '/').replace(/^/, 'file:///'));
  const ID = '9hE5-98ZeCg';
  for (const u of [`https://www.youtube.com/watch?v=${ID}`, `https://m.youtube.com/watch?v=${ID}&t=40s`, `https://youtu.be/${ID}?t=40`,
    `youtube.com/shorts/${ID}`, `https://www.youtube.com/embed/${ID}`, `https://www.youtube.com/live/${ID}?si=x`, ID]) {
    assert.equal(yt.parseYouTubeId(u), ID, u);
  }
  for (const u of ['https://example.com/watch?v=' + ID, 'https://www.youtube.com/@channel', 'https://www.youtube.com/watch?v=short', '', null]) {
    assert.equal(yt.parseYouTubeId(u), null, String(u));
  }
  assert.equal(yt.startFromUrl(`https://youtu.be/${ID}?t=90`), 90);
  assert.equal(yt.startFromUrl(`https://www.youtube.com/watch?v=${ID}&t=1m30s`), 90);
  assert.equal(yt.startFromUrl(`https://www.youtube.com/watch?v=${ID}`), null);
  assert.equal(yt.parseTime('2:30'), 150);
  assert.equal(yt.parseTime('1:02:03'), 3723);
  assert.equal(yt.parseTime('２'), NaN);
  assert.equal(yt.parseTime('2：30'), 150, '全形冒號也要接受');
  assert.equal(yt.parseTime(''), null);
  assert.ok(Number.isNaN(yt.parseTime('2:75')));
  assert.equal(yt.formatTime(90), '01:30');
  assert.equal(yt.formatTime(3723), '1:02:03');
  assert.equal(yt.checkRange('02:00', '01:00').error, '結束時間要比開始時間晚。');
  assert.ok(yt.checkRange('02:00', '02:10').error.includes('太短'));
  assert.deepEqual(yt.checkRange('', ''), { start: null, end: null, error: '' });
  assert.equal(yt.rangeLabel(90, null), '從 01:30 開始');
  assert.equal(yt.rangeLabel(null, null), '完整影片');
  const va = yt.videoArticle({ id: ID, title: '水循環', start: 90, end: 390, summary: '【00:10】雲。' });
  assert.ok(va.startsWith('🎬 影片：水循環\n[▶ 觀看影片（01:30～06:30）](https://youtu.be/9hE5-98ZeCg?t=90)'), va);
  assert.ok(va.endsWith('影片重點摘要：\n【00:10】雲。'));
  assert.ok(yt.videoArticle({ id: ID, title: 't', summary: 's' }).includes(`[▶ 觀看影片](https://youtu.be/${ID})`));
  assert.equal(yt.plainLinks('看 [▶ 觀看影片](https://youtu.be/x?t=9) 吧'), '看 ▶ 觀看影片：https://youtu.be/x?t=9 吧');
  const vp = prompt.videoPrompt({ questionMode: '10-questions', languageMode: 'zh-TW', grade: '2', title: '水循環', rangeText: '01:30～06:30' });
  assert.ok(vp.includes('**共 10 題**') && vp.includes('觀看理解') && vp.includes('MM:SS') && vp.includes('「水循環」') && vp.includes('01:30～06:30'));
  for (const l of gradeSrc[1].rewrite.concat(gradeSrc[1].questions)) assert.ok(vp.includes(`- ${l}`), `影片提示詞少了二年級標準：${l}`);
  assert.ok(!prompt.videoPrompt({ questionMode: '8-questions', languageMode: 'en' }).includes('適讀年級'));
  assert.deepEqual(gemini.videoPart({ id: ID, start: 90, end: 390 }), { file_data: { file_uri: `https://www.youtube.com/watch?v=${ID}` }, video_metadata: { start_offset: '90s', end_offset: '390s' } });
  assert.deepEqual(gemini.videoPart({ id: ID }), { file_data: { file_uri: `https://www.youtube.com/watch?v=${ID}` } });
  const originalFetch = global.fetch;
  try {
    let request;
    global.fetch = async (url, options) => {
      request = { url, options };
      return { ok: true, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '這是辨識文字。' }] } }] }) };
    };
    assert.equal(await gemini.transcribeAudio({ key: 'test-key', model: 'test-model', mimeType: 'audio/mpeg', base64: 'YWJj' }), '這是辨識文字。');
    assert.equal(request.options.headers['x-goog-api-key'], 'test-key');
    assert.deepEqual(JSON.parse(request.options.body).contents[0].parts[0], { inline_data: { mime_type: 'audio/mpeg', data: 'YWJj' } });
    assert.equal(await gemini.transcribeYouTube({ key: 'test-key', model: 'test-model', video: { id: ID, start: 90, end: 390 } }), '這是辨識文字。');
    assert.deepEqual(JSON.parse(request.options.body).contents[0].parts[0], gemini.videoPart({ id: ID, start: 90, end: 390 }));
    global.fetch = async (url, options) => {
      request = { url, options };
      return { ok: true, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '中文閱讀文章。' }] } }] }) };
    };
    assert.equal(await gemini.articleFromTranscript({ key: 'test-key', model: 'test-model', transcript: 'An English transcript.', grade: '2' }), '中文閱讀文章。');
    const articlePrompt = JSON.parse(request.options.body).contents[0].parts[0].text;
    assert.ok(articlePrompt.includes('繁體中文') && articlePrompt.includes('不得增加') && articlePrompt.includes('An English transcript.'));
    global.fetch = async () => ({ ok: true, json: async () => ({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '不完整' }] } }] }) });
    await assert.rejects(gemini.transcribeAudio({ key: 'test-key', model: 'test-model', mimeType: 'audio/mpeg', base64: 'YWJj' }), /未完成/);
    await assert.rejects(gemini.transcribeYouTube({ key: 'test-key', model: 'test-model', video: { id: ID } }), /未完成/);

    let calls = 0;
    const goodQuestions = prompt.PIRLS_LEVELS.flatMap((level) => [0, 1].map(() => ({ question: '測試問題', options: ['甲', '乙', '丙', '丁'], correctAnswerIndex: 0, explanation: '請閱讀文章', pirlsLevel: level })));
    global.fetch = async () => {
      calls++;
      if (calls <= 2) return { ok: false, status: 503, statusText: 'unavailable', json: async () => ({ error: { message: 'temporary server issue' } }) };
      const response = calls === 3 ? '影片語音逐字稿' : calls === 4 ? '根據語音整理的中文文章。' : JSON.stringify({ title: '標題', questions: goodQuestions });
      return { ok: true, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: response }] } }] }) };
    };
    const fallback = await gemini.generateQuestions({ key: 'test-key', model: 'test-model', video: { id: ID }, questionMode: '8-questions', languageMode: 'zh-TW' });
    assert.equal(calls, 5);
    assert.equal(fallback.transcript, '影片語音逐字稿');
    assert.equal(fallback.data.articleContent, '根據語音整理的中文文章。');
    assert.ok(fallback.videoAudioFallback && fallback.warnings.some(w => w.includes('影片語音')));
    const urls = [];
    global.fetch = async (url) => {
      urls.push(url);
      const callNumber = urls.length;
      if (callNumber <= 3) return { ok: false, status: 503, statusText: 'unavailable', json: async () => ({ error: { message: 'temporary server issue' } }) };
      const response = callNumber === 4 ? '影片語音逐字稿' : callNumber === 5 ? '根據語音整理的中文文章。' : JSON.stringify({ title: '標題', questions: goodQuestions });
      return { ok: true, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: response }] } }] }) };
    };
    const alternate = await gemini.generateQuestions({ key: 'test-key', model: 'gemini-3.1-flash-lite', availableModels: ['gemini-3.1-flash-lite', 'gemini-2.5-flash', 'gemini-2.5-pro'], video: { id: ID }, questionMode: '8-questions', languageMode: 'zh-TW' });
    assert.equal(urls.length, 6);
    assert.ok(urls.slice(0, 3).every(u => u.includes('gemini-3.1-flash-lite')));
    assert.ok(urls.slice(3).every(u => u.includes('gemini-2.5-flash')));
    assert.equal(alternate.model, 'gemini-2.5-flash');
    let quotaCalls = 0;
    global.fetch = async () => {
      quotaCalls++;
      const status = quotaCalls <= 2 ? 503 : 429;
      return { ok: false, status, statusText: 'failure', json: async () => ({ error: { message: 'failure' } }) };
    };
    await assert.rejects(gemini.generateQuestions({ key: 'test-key', model: 'gemini-3.1-flash-lite', availableModels: ['gemini-2.5-flash'], video: { id: ID }, questionMode: '8-questions', languageMode: 'zh-TW' }), e => e.status === 429);
    assert.equal(quotaCalls, 3, '語音辨識遇到額度限制不可換模型或重試');
    calls = 0;
    const saved = [];
    global.fetch = async () => {
      calls++;
      if (calls !== 3) return { ok: false, status: 503, statusText: 'unavailable', json: async () => ({ error: { message: 'temporary server issue' } }) };
      return { ok: true, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '即使後續失敗也要保存的逐字稿' }] } }] }) };
    };
    await assert.rejects(
      gemini.generateQuestions({ key: 'test-key', model: 'test-model', video: { id: ID }, questionMode: '8-questions', languageMode: 'zh-TW', onVideoTranscript: async (transcript, source) => saved.push({ transcript, id: source.id }) }),
      e => e.videoTranscript === '即使後續失敗也要保存的逐字稿' && e.stage === 'article' && e.status === 503 && e.message.includes('文章整理失敗（HTTP 503）') && e.message.includes('逐字稿已保存')
    );
    assert.deepEqual(saved, [{ transcript: '即使後續失敗也要保存的逐字稿', id: ID }]);
    assert.equal(calls, 6, '文章 503 最多重試兩次，不可進入出題');
    calls = 0;
    await assert.rejects(
      gemini.generateQuestions({ key: 'test-key', model: 'test-model', video: { id: ID }, questionMode: '8-questions', languageMode: 'zh-TW', onVideoTranscript: async () => { throw new Error('儲存失敗'); } }),
      e => e.stage === 'save' && e.message.includes('儲存失敗') && e.videoTranscript === '即使後續失敗也要保存的逐字稿'
    );
    assert.equal(calls, 3, '逐字稿保存失敗後不可進入文章整理');
    calls = 0;
    global.fetch = async () => { calls++; return { ok: false, status: 429, statusText: 'quota', json: async () => ({ error: { message: 'quota' } }) }; };
    await assert.rejects(gemini.generateQuestions({ key: 'test-key', model: 'test-model', video: { id: ID }, questionMode: '8-questions', languageMode: 'zh-TW' }), e => e.stage === 'video' && e.status === 429 && e.message.includes('HTTP 429') && e.message.includes('額度'));
    assert.equal(calls, 1, '額度錯誤不可自動重複呼叫');
    calls = 0;
    global.fetch = async () => { calls++; return { ok: false, status: 500, statusText: 'secret text', json: async () => ({ error: { message: 'test-key secret text' } }) }; };
    await assert.rejects(gemini.generateQuestions({ key: 'test-key', model: 'test-model', video: { id: ID }, questionMode: '8-questions', languageMode: 'zh-TW' }), e => e.stage === 'transcription' && e.status === 500 && e.detail === 'test-key secret text' && e.message.includes('影片語音辨識失敗（HTTP 500）') && !e.message.includes('test-key') && !e.message.includes('secret text'));
    assert.equal(calls, 3, '直接影片與語音辨識失敗要停止');
    calls = 0;
    global.fetch = async () => {
      calls++;
      if (calls <= 2 || calls >= 5) return { ok: false, status: 503, statusText: '', json: async () => ({ error: { message: 'secret text' } }) };
      const response = calls === 3 ? '影片語音逐字稿' : '根據語音整理的中文文章。';
      return { ok: true, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: response }] } }] }) };
    };
    await assert.rejects(gemini.generateQuestions({ key: 'test-key', model: 'test-model', video: { id: ID }, questionMode: '8-questions', languageMode: 'zh-TW', onVideoTranscript: async () => {} }), e => e.stage === 'questions' && e.status === 503 && e.message.includes('出題失敗（HTTP 503）') && e.videoTranscript === '影片語音逐字稿');
    const requests = [];
    global.fetch = async (url, options) => {
      const body = JSON.parse(options.body);
      requests.push(body);
      const response = requests.length === 1 ? '已整理的中文文章。' : JSON.stringify({ title: '標題', questions: goodQuestions });
      return { ok: true, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: response }] } }] }) };
    };
    let savedArticle;
    const resumed = await gemini.resumeVideoQuestions({ key: 'test-key', model: 'test-model', transcript: '已保存的逐字稿', grade: '6', questionMode: '8-questions', languageMode: 'zh-TW', onVideoArticle: async (article, grade) => { savedArticle = { article, grade }; } });
    assert.deepEqual(savedArticle, { article: '已整理的中文文章。', grade: '6' });
    assert.equal(resumed.data.articleContent, savedArticle.article);
    assert.equal(requests.length, 2, '接續應只整理文章和出題');
    assert.ok(requests.every(body => body.contents[0].parts.every(part => !part.file_data)), '接續時不得重新傳送影片');
    requests.length = 0;
    global.fetch = async (url, options) => {
      requests.push(JSON.parse(options.body));
      return { ok: true, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ title: '標題', questions: goodQuestions }) }] } }] }) };
    };
    const fromArticle = await gemini.resumeVideoQuestions({ key: 'test-key', model: 'test-model', transcript: '已保存的逐字稿', article: savedArticle.article, grade: '6', questionMode: '8-questions', languageMode: 'zh-TW' });
    assert.equal(requests.length, 1, '文章已保存時應直接出題');
    assert.equal(fromArticle.data.articleContent, savedArticle.article);
    calls = 0;
    global.fetch = async () => {
      calls++;
      if (calls < 3) return { ok: false, status: 503, statusText: 'temporary', json: async () => ({ error: { message: 'temporary' } }) };
      return { ok: true, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ title: '標題', questions: goodQuestions }) }] } }] }) };
    };
    const retried = await gemini.resumeVideoQuestions({ key: 'test-key', model: 'test-model', transcript: '逐字稿', article: '保存的文章', grade: '6', questionMode: '8-questions', languageMode: 'zh-TW' });
    assert.equal(calls, 3, '出題 503 應有限重試，不能重新讀取影片或文章');
    assert.equal(retried.data.articleContent, '保存的文章');
    global.fetch = async () => ({ ok: false, status: 429, statusText: 'quota', json: async () => ({ error: { message: 'quota' } }) });
    await assert.rejects(gemini.resumeVideoQuestions({ key: 'test-key', model: 'test-model', transcript: '僅在記憶體的逐字稿', saved: false, questionMode: '8-questions', languageMode: 'zh-TW' }), e => e.stage === 'article' && !e.message.includes('逐字稿已保存'));
  } finally { global.fetch = originalFetch; }
  checks++;

  // ---- 4. 結果檢查與模型排序 ----
  const good = { title: 't', articleContent: 'a', questions: prompt.PIRLS_LEVELS.flatMap((l) => [0, 1].map(() => ({ question: 'q', options: ['1', '2', '3', '4'], correctAnswerIndex: 1, explanation: 'e', pirlsLevel: l }))) };
  assert.deepEqual(gemini.checkResult(gemini.normalize(good), '8-questions'), { fatal: [], warnings: [] });
  const tenWarn = gemini.checkResult(gemini.normalize(good), '10-questions');
  assert.equal(tenWarn.fatal.length, 0);
  assert.equal(tenWarn.warnings.length, 2);
  const broken = JSON.parse(JSON.stringify(good));
  broken.questions[0].options.pop();
  broken.questions[1].pirlsLevel = 'guess';
  assert.equal(gemini.checkResult(gemini.normalize(broken), '8-questions').fatal.length, 2);
  checks++;

  const sorted = gemini.sortModels(['gemini-2.5-pro', 'gemini-2.0-flash-lite', 'gemini-2.5-flash', 'gemini-3.0-flash-preview', 'gemini-2.5-flash-preview-tts', 'gemini-2.0-flash', 'gemini-flash-latest', 'gemini-embedding-001', 'gemma-3-27b-it', 'gemini-2.5-flash-lite', 'gemini-3.1-flash-lite-preview']);
  assert.deepEqual(sorted, ['gemini-2.5-flash-lite', 'gemini-2.0-flash-lite', 'gemini-3.1-flash-lite-preview', 'gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-flash-latest', 'gemini-3.0-flash-preview', 'gemini-2.5-pro']);
  checks++;

  // 升級時：沒手動選過模型 → 換成 Flash-Lite；手動選過 → 不動
  const models = ['gemini-2.5-flash', 'gemini-2.5-flash-lite'];
  assert.equal(gemini.upgradeDefaultModel({ apiKey: 'k', model: 'gemini-2.5-flash', models }), 'gemini-2.5-flash-lite');
  assert.equal(gemini.upgradeDefaultModel({ apiKey: 'k', model: 'gemini-2.5-flash', models, modelChosenByUser: true }), null);
  assert.equal(gemini.upgradeDefaultModel({ apiKey: 'k', model: 'gemini-2.5-flash-lite', models }), null);
  assert.equal(gemini.upgradeDefaultModel({ apiKey: '', model: 'gemini-2.5-flash', models }), null);
  checks++;

  // 版本比較
  const upd = await import(path.join(root, 'extension/lib/update.js').replace(/\\/g, '/').replace(/^/, 'file:///'));
  assert.ok(upd.isNewer('0.10.0', '0.9.9'));
  assert.ok(upd.isNewer('1.0', '0.9.9'));
  assert.ok(!upd.isNewer('0.5.0', '0.5.0'));
  assert.ok(!upd.isNewer('0.4.9', '0.5.0'));
  checks++;

  // 商店安裝判斷：商店版不查網站版號（Chrome 會自動更新），手動載入的才提醒
  assert.ok(upd.isStoreInstall({ update_url: 'https://clients2.google.com/service/update2/crx' }, 'someotherid'));
  assert.ok(upd.isStoreInstall({}, upd.STORE_ID));
  assert.ok(!upd.isStoreInstall({}, 'abcdefghijklmnopabcdefghijklmnop'));
  assert.equal(upd.STORE_URL, 'https://chromewebstore.google.com/detail/cfbehdinangicblpbnockoofeccmoidp');
  checks++;

  // 答案依據（answerEvidence）只給老師看：AI 回傳會保留在題組裡，但任何匯出檔都不能出現
  {
    const SECRET = '答案依據測試字串XYZ';
    const withEvidence = make(8);
    withEvidence.questions.forEach((q) => { q.answerEvidence = `${SECRET}：第 1 段「原句」`; });
    const norm = gemini.normalize(JSON.parse(JSON.stringify(withEvidence)));
    assert.ok(norm.questions.every((q) => q.answerEvidence.startsWith(SECRET)), 'normalize 要保留答案依據');
    assert.equal(gemini.normalize(make(1)).questions[0].answerEvidence, '', '舊題組沒有答案依據時是空字串');
    const item = prompt.RESPONSE_SCHEMA.properties.questions.items;
    assert.ok(item.required.includes('answerEvidence'));
    assert.ok(item.propertyOrdering.indexOf('answerEvidence') < item.propertyOrdering.indexOf('correctAnswerIndex'), '答案依據要排在正解前面');
    const flat = (wb) => JSON.stringify(rowsOf(roundtrip(wb)));
    const outputs = {
      '擴充 PaGamO 選擇題': flat(buildWorkbook(withEvidence, { group: false })),
      '擴充 PaGamO 題組': flat(buildWorkbook(withEvidence, { group: true })),
      '擴充 LoiLoNote 題組': flat(loilo.buildWorkbook(withEvidence)),
      '擴充 LoiLoNote 九欄': flat(loilo.buildLegacyWorkbook(withEvidence)),
      '網站 PaGamO 選擇題': flat(buildPaGamOWorkbook(withEvidence, false)),
      '網站 PaGamO 題組': flat(buildPaGamOWorkbook(withEvidence, true)),
    };
    const { buildPlatformWorkbook: bpw } = load('src/lib/platformExports.ts');
    for (const fmt of ['wayground', 'loilonote', 'wordwall', 'kahoot']) {
      const tpl = ['kahoot', 'wayground'].includes(fmt) ? XLSX.readFile(path.join(root, 'public/export-templates', `${fmt}.xlsx`)) : undefined;
      outputs[`網站 ${fmt}`] = flat(bpw(withEvidence, fmt, 60, tpl));
    }
    for (const [name, text] of Object.entries(outputs)) assert.ok(!text.includes(SECRET), `${name} 匯出檔不可以出現答案依據`);
    checks++;
  }

  // ZIP 打包：版本要與 CHANGELOG 最新一筆一致
  const manifest = JSON.parse(fs.readFileSync(ext('manifest.json'), 'utf8'));
  const changelog = JSON.parse(fs.readFileSync(ext('CHANGELOG.json'), 'utf8'));
  assert.equal(changelog[0].version, manifest.version, 'manifest 版本與 CHANGELOG.json 最新一筆不一致');
  checks++;

  console.log(`Extension tests passed: ${checks} checks.`);
})().catch((e) => { console.error(e); process.exit(1); });
