// src/lib/geminiSkill.ts
// 共用的 Gemini 技能與 Chrome 擴充套件連結常數（純資料模組，Server / Client Component 皆可直接匯入）

export const EXTENSION_STORE_URL =
  'https://chromewebstore.google.com/detail/cfbehdinangicblpbnockoofeccmoidp';
export const EXTENSION_REVIEW_URL = `${EXTENSION_STORE_URL}/reviews`;

/**
 * Gemini 技能「PaGamO 閱讀題組」（pagamo-reading-set）官方一鍵分享連結：
 * 2027-01-02 更新：改用 Google Gemini 原生技能分享連結，老師點開即自動跳轉並直接加入／複製成自己的技能，
 * 不必再下載 ZIP 或 SKILL.md 檔案手動上傳。
 */
export const GEMINI_SKILL_SHARE_URL =
  'https://gemini.google.com/customize/skills/d/13No5p6IcUo7m-9SW-Bw-U5rS6SoT0Z9b?usp=sharing';

/** PaGamO 題組下載器：把 Gemini 技能產出的題組資料貼進去，一鍵轉成可直接上傳 PaGamO 的 Excel */
export const PAGAMO_GEMINI_URL = 'https://cagoooo.github.io/pagamo-gemini/';

/** 只接受 Google Gemini 官方技能分享網址，避免把任意網址放進按鈕 */
export function safeSkillUrl(url: string | undefined, fallback = GEMINI_SKILL_SHARE_URL): string {
  return typeof url === 'string' && url.startsWith('https://gemini.google.com/customize/skills/')
    ? url
    : fallback;
}

/** 點擊一鍵加入 Gemini 技能時的輔助提示內容 */
export const GEMINI_SKILL_TOAST = {
  title: '正在跳轉至 Gemini 技能頁 ✨',
  description:
    '確認右上角是您要使用的 Google 帳號後，點頁面上的「加入／複製技能」立刻變成自己的專屬技能（免下載、免上傳），開新對話打 @pag 就能出題！',
  duration: 9500,
} as const;
