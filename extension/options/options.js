import { getSettings, saveSettings, currentTerm } from '../lib/store.js';
import { testKey } from '../lib/gemini.js';
import { checkUpdate, isStoreInstall, getPendingStoreUpdate, requestStoreUpdateCheck, applyStoreUpdate, DOWNLOAD_URL, INSTALL_URL } from '../lib/update.js';
import { renderFooter } from '../ui/footer.js';
import { initTour } from '../ui/tour.js';

const $ = (id) => document.getElementById(id);
const keyInput = $('key');
const status = $('keyStatus');

function show(type, html) {
  status.className = `notice ${type}`;
  status.innerHTML = html;
}

function fillModels(models, current) {
  const sel = $('model');
  sel.innerHTML = '';
  for (const m of models) {
    const opt = document.createElement('option');
    opt.value = m;
    opt.textContent = m;
    sel.appendChild(opt);
  }
  if (current) sel.value = current;
  $('modelBox').classList.toggle('hidden', !models.length);
}

async function init() {
  const s = await getSettings();
  keyInput.value = s.apiKey;
  if (s.apiKey && s.model) show('ok', `✅ 已設定金鑰，使用模型 <b>${s.model}</b>。`);
  else if (!s.apiKey) show('warn', '⚠️ 還沒設定金鑰，設定好才能出題。');
  fillModels(s.models ?? [], s.model);

  $('subject').value = s.subject;
  $('book').value = s.book;
  $('book').placeholder = `空白＝自動用目前學期（${currentTerm()}）`;
  $('chapter').value = s.chapter;
  document.querySelector(`input[name=chapterMode][value=${s.chapterMode}]`).checked = true;
  updatePreview();
  renderFooter();
  initUpdateUi();
  initTour({
    storageKey: 'pirlsOptionsTourDone',
    openBtnId: 'tourOpen',
    focusAfterId: 'key',
    steps: [
      { getEl: () => $('h-key')?.closest('section'), block: 'center', title: '1. 設定自己的 Gemini 免費金鑰', desc: '用個人 Gmail（不要用學校信箱）到 Google AI Studio 建立免費金鑰，貼上後按「儲存並測試」，看到綠色「可以使用」就能出題了！' },
      { getEl: () => $('h-cat')?.closest('section'), block: 'center', title: '2. 設定 PaGamO 題庫分類', desc: '先設定好科目、冊次與章節名稱，之後一鍵上傳到 PaGamO 時就會自動歸類，不用每次重打。' },
      { getEl: () => $('h-log')?.closest('section'), block: 'center', title: '3. 錯誤紀錄本與快速回報', desc: '如果出題或上傳遇到異常，錯誤訊息會記在這裡；按「複製紀錄」貼給資訊組就能快速排錯。' },
      { getEl: () => $('h-safe')?.closest('section'), block: 'center', title: '4. 金鑰安全小提醒與一鍵更新', desc: '金鑰只存在這台電腦；共用電腦用完記得清除。之後有改版也可以隨時按右上角「🔄 檢查更新」一鍵升級！' },
    ],
  });
}

function showStoreUpdateBanner(ver) {
  const el = $('updateBanner');
  if (!el) return;
  const b = document.createElement('b');
  b.textContent = `已下載新版本 v${ver}`;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn small primary';
  btn.textContent = '⚡ 立即套用更新';
  btn.style.marginLeft = '10px';
  btn.addEventListener('click', () => {
    btn.disabled = true;
    btn.textContent = '套用中…';
    applyStoreUpdate();
  });
  el.className = 'notice ok';
  el.replaceChildren('🆕 ', b, '（不用開開發人員模式、也不用重開 Chrome）', btn);
}

async function initUpdateUi() {
  const pending = await getPendingStoreUpdate();
  if (pending) showStoreUpdateBanner(pending);
  const checkBtn = $('checkUpdate');
  if (!checkBtn) return;
  checkBtn.addEventListener('click', async () => {
    const el = $('updateBanner');
    checkBtn.disabled = true;
    checkBtn.textContent = '🔄 檢查中…';
    try {
      const curVer = chrome.runtime.getManifest().version;
      if (isStoreInstall()) {
        const res = await requestStoreUpdateCheck();
        if (!res?.ok) {
          el.className = 'notice warn';
          el.textContent = `⚠️ ${res?.error || '檢查更新失敗，請稍後再試。'}`;
        } else if (res.status === 'update_available') {
          showStoreUpdateBanner(res.version || '');
        } else if (res.status === 'throttled') {
          el.className = 'notice ok';
          el.textContent = `目前版本 v${curVer}（剛剛已檢查過，請稍候幾分鐘再試，或重開 Chrome 也會自動更新）。`;
        } else {
          el.className = 'notice ok';
          el.textContent = `✅ 目前已是最新版本（v${curVer}）！`;
        }
      } else {
        const info = await checkUpdate({ force: true });
        if (info) {
          const a1 = document.createElement('a');
          a1.href = DOWNLOAD_URL; a1.target = '_blank'; a1.rel = 'noopener noreferrer'; a1.textContent = '⬇️ 下載新版';
          const a2 = document.createElement('a');
          a2.href = `${INSTALL_URL}#update`; a2.target = '_blank'; a2.rel = 'noopener noreferrer'; a2.textContent = '怎麼更新？';
          el.className = 'notice ok';
          el.replaceChildren(`🆕 有新版本 v${info.version}（手動安裝版 v${info.current}）　`, a1, '　', a2);
        } else {
          el.className = 'notice ok';
          el.textContent = `✅ 目前已是最新版本（v${curVer}）！`;
        }
      }
    } finally {
      checkBtn.disabled = false;
      checkBtn.textContent = '🔄 檢查更新';
    }
  });
}

