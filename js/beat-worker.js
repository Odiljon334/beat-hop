import { detectBeats } from './beat-core.js';

self.onmessage = (event) => {
  const { id, samples, sampleRate } = event.data || {};
  try {
    const result = detectBeats(samples, sampleRate, (progress) => {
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
