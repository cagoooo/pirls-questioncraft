// functions/test/guide-click.test.cjs
// 2026-11-26：引導按鈕點擊計數白名單（新增 Gemini 技能兩個按鈕）
// 2026-12-26：新增教師端珍奶贊助按鈕匿名點擊計數
const test = require('node:test');
const assert = require('node:assert/strict');
const { guideClickEvent } = require('../lib/guide-click');

test('原本的擴充套件按鈕照常計數', () => {
  assert.equal(guideClickEvent('daily', 'store'), 'guide-daily-store');
  assert.equal(guideClickEvent('pool', 'review'), 'guide-pool-review');
  assert.equal(guideClickEvent('banner', 'install'), 'guide-banner-install');
});

test('新增：一鍵加入 Gemini 技能、開啟題組下載器／技能教學', () => {
  assert.equal(guideClickEvent('daily', 'skill'), 'guide-daily-skill');
  assert.equal(guideClickEvent('pool', 'skill-guide'), 'guide-pool-skill-guide');
  assert.equal(guideClickEvent('hero', 'skill'), 'guide-hero-skill');
  assert.equal(guideClickEvent('banner', 'skill'), 'guide-banner-skill');
  assert.equal(guideClickEvent('last-one', 'skill'), 'guide-last-one-skill');
});

test('新增：教師端珍奶贊助各入口點擊（開說明窗與前往 BobaMe）', () => {
  assert.equal(guideClickEvent('boba-nav', 'open'), 'guide-boba-nav-open');
  assert.equal(guideClickEvent('boba-quota', 'bobame'), 'guide-boba-quota-bobame');
  assert.equal(guideClickEvent('boba-result', 'open'), 'guide-boba-result-open');
  assert.equal(guideClickEvent('boba-footer', 'bobame'), 'guide-boba-footer-bobame');
  assert.equal(guideClickEvent('boba-float', 'open'), 'guide-boba-float-open');
  assert.equal(guideClickEvent('boba-ext', 'bobame'), 'guide-boba-ext-bobame');
});

test('不在白名單的來源或按鈕一律拒絕', () => {
  assert.equal(guideClickEvent('evil', 'skill'), null);
  assert.equal(guideClickEvent('daily', 'anything'), null);
  assert.equal(guideClickEvent('boba-student', 'open'), null);
  assert.equal(guideClickEvent(undefined, undefined), null);
  assert.equal(guideClickEvent('daily', '__proto__'), null);
});
