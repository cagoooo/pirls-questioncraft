// tools/test-gemini-skill.cjs
// 回歸保護：確保 Gemini 技能改採官方一鍵分享連結，不再要求老師下載 ZIP／SKILL.md 再手動上傳。
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const ROOT = path.resolve(__dirname, '..');
const EXPECTED_SHARE_URL =
  'https://gemini.google.com/customize/skills/d/13No5p6IcUo7m-9SW-Bw-U5rS6SoT0Z9b?usp=sharing';

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const skillModule = read('src/lib/geminiSkill.ts');
const guideCard = read('src/components/ExtensionGuideCard.tsx');
const quotaPool = read('functions/src/quota-pool.ts');
const homePage = read('src/app/page.tsx');
const helpDialog = read('src/components/HelpDialog.tsx');
const extPage = read('src/app/extension/page.tsx');
const adminPage = read('src/app/admin/page.tsx');

// 1. 前端與後端單一來源 URL 必須完全一致
assert.ok(skillModule.includes(EXPECTED_SHARE_URL), 'src/lib/geminiSkill.ts 必須包含正確的 Gemini 技能分享連結');
assert.ok(quotaPool.includes(EXPECTED_SHARE_URL), 'functions/src/quota-pool.ts 必須包含正確的 Gemini 技能分享連結');

// 2. 引導卡不再出現舊版下載 SKILL.md／手動建立上傳步驟
assert.doesNotMatch(guideCard, /download="SKILL\.md"/, '不應再有 download="SKILL.md"');
assert.doesNotMatch(guideCard, /下載 Gemini 技能檔/, '不應再要求下載 Gemini 技能檔');
assert.doesNotMatch(guideCard, /建立 ▾/, '不應再出現舊版「建立 ▾ → 上傳」手動步驟');
assert.doesNotMatch(guideCard, /window\.open\(/, '改為原生超連結直接跳轉，不應再依賴易被擋的 window.open');

// 3. 引導卡與各入口都有明確接上分享連結常數
assert.match(guideCard, /GEMINI_SKILL_SHARE_URL/, 'ExtensionGuideCard 必須使用 GEMINI_SKILL_SHARE_URL');
assert.match(guideCard, /一鍵加入我的 Gemini/, 'ExtensionGuideCard 應提供一鍵加入主按鈕');
assert.match(guideCard, /複製技能連結/, 'ExtensionGuideCard 應提供複製技能連結按鈕');
assert.match(homePage, /GEMINI_SKILL_SHARE_URL/, '首頁頂部列與 Hero 卡片應串接一鍵加入 Gemini 技能');
assert.match(helpDialog, /GEMINI_SKILL_SHARE_URL/, '使用說明應提供一鍵加入 Gemini 技能捷徑');
assert.match(extPage, /GEMINI_SKILL_SHARE_URL/, '擴充說明頁應提供手機／無法裝商店時的 Gemini 技能捷徑');
assert.doesNotMatch(adminPage, />下載技能</, '管理後台表頭不應再寫「下載技能」');

// 4. 後端訊息不再說「下載我們做好的 Gemini 技能」
assert.doesNotMatch(quotaPool, /下載我們做好的 Gemini 技能/, '後端用完訊息應改為分享連結一鍵加入');

console.log('PASS: Gemini 技能一鍵分享連結回歸檢查（前後端連結一致、無舊版下載上傳流程、全站入口齊備）');
