import { getSettings, getShots } from '../lib/store.js';
import { checkUpdate, getPendingStoreUpdate, applyStoreUpdate, INSTALL_URL } from '../lib/update.js';
import { parseYouTubeId } from '../lib/youtube.js';

const $ = (id) => document.getElementById(id);

(async () => {
  const [s, shots] = await Promise.all([getSettings(), getShots()]);
  $('warn').classList.toggle('hidden', !!(s.apiKey && s.model));
  if (shots.length) $('n').textContent = `（${shots.length} 張截圖）`;
  // 在 YouTube 影片頁：最上面多一顆「用這部影片出題」（activeTab 讓小視窗看得到目前分頁的網址）
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (parseYouTubeId(tab?.url)) {
    $('video').classList.remove('hidden');
    $('audioStart').classList.remove('hidden');
    $('audioHint').classList.remove('hidden');
    $('capture').classList.remove('primary', 'big');
  }
  await renderRecording();
  const pendingStore = await getPendingStoreUpdate();
  if (pendingStore) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn small primary';
    btn.textContent = '⚡ 立即更新';
    btn.style.marginLeft = '8px';
    btn.addEventListener('click', () => { btn.disabled = true; btn.textContent = '更新中…'; applyStoreUpdate(); });
    $('upd').replaceChildren(`🆕 已下載新版 v${pendingStore}`, btn);
    $('upd').classList.remove('hidden');
  } else {
    const info = await checkUpdate(); // 手動安裝版檢查網站版號
    if (info) {
      const a = document.createElement('a');
      a.href = `${INSTALL_URL}#update`;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = '看更新方法';
      $('upd').replaceChildren(`🆕 有新版本 v${info.version}，`, a);
      $('upd').classList.remove('hidden');
    }
  }
})();

// ⚠️ 一定要等背景程式回覆後才關掉小視窗：太早關，指令會在半路掉了（v0.1.0 的「按了沒反應」就是這個原因）
async function send(type, busyText, btn) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  document.querySelectorAll('button').forEach((b) => { b.disabled = true; });
  // 雲端硬碟 PDF 要先自動捲完全部頁面（約 10～20 秒），讓老師知道在做什麼（v0.10.11）
  const drivePdf = type === 'READ_PAGE' && /^https:\/\/drive\.google\.com\/file\/d\//.test(tab?.url || '');
  btn.textContent = drivePdf ? '⏳ 雲端硬碟 PDF：正在自動翻完全部頁面…（約 10～20 秒）' : busyText;
  try {
    // 背景程式太久沒回應就直接說明，不再默默沒反應；讀取全文（雲端硬碟 PDF 要捲完全部頁面）給 60 秒
    const limit = type === 'READ_PAGE' ? 60000 : 10000;
    const res = await Promise.race([
      chrome.runtime.sendMessage({ type, tab }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('背景程式沒有回應。請把 Chrome 全部關掉再重新打開後再試一次。')), limit)),
    ]);
    if (res && res.ok === false && res.error && !/too-short/.test(res.error)) {
      // 失敗時背景程式通常已經打開工作台並寫好說明；這裡也留一行訊息
      $('err').textContent = `⚠️ ${res.error}`;
      $('err').classList.remove('hidden');
      document.querySelectorAll('button').forEach((b) => { b.disabled = false; });
      return;
    }
  } catch (e) {
    $('err').textContent = `⚠️ ${e?.message ?? e}`;
    $('err').classList.remove('hidden');
    document.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    return;
  }
  window.close();
}

$('video').addEventListener('click', (e) => send('USE_VIDEO', '⏳ 帶入影片中…', e.currentTarget));
$('audioStart').addEventListener('click', (e) => send('START_AUDIO_RECORDING', '⏳ 準備擷取…', e.currentTarget));
$('audioStop').addEventListener('click', (e) => send('STOP_AUDIO_RECORDING', '⏳ 正在儲存…', e.currentTarget));
async function renderRecording() {
  const { recordingState } = await chrome.storage.local.get('recordingState');
  const active = ['starting', 'recording', 'stopping'].includes(recordingState?.status);
  $('audioStop').classList.toggle('hidden', !active);
  if (active) $('audioStart').classList.add('hidden');
  const info = $('audioInfo');
  info.classList.toggle('hidden', !active);
  if (active) {
    const mins = Math.max(0, Math.floor((Date.now() - recordingState.startedAt) / 60000));
    info.textContent = `🔴 音訊擷取中，已約 ${mins} 分鐘；最多 20 分鐘。請保持影片播放，完成時按停止。`;
  }
}
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.recordingState) renderRecording(); });
setInterval(renderRecording, 10000);
$('capture').addEventListener('click', (e) => send('START_CAPTURE', '⏳ 截圖中…', e.currentTarget));
$('readPage').addEventListener('click', (e) => send('READ_PAGE', '⏳ 讀取全文中…', e.currentTarget));
$('bench').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'OPEN_WORKBENCH' });
  window.close();
});
$('opts').addEventListener('click', async () => {
  await chrome.runtime.openOptionsPage();
  window.close();
});
