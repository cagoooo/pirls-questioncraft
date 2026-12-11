// 在兩個隔離 JS 環境執行實際錄音頁與背景程式，模擬 Chrome 訊息及媒體 API。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const bgSource = fs.readFileSync(path.join(root, 'extension/background.js'), 'utf8').replace(/^import .*;\r?\n/gm, '');
const audioSource = fs.readFileSync(path.join(root, 'extension/offscreen/audio.js'), 'utf8');
const EXT = 'chrome-extension://test/';
const event = () => ({ addListener() {} });

function harness({ audible = true, delayStart = false, delayRecordingSave = false, failStart = false, staleState = false } = {}) {
  let now = 10000;
  let interval;
  let bgListener, audioListener;
  let tracksStopped = 0;
  let workbenchOpened = 0;
  let documentOpen = false;
  const storage = staleState ? { recordingState: { status: 'recording', sessionId: 'old-session' } } : {};
  let releaseMedia;
  const mediaReady = delayStart ? new Promise((resolve) => { releaseMedia = resolve; }) : Promise.resolve();
  let releaseSave, waitingSave = false;
  const saveReady = delayRecordingSave ? new Promise((resolve) => { releaseSave = resolve; }) : Promise.resolve();
  const clone = (v) => structuredClone(v);
  const local = {
    async get(keys) {
      const out = {};
      for (const key of Array.isArray(keys) ? keys : [keys]) if (key in storage) out[key] = clone(storage[key]);
      return out;
    },
    async set(values) { if (delayRecordingSave && values.recordingState?.status === 'recording') { waitingSave = true; await saveReady; } Object.assign(storage, clone(values)); },
    async remove(keys) { for (const key of Array.isArray(keys) ? keys : [keys]) delete storage[key]; },
  };
  const dispatch = (listener, msg, sender) => new Promise((resolve, reject) => {
    if (!listener) return reject(new Error('未註冊訊息處理器'));
    try {
      const keep = listener(msg, sender, resolve);
      if (keep !== true) resolve(undefined);
    } catch (e) { reject(e); }
  });
  const send = (msg, sender) => msg.target === 'audio-recorder'
    ? dispatch(audioListener, msg, sender)
    : dispatch(bgListener, msg, sender);
  const runtime = (where) => ({
    getURL: (p) => EXT + p,
    getContexts: async (filter) => filter?.contextTypes?.includes('OFFSCREEN_DOCUMENT') && documentOpen ? [{ documentUrl: EXT + 'offscreen/audio.html' }] : [],
    onInstalled: event(),
    onMessage: { addListener(fn) { if (where === 'background') bgListener = fn; else audioListener = fn; } },
    sendMessage: (msg) => send(msg, { url: EXT + (where === 'audio' ? 'offscreen/audio.html' : 'background.js') }),
  });
  const track = { onended: null, stop() { tracksStopped++; } };
  const stream = { getAudioTracks: () => [track], getTracks: () => [track] };
  class AudioContext {
    createMediaStreamSource() { return { connect() {} }; }
    createAnalyser() { return { fftSize: 2048, getFloatTimeDomainData(a) { a.fill(audible ? 0.05 : 0); } }; }
    async resume() {}
    async close() {}
  }
  class MediaRecorder {
    constructor() { this.state = 'inactive'; }
    start() { this.state = 'recording'; }
    stop() {
      this.state = 'inactive';
      queueMicrotask(() => {
        this.ondataavailable?.({ data: new Blob(['sample'], { type: 'audio/webm' }) });
        this.onstop?.();
      });
    }
  }
  class FileReader {
    readAsDataURL() { this.result = 'data:audio/webm;base64,c2FtcGxl'; queueMicrotask(() => this.onload()); }
  }
  const FakeDate = class extends Date { static now() { return now; } };
  const audioChrome = { runtime: runtime('audio') }; // 故意不提供 chrome.storage
  const bgChrome = {
    runtime: runtime('background'), storage: { local },
    contextMenus: { onClicked: event() }, commands: { onCommand: event() },
    tabs: { onUpdated: event(), async create() { workbenchOpened++; return { id: 20 }; } },
    scripting: { async executeScript({ func }) { return func.toString().includes('readyState') ? [{ result: { start: 0, duration: 60 } }] : []; } },
    tabCapture: { async getMediaStreamId() { return 'stream'; } },
    offscreen: { async hasDocument() { return documentOpen; }, async createDocument() { documentOpen = true; }, async closeDocument() { documentOpen = false; } },
  };
  vm.runInNewContext(bgSource, {
    chrome: bgChrome, crypto: { randomUUID: () => 'session-1' },
    parseYouTubeId: () => 'RIF3wMGnQq4', startFromUrl: () => null,
    logError: async () => {}, KEYS: {}, URL, Date: FakeDate, setTimeout, clearTimeout,
  }, { filename: 'background.js' });
  vm.runInNewContext(audioSource, {
    chrome: audioChrome, navigator: { mediaDevices: { async getUserMedia() { await mediaReady; if (failStart) throw new Error('無法擷取'); return stream; } } },
    AudioContext, MediaRecorder, FileReader, Blob, Float32Array, Date: FakeDate,
    setInterval(fn) { interval = fn; return 1; }, clearInterval() {}, setTimeout() { return 2; }, clearTimeout() {},
  }, { filename: 'offscreen/audio.js' });
  return {
    async start() { return send({ type: 'START_AUDIO_RECORDING', tab: { id: 1, url: 'https://youtube.com/watch?v=RIF3wMGnQq4', title: '測試影片 - YouTube' } }, { url: EXT + 'popup/popup.html' }); },
    async stop() { return send({ type: 'STOP_AUDIO_RECORDING' }, { url: EXT + 'popup/popup.html' }); },
    async forgedUpdate() { return send({ type: 'AUDIO_RECORDING_UPDATE', state: { ...storage.recordingState, status: 'complete' } }, { url: EXT + 'popup/popup.html' }); },
    releaseMedia() { releaseMedia?.(); },
    releaseSave() { releaseSave?.(); },
    endTrack() { track.onended?.(); },
    async waitStarting() { for (let i = 0; i < 100 && (!documentOpen || storage.recordingState?.status !== 'starting'); i++) await new Promise((r) => setImmediate(r)); },
    async waitRecordingSave() { for (let i = 0; i < 100 && !waitingSave; i++) await new Promise((r) => setImmediate(r)); assert.equal(waitingSave, true); },
    tick() { interval(); now += 3000; },
    async waitDone() { for (let i = 0; i < 100 && (!['complete', 'error'].includes(storage.recordingState?.status) || !workbenchOpened); i++) await new Promise((r) => setImmediate(r)); },
    storage, get tracksStopped() { return tracksStopped; }, get workbenchOpened() { return workbenchOpened; },
  };
}

