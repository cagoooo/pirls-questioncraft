// functions/src/guide-click.ts
// v0.4.1：記錄老師點了哪個「改用 Chrome 擴充套件」引導按鈕，看引導有沒有效。
// 2026-12-26：同步收錄教師端珍奶贊助按鈕點擊（只記各入口打開說明窗／前往 BobaMe 的匿名次數）。
// 只記次數（usageStats/{日期} 的 guide-來源-按鈕 欄位），不記是誰點的。

/** 引導或贊助入口出現的位置 */
export const GUIDE_SOURCES = [
  'daily',
  'pool',
  'last-one',
  'banner',
  'hero',
  // 2026-12-26：教師端珍奶贊助 6 個入口（學生頁完全不放）
  'boba-nav',
  'boba-quota',
  'boba-result',
  'boba-footer',
  'boba-float',
  'boba-ext',
] as const;

/** 點了哪個按鈕：商店頁、評論頁、安裝說明、一鍵加入 Gemini 技能、題組下載器／教學、珍奶打開說明窗、珍奶前往 BobaMe */
export const GUIDE_TARGETS = [
  'store',
  'review',
  'install',
  'skill',
  'skill-guide',
  'open',
  'bobame',
] as const;

export type GuideSource = (typeof GUIDE_SOURCES)[number];
export type GuideTarget = (typeof GUIDE_TARGETS)[number];

/** 檢查來源與按鈕都在白名單內，回傳計數欄位名；不合法回 null（避免被灌入任意欄位） */
export function guideClickEvent(source: unknown, target: unknown): `guide-${GuideSource}-${GuideTarget}` | null {
  if (!GUIDE_SOURCES.includes(source as GuideSource)) return null;
  if (!GUIDE_TARGETS.includes(target as GuideTarget)) return null;
  return `guide-${source as GuideSource}-${target as GuideTarget}`;
}