$('toggle').addEventListener('click', (e) => {
  const showing = keyInput.type === 'text';
  keyInput.type = showing ? 'password' : 'text';
  e.currentTarget.textContent = showing ? '顯示' : '隱藏';
  e.currentTarget.setAttribute('aria-pressed', String(!showing));
});

$('save').addEventListener('click', async () => {
  const key = keyInput.value.trim();
  if (!key) return show('error', '請先貼上金鑰。');
  if (!/^[\w.-]{20,}$/.test(key)) return show('error', '這串字看起來不像金鑰：請確認只複製了金鑰本身，沒有多餘的空白或文字。');
  const btn = $('save');
  btn.disabled = true;
  show('', '⏳ 正在向 Google 確認金鑰，並找出可用的模型…（約 5～20 秒）');
  await saveSettings({ apiKey: key });
  try {
    const cur = await getSettings();
    const { model, models } = await testKey(key, cur.modelChosenByUser ? cur.model : undefined);
    await saveSettings({ model, models, modelTested: model });
    fillModels(models, model);
    show('ok', `✅ 可以使用！已選好模型 <b>${model}</b>（共找到 ${models.length} 個可用模型）。<br>現在可以到網頁上按工具列的 PIRLS 圖示，或按 <b>Alt+Shift+P</b> 框選截圖出題。`);
  } catch (e) {
    show('error', `❌ ${e.message}`);
  } finally {
    btn.disabled = false;
  }
});

$('clear').addEventListener('click', async () => {
  if (!confirm('確定要從這台電腦清除 Gemini 金鑰嗎？清除後要重新貼上才能出題。')) return;
  await saveSettings({ apiKey: '', model: '', models: [], modelTested: '', modelChosenByUser: false });
  keyInput.value = '';
  fillModels([], '');
  show('warn', '🧹 金鑰已清除。');
});

$('model').addEventListener('change', async (e) => {
  await saveSettings({ model: e.target.value, modelChosenByUser: true });
  show('ok', `✅ 已改用模型 <b>${e.target.value}</b>。`);
});

let saveTimer;
function updatePreview() {
  const subject = $('subject').value.trim() || '閱讀素養題組';
  const book = $('book').value.trim() || currentTerm();
  const mode = document.querySelector('input[name=chapterMode]:checked')?.value ?? 'title';
  const chapter = mode === 'title' ? '（每篇的文章標題）' : ($('chapter').value.trim() || 'PIRLS閱讀理解');
  $('chapter').disabled = mode === 'title';
  $('catPreview').textContent = `${subject} > ${book} > ${chapter}`;
}
function scheduleSave() {
  updatePreview();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    await saveSettings({
      subject: $('subject').value.trim(),
      book: $('book').value.trim(),
      chapter: $('chapter').value.trim(),
      chapterMode: document.querySelector('input[name=chapterMode]:checked')?.value ?? 'title',
    });
    $('catSaved').textContent = '✔ 已自動儲存';
  }, 400);
}
['subject', 'book', 'chapter'].forEach((id) => $(id).addEventListener('input', scheduleSave));
document.querySelectorAll('input[name=chapterMode]').forEach((r) => r.addEventListener('change', scheduleSave));

async function renderLog() {
  const { errorLog = [] } = await chrome.storage.local.get('errorLog');
  $('logEmpty').classList.toggle('hidden', errorLog.length > 0);
  $('logList').classList.toggle('hidden', errorLog.length === 0);
  $('logList').innerHTML = '';
  for (const r of errorLog) {
    const li = document.createElement('li');
    li.innerHTML = `<span class="muted"></span> <b></b>：<span></span>`;
    li.children[0].textContent = `${r.at}（v${r.version}）`;
    li.children[1].textContent = r.where;
    li.children[2].textContent = r.message;
    $('logList').appendChild(li);
  }
  return errorLog;
}
$('logCopy').addEventListener('click', async () => {
  const log = await renderLog();
  const text = [`PIRLS 閱讀題組小幫手 v${chrome.runtime.getManifest().version}｜${navigator.userAgent}`,
    ...log.map((r) => `${r.at}｜v${r.version}｜${r.where}｜${r.message}`)].join(String.fromCharCode(10));
  await navigator.clipboard.writeText(text);
  $('logMsg').textContent = log.length ? `✔ 已複製 ${log.length} 筆紀錄` : '✔ 已複製（目前沒有錯誤）';
});
$('logClear').addEventListener('click', async () => {
  await chrome.storage.local.remove('errorLog');
  await renderLog();
  $('logMsg').textContent = '✔ 已清除';
});
chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.errorLog) renderLog(); });

init();
renderLog();
