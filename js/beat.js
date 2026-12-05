import { detectBeats, mixdownToMono } from './beat-core.js';
import { getCachedAnalysis, makeTrackKey, saveCachedAnalysis } from './storage.js';

let jobSeq = 0;

function runInWorker(samples, sampleRate, onProgress) {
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

    worker.postMessage({ id, samples, sampleRate }, [samples.buffer]);
  });
}

export async function analyzeAudioBuffer(audioBuffer, meta, onProgress) {
  const key = makeTrackKey({
    name: meta.name,
    size: meta.size || 0,
    duration: audioBuffer.duration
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

  const channels = [];
  for (let c = 0; c < audioBuffer.numberOfChannels; c++) {
    channels.push(audioBuffer.getChannelData(c));
  }
  const mono = mixdownToMono(channels);

  let result;
  try {
    result = await runInWorker(mono, audioBuffer.sampleRate, onProgress);
  } catch {
    const fallbackMono = mixdownToMono(channels);
    result = detectBeats(fallbackMono, audioBuffer.sampleRate, onProgress);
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