(async () => {
  const ok = harness();
  assert.equal((await ok.start()).ok, true);
  assert.equal(ok.storage.recordingState.status, 'recording');
  assert.equal((await ok.start()).ok, false, '不可同時啟動兩個錄音');
  assert.equal((await ok.forgedUpdate()).ok, false, '非錄音頁不得偽造完成訊息');
  ok.tick();
  assert.equal((await ok.stop()).ok, true);
  await ok.waitDone();
  assert.equal(ok.storage.recordingState.status, 'complete');
  assert.equal(ok.storage.recordingAudio.base64, 'c2FtcGxl');
  assert.equal(ok.storage.recordingAudio.startedAt, ok.storage.recordingState.startedAt);
  assert.equal(ok.tracksStopped, 1);
  assert.equal(ok.workbenchOpened, 1);

  const silent = harness({ audible: false });
  assert.equal((await silent.start()).ok, true);
  silent.tick();
  assert.equal((await silent.stop()).ok, true);
  await silent.waitDone();
  assert.equal(silent.storage.recordingState.status, 'error');
  assert.match(silent.storage.recordingState.error, /沒有偵測到可用聲音/);
  assert.equal(silent.storage.recordingAudio, undefined);
  assert.equal(silent.tracksStopped, 1);
  assert.equal(silent.workbenchOpened, 1);

  const early = harness({ delayStart: true });
  const starting = early.start();
  await early.waitStarting();
  assert.equal(early.storage.recordingState.status, 'starting');
  assert.match((await early.stop()).error, /啟動/);
  early.releaseMedia();
  assert.equal((await starting).ok, true);
  early.tick();
  assert.equal((await early.stop()).ok, true);
  await early.waitDone();
  assert.equal(early.storage.recordingState.status, 'complete');

  const ended = harness({ delayRecordingSave: true });
  const endedStart = ended.start();
  await ended.waitRecordingSave();
  ended.tick();
  ended.endTrack();
  ended.releaseSave();
  assert.equal((await endedStart).ok, true);
  await ended.waitDone();
  assert.equal(ended.storage.recordingState.status, 'complete', '音軌在啟動儲存時結束仍須正常完成');

  const failed = harness({ failStart: true });
  assert.equal((await failed.start()).ok, false);
  assert.equal(failed.storage.recordingState.status, 'error');
  assert.equal((await failed.start()).ok, false, '失敗後可重新嘗試，不應被舊狀態鎖住');
  assert.match(failed.storage.recordingState.error, /無法擷取/);

  const stale = harness({ staleState: true });
  assert.equal((await stale.start()).ok, true, '擴充功能重啟後應恢復');
  stale.tick();
  assert.equal((await stale.stop()).ok, true);
  await stale.waitDone();
  assert.equal(stale.storage.recordingState.status, 'complete');
  console.log('PASS: 錄音開始、停止、啟動競爭、重啟恢復、空聲音與偽造來源');
})().catch((e) => { console.error(e); process.exitCode = 1; });
