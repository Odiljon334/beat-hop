import { detectBeatsAsync, mixdownToMonoAsync } from './beat-core.js';
import { getCachedAnalysis, makeTrackKey, saveCachedAnalysis } from './storage.js';

let jobSeq = 0;

function runInWorker(channels, transfer, sampleRate, onProgress) {
  return new Promise((resolve, reject) => {
    let worker;
    try {
      worker = new Worker(new URL('./beat-worker.js', import.meta.url), { type: 'module' });
    } catch (err) {
      reject(err);
      return;
    }

    const id = ++jobSeq;
    const cleanup = () => {
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
    };

    worker.onmessage = (event) => {
      const msg = event.data;
      if (!msg || msg.id !== id) return;
      if (msg.type === 'progress') {
        if (onProgress) onProgress(msg.progress);
      } else if (msg.type === 'done') {
        cleanup();
        resolve(msg.result);
      } else if (msg.type === 'error') {
        cleanup();
        reject(new Error(msg.error || 'Worker analysis error'));
      }
    };

    worker.onerror = (err) => {
      cleanup();
      reject(err);
    };

    worker.postMessage({ id, channels, sampleRate }, transfer);
  });
}

export async function analyzeAudioBuffer(audioBuffer, meta, onProgress) {
  const key = meta.key || makeTrackKey({
    name: meta.name,
    size: meta.size || 0,
    duration: audioBuffer.duration,
    fingerprint: meta.fingerprint
  });

  const cached = await getCachedAnalysis(key);
  if (cached && Array.isArray(cached.onsets) && cached.onsets.length > 0) {
    if (onProgress) onProgress(100);
    return {
      key,
      onsets: cached.onsets,
      bpm: cached.bpm,
      duration: cached.duration || audioBuffer.duration,
      fromCache: true
    };
  }

  const channelCopies = [];
  const transfer = [];
  for (let c = 0; c < audioBuffer.numberOfChannels; c++) {
    const copy = new Float32Array(audioBuffer.getChannelData(c));
    channelCopies.push(copy);
    transfer.push(copy.buffer);
  }

  let result;
  try {
    result = await runInWorker(channelCopies, transfer, audioBuffer.sampleRate, onProgress);
  } catch {
    const channels = [];
    for (let c = 0; c < audioBuffer.numberOfChannels; c++) {
      channels.push(audioBuffer.getChannelData(c));
    }
    const fallbackMono = await mixdownToMonoAsync(channels);
    result = await detectBeatsAsync(fallbackMono, audioBuffer.sampleRate, onProgress);
  }

  await saveCachedAnalysis(key, result);
  return {
    key,
    onsets: result.onsets,
    bpm: result.bpm,
    duration: result.duration,
    fromCache: false
  };
}
