// 手動整合測試：由執行環境提供 GEMINI_API_KEY，不讀取或輸出正式使用者資料。
const assert = require('node:assert/strict');
const { GoogleGenAI } = require('@google/genai');
const { createCanvas } = require('../../node_modules/@napi-rs/canvas');
const { runGenerateFromText } = require('../lib/flows/generate-from-text');
const { runGenerateFromImages } = require('../lib/flows/generate-from-images');
const { runRewriteForGrade } = require('../lib/flows/rewrite-for-grade');

(async () => {
  if (!process.env.GEMINI_API_KEY) throw new Error('缺少測試所需的 API 金鑰');
  const client = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const models = await client.models.list();
  let found = false;
  for await (const model of models) if (model.name === 'models/gemini-3.5-flash-lite') found = true;
  assert.ok(found, '模型未出現在可用清單');
  const article = '小明在校園發現一盆乾枯的花。老師說花需要水和陽光。小明每天早上澆水，也把花移到窗邊。一週後，花長出綠葉。小明很開心，決定繼續照顧它。';
  const canvas = createCanvas(1000, 300);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 1000, 300);
  ctx.fillStyle = 'black'; ctx.font = '36px Microsoft JhengHei';
  ['小明在校園發現一盆乾枯的花。', '老師說花需要水和陽光。', '小明每天澆水，也把花移到窗邊。', '一週後，花長出綠葉。'].forEach((line, i) => ctx.fillText(line, 20, 55 + 55 * i));
  const photo = `data:image/png;base64,${canvas.toBuffer('image/png').toString('base64')}`;
  const usage = [];
  const text = await runGenerateFromText({ text: article, questionMode: '5-questions', languageMode: 'zh-TW' }, u => usage.push(u));
  assert.equal(text.articleContent, article); assert.equal(text.questions.length, 5);
  assert.ok(text.questions.every(q => q.options.length === 4));
  console.log('文字出題：5 題、原文與選項格式通過');
  const images = await runGenerateFromImages({ photoDataUris: [photo], questionMode: '5-questions', languageMode: 'zh-TW' }, u => usage.push(u));
  assert.equal(images.questions.length, 5); assert.ok(images.articleContent.length > 0);
  console.log('圖片出題：辨識文章並產生 5 題');
  for (const input of [{ text: article, grade: '2' }, { photoDataUris: [photo], grade: '2' }]) {
    const result = await runRewriteForGrade(input, u => usage.push(u));
    assert.ok(result.articleContent.length > 0);
  }
  assert.equal(usage.length, 4); assert.ok(usage.every(u => u.inputTokens > 0 && u.outputTokens > 0));
  console.log('文字及圖片年級改寫：通過；4 次用量資料均有記錄');
})().catch(error => { console.error('整合測試失敗：', error.message); process.exitCode = 1; });
