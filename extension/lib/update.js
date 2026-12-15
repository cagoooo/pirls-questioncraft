// 新版本提醒：只給「手動安裝」（載入未封裝項目）的老師用。
// 從 Chrome 線上應用程式商店安裝的，Chrome 會自動更新，不再查網站版號、也不顯示「下載新版」，避免叫老師去下載 ZIP。
// 手動安裝版讀網站上的 version.json（GitHub Pages 允許跨網站讀取，不需要額外權限），最多 12 小時查一次。
export const VERSION_URL = 'https://cagoooo.github.io/pirls-questioncraft/extension/version.json';
export const INSTALL_URL = 'https://cagoooo.github.io/pirls-questioncraft/extension/';
export const DOWNLOAD_URL = 'https://cagoooo.github.io/pirls-questioncraft/extension/pirls-helper-extension.zip';
export const STORE_ID = 'cfbehdinangicblpbnockoofeccmoidp';
export const STORE_URL = `https://chromewebstore.google.com/detail/${STORE_ID}`;
const EVERY_MS = 12 * 60 * 60 * 1000;

/** 商店安裝的擴充套件，Chrome 會在 manifest 補上 update_url；未封裝載入的沒有，ID 也不同。 */
export function isStoreInstall(manifest = chrome.runtime.getManifest(), id = chrome.runtime.id) {
  return id === STORE_ID || !!manifest.update_url;
}

export function isNewer(latest, current) {
  const a = String(latest).split('.').map(Number);
  const b = String(current).split('.').map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] || 0;
    const y = b[i] || 0;
    if (x !== y) return x > y;
  }
  return false;
}

/** 手動安裝版有新版時回傳 version.json 內容；商店安裝、沒有新版或查不到都回傳 null（不打擾老師）。 */
export async function checkUpdate({ force = false } = {}) {
  if (isStoreInstall()) return null;
  const current = chrome.runtime.getManifest().version;
  const { updateCheck } = await chrome.storage.local.get('updateCheck');
  let info = updateCheck?.info ?? null;
  if (force || !updateCheck || Date.now() - updateCheck.at > EVERY_MS) {
    try {
      const res = await fetch(`${VERSION_URL}?t=${Date.now()}`, { cache: 'no-store' });
      if (res.ok) {
        info = await res.json();
        await chrome.storage.local.set({ updateCheck: { at: Date.now(), info } });
      }
    } catch { /* 沒網路就算了 */ }
  }
  // 只取「版本號」與「純文字更新說明」兩樣資料；連結一律用程式裡寫死的網址，網站上的內容不會被當成畫面或程式碼使用
  const version = String(info?.version ?? '');
  if (!/^\d+(\.\d+){0,3}$/.test(version) || !isNewer(version, current)) return null;
  const notes = Array.isArray(info.notes) ? info.notes.filter((n) => typeof n === 'string').slice(0, 5) : [];
  return { version, current, notes };
}

/** 商店安裝版：檢查背景是否已下載好待套用的新版本（由 onUpdateAvailable／requestUpdateCheck 寫入）。 */
export async function getPendingStoreUpdate() {
  try {
    const current = chrome.runtime.getManifest().version;
    const { pendingUpdateVer } = await chrome.storage.local.get('pendingUpdateVer');
    if (pendingUpdateVer && /^\d+(\.\d+){0,3}$/.test(String(pendingUpdateVer)) && isNewer(pendingUpdateVer, current)) {
      return String(pendingUpdateVer);
    }
  } catch { /* ignore */ }
  return null;
}

/** 商店安裝版：主動請 Chrome 檢查商店是否有新版（使用官方原生 API，不增權限、不連外部伺服器）。 */
export async function requestStoreUpdateCheck() {
  return chrome.runtime.sendMessage({ type: 'CHECK_STORE_UPDATE' });
}

/** 商店安裝版：一鍵重載擴充套件以立即套用已下載的新版本（免開開發人員模式、免重開 Chrome）。 */
export async function applyStoreUpdate() {
  return chrome.runtime.sendMessage({ type: 'APPLY_STORE_UPDATE' });
}
