const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.GEMINI_API_KEY = 'test-key';
const requests = [];
let reply;
global.fetch = async (_url, options) => {
  requests.push(JSON.parse(options.body));
  return new Response(JSON.stringify({
    candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(reply) }] }, finishReason: 'STOP' }],
    usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 25, thoughtsTokenCount: 5 },
  }), { status: 200, headers: { 'content-type': 'application/json' } });
};
const { runGenerateFromText } = require('../lib/flows/generate-from-text');
const { runGenerateFromImages } = require('../lib/flows/generate-from-images');
const { runRewriteForGrade } = require('../lib/flows/rewrite-for-grade');
const question = level => ({ question: '題目', options: ['甲', '乙', '丙', '丁'], answerEvidence: '依據', correctAnswerIndex: 0, explanation: '閱讀提示', pirlsLevel: level });
const image = 'data:image/png;base64,aGVsbG8=';

test('文字與圖片出題保留提示詞、圖片、排序、原文及額度計算', async () => {
  reply = { title: '標題', articleContent: '錯誤原文', questions: [question('evaluate & critique'), question('locate & retrieve')] };
  let usage;
  const text = await runGenerateFromText({ text: '測試原文', questionMode: '5-questions', languageMode: 'zh-TW' }, u => { usage = u; });
  assert.equal(text.articleContent, '測試原文');
  assert.equal(text.questions[0].pirlsLevel, 'locate & retrieve');
  assert.deepEqual(usage, { inputTokens: 100, outputTokens: 25, thoughtsTokens: 5 });
  const textBody = requests.at(-1);
  assert.match(textBody.contents[0].parts.map(p => p.text || '').join(''), /共 5 題/);
  assert.equal(textBody.generationConfig.responseMimeType, 'application/json');
  assert.ok(textBody.generationConfig.responseJsonSchema);
  await runGenerateFromImages({ photoDataUris: [image, image], questionMode: '8-questions', languageMode: 'en' });
  const parts = requests.at(-1).contents[0].parts;
  assert.equal(parts.filter(p => p.inlineData?.mimeType === 'image/png').length, 2);
  assert.match(parts.map(p => p.text || '').join(''), /共 8 題/);
});

test('文字與圖片年級改寫正確帶入年級與圖片', async () => {
  reply = { title: '標題', articleContent: '改寫文章。' };
  await runRewriteForGrade({ text: '測試原文', grade: '7' });
  assert.match(requests.at(-1).contents[0].parts.map(p => p.text || '').join(''), /國中國文老師/);
  await runRewriteForGrade({ photoDataUris: [image], grade: '2' });
  assert.ok(requests.at(-1).contents[0].parts.some(p => p.inlineData?.mimeType === 'image/png'));
});

test('拒絕無效圖片與不符合結構的 AI 輸出', async () => {
  await assert.rejects(runGenerateFromImages({ photoDataUris: ['https://example.com/image.png'], questionMode: '5-questions', languageMode: 'zh-TW' }), /圖片格式無效/);
  reply = { title: '缺少文章' };
  await assert.rejects(runRewriteForGrade({ text: '測試原文', grade: '2' }));
});
