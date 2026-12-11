// 只在老師按下擷取後運行；關閉分頁、停止或達上限即釋放串流。
let current = null;
const LIMIT_MS = 20 * 60 * 1000;

async function saveState(state, audio) {
  const result = await chrome.runtime.sendMessage({ type: 'AUDIO_RECORDING_UPDATE', state, audio });
  if (!result?.ok) throw new Error(result?.error || '無法儲存錄音狀態。');
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.target !== 'audio-recorder') return false;
  const task = message.type === 'AUDIO_START' ? start(message.streamId, message.state)
    : message.type === 'AUDIO_STOP' ? stop() : Promise.resolve({ ok: false, error: '未知的音訊操作。' });
  task.then(sendResponse, error => sendResponse({ ok: false, error: error.message }));
  return true;
});

async function start(streamId, state) {
  if (current) throw new Error('已有音訊正在擷取。');
  let stream, output;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } }, video: false });
    if (!stream.getAudioTracks().length) throw new Error('這個分頁沒有可擷取的音訊。');
    output = new AudioContext();
    const source = output.createMediaStreamSource(stream);
    const analyser = output.createAnalyser();
    analyser.fftSize = 2048;
    source.connect(output.destination);
    source.connect(analyser);
    await output.resume();
    const recorder = new MediaRecorder(stream, { mimeType: 'audio/webm', audioBitsPerSecond: 64000 });
    const job = { stream, output, recorder, state, chunks: [], audible: false, started: Date.now(), stopping: false };
    current = job;
    recorder.ondataavailable = event => { if (event.data.size) job.chunks.push(event.data); };
    recorder.onerror = event => finish(job, event.error || new Error('音訊錄製失敗。'));
    recorder.onstop = () => finish(job);
    stream.getAudioTracks()[0].onended = () => { stop().catch(() => {}); };
    const samples = new Float32Array(analyser.fftSize);
    job.monitor = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      if (samples.some(value => Math.abs(value) > 0.001)) job.audible = true;
    }, 250);
    job.timer = setTimeout(() => { stop().catch(() => {}); }, LIMIT_MS);
    recorder.start(1000);
    // 音軌可能在啟動期間就結束；停止必須等 recording 狀態保存完成。
    job.ready = saveState({ ...state, status: 'recording', startedAt: job.started });
    await job.ready;
    return { ok: true };
  } catch (error) {
    if (current) { clearInterval(current.monitor); clearTimeout(current.timer); current = null; }
    stream?.getTracks().forEach(track => track.stop());
    await output?.close().catch(() => {});
    throw error;
  }
}

async function stop() {
  const job = current;
  if (!job || job.stopping) return { ok: false, error: '目前沒有進行中的音訊擷取。' };
  job.stopping = true;
  try {
    if (job.ready) await job.ready;
    await saveState({ ...job.state, startedAt: job.started, status: 'stopping' });
  } finally {
    if (job.recorder.state !== 'inactive') job.recorder.stop();
    else await finish(job, new Error('音訊擷取已中斷。'));
  }
  return { ok: true };
}

async function finish(job, failure) {
  if (job.finished) return;
  job.finished = true;
  clearTimeout(job.timer);
  clearInterval(job.monitor);
  job.stream.getTracks().forEach(track => { track.onended = null; track.stop(); });
  await job.output.close().catch(() => {});
  if (current === job) current = null;
  try {
    const blob = new Blob(job.chunks, { type: 'audio/webm' });
    if (failure) throw failure;
    if (!blob.size || !job.audible || Date.now() - job.started < 2000) throw new Error('沒有偵測到可用聲音，請確認影片已播放、未靜音，再至少擷取數秒。');
    const dataUrl = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error('無法儲存音訊。')); reader.readAsDataURL(blob); });
    const recordingAudio = { base64: dataUrl.split(',')[1], mimeType: 'audio/webm', id: job.state.id, title: job.state.title, start: job.state.start, startedAt: job.started, duration: Math.round((Date.now() - job.started) / 1000), ts: Date.now() };
    await saveState({ ...job.state, status: 'complete', startedAt: job.started }, recordingAudio);
    await chrome.runtime.sendMessage({ type: 'AUDIO_RECORDING_COMPLETE' });
  } catch (error) {
    await saveState({ ...job.state, status: 'error', startedAt: job.started, error: error.message }).catch(() => {});
    await chrome.runtime.sendMessage({ type: 'AUDIO_RECORDING_COMPLETE' }).catch(() => {});
  }
}
