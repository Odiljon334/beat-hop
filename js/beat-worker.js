import { detectBeats, mixdownToMono } from './beat-core.js';

self.onmessage = (event) => {
  const { id, channels, samples, sampleRate } = event.data || {};
  try {
    const mono = channels ? mixdownToMono(channels) : samples;
    const result = detectBeats(mono, sampleRate, (progress) => {
      self.postMessage({ id, type: 'progress', progress });
    });
    self.postMessage({ id, type: 'done', result });
  } catch (err) {
    self.postMessage({
      id,
      type: 'error',
      error: err instanceof Error ? err.message : String(err)
    });
  }
};
