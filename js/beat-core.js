export const FFT_SIZE = 1024;
export const HOP_SIZE = 512;
export const MIN_ONSET_GAP = 0.18;

const HANN_WINDOW = new Float32Array(FFT_SIZE);
for (let i = 0; i < FFT_SIZE; i++) {
  HANN_WINDOW[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1)));
}

const BIT_REV = new Uint16Array(FFT_SIZE);
{
  let bits = 0;
  while ((1 << bits) < FFT_SIZE) bits++;
  for (let i = 0; i < FFT_SIZE; i++) {
    let rev = 0;
    let x = i;
    for (let b = 0; b < bits; b++) {
      rev = (rev << 1) | (x & 1);
      x >>= 1;
    }
    BIT_REV[i] = rev;
  }
}

export function mixdownToMono(channels) {
  if (!channels || channels.length === 0) {
    return new Float32Array(0);
  }
  const length = channels[0].length;
  const mono = new Float32Array(length);
  const count = channels.length;
  if (count === 1) {
    mono.set(channels[0]);
    return mono;
  }
  const inv = 1 / count;
  for (let c = 0; c < count; c++) {
    const ch = channels[c];
    for (let i = 0; i < length; i++) {
      mono[i] += ch[i] * inv;
    }
  }
  return mono;
}

export function fftInPlace(re, im) {
  const n = re.length;
  for (let i = 0; i < n; i++) {
    const j = BIT_REV[i];
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const angleStep = (-2 * Math.PI) / size;
    const wStepRe = Math.cos(angleStep);
    const wStepIm = Math.sin(angleStep);
    for (let start = 0; start < n; start += size) {
      let wRe = 1;
      let wIm = 0;
      for (let k = 0; k < half; k++) {
        const evenIdx = start + k;
        const oddIdx = evenIdx + half;
        const oddRe = re[oddIdx] * wRe - im[oddIdx] * wIm;
        const oddIm = re[oddIdx] * wIm + im[oddIdx] * wRe;
        re[oddIdx] = re[evenIdx] - oddRe;
        im[oddIdx] = im[evenIdx] - oddIm;
        re[evenIdx] += oddRe;
        im[evenIdx] += oddIm;
        const nextWRe = wRe * wStepRe - wIm * wStepIm;
        wIm = wRe * wStepIm + wIm * wStepRe;
        wRe = nextWRe;
      }
    }
  }
}

function computeMovingMedian(values, radius) {
  const n = values.length;
  const medians = new Float32Array(n);
  const scratch = new Float32Array(radius * 2 + 1);
  for (let i = 0; i < n; i++) {
    const start = Math.max(0, i - radius);
    const end = Math.min(n - 1, i + radius);
    const len = end - start + 1;
    for (let j = 0; j < len; j++) {
      scratch[j] = values[start + j];
    }
    const view = scratch.subarray(0, len);
    view.sort();
    medians[i] = len % 2 === 1
      ? view[len >> 1]
      : 0.5 * (view[(len >> 1) - 1] + view[len >> 1]);
  }
  return medians;
}

function estimateBpmFromFlux(flux, sampleRate) {
  const n = flux.length;
  if (n < 16) return 120;

  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += flux[i];
  }
  const mean = sum / n;
  const centered = new Float32Array(n);
  let energy = 0;
  for (let i = 0; i < n; i++) {
    const v = flux[i] - mean;
    centered[i] = v;
    energy += v * v;
  }
  if (energy <= 1e-12) return 120;

  const fps = sampleRate / HOP_SIZE;
  const minBpm = 60;
  const maxBpm = 200;
  const minLag = Math.max(2, Math.floor((fps * 60) / maxBpm));
  const maxLag = Math.min(n - 2, Math.ceil((fps * 60) / minBpm));
  if (maxLag <= minLag) return 120;

  const rawAc = new Float32Array(maxLag + 2);
  for (let lag = Math.max(1, minLag - 1); lag <= Math.min(n - 2, maxLag + 1); lag++) {
    let acc = 0;
    const count = n - lag;
    for (let i = 0; i < count; i++) {
      acc += centered[i] * centered[i + lag];
    }
    rawAc[lag] = acc / count;
  }

  let bestScore = -Infinity;
  let bestLag = minLag;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const bpm = (60 * fps) / lag;
    const logDist = Math.log2(bpm / 120) / 0.6;
    const prior = Math.exp(-0.5 * logDist * logDist);
    const doubleLag = lag * 2;
    const harmonic = doubleLag <= maxLag ? Math.max(0, rawAc[doubleLag]) * 0.35 : 0;
    const score = (rawAc[lag] + harmonic) * (0.65 + 0.35 * prior);
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }

  let refinedLag = bestLag;
  if (bestLag > minLag && bestLag < maxLag) {
    const y1 = rawAc[bestLag - 1];
    const y2 = rawAc[bestLag];
    const y3 = rawAc[bestLag + 1];
    const denom = y1 - 2 * y2 + y3;
    if (Math.abs(denom) > 1e-12) {
      const delta = (0.5 * (y1 - y3)) / denom;
      if (delta > -0.5 && delta < 0.5) {
        refinedLag = bestLag + delta;
      }
    }
  }

  const bpm = (60 * fps) / refinedLag;
  return Math.round(Math.min(220, Math.max(55, bpm)) * 10) / 10;
}

export function detectBeats(samples, sampleRate, onProgress) {
  if (!samples || samples.length < FFT_SIZE || !sampleRate) {
    if (onProgress) onProgress(100);
    return { onsets: [], bpm: 120, duration: samples ? samples.length / (sampleRate || 44100) : 0 };
  }

  const duration = samples.length / sampleRate;
  const numFrames = Math.floor((samples.length - FFT_SIZE) / HOP_SIZE) + 1;
  const halfBins = (FFT_SIZE >> 1) + 1;

  const weights = new Float32Array(halfBins);
  for (let k = 0; k < halfBins; k++) {
    const freq = (k * sampleRate) / FFT_SIZE;
    if (freq <= 180) {
      weights[k] = 3.0;
    } else if (freq <= 360) {
      weights[k] = 2.0;
    } else {
      weights[k] = 1.0;
    }
  }

  const re = new Float32Array(FFT_SIZE);
  const im = new Float32Array(FFT_SIZE);
  const prevMag = new Float32Array(halfBins);
  const flux = new Float32Array(numFrames);

  let lastProgress = -1;
  for (let f = 0; f < numFrames; f++) {
    const offset = f * HOP_SIZE;
    for (let i = 0; i < FFT_SIZE; i++) {
      re[i] = samples[offset + i] * HANN_WINDOW[i];
      im[i] = 0;
    }
    fftInPlace(re, im);

    let frameFlux = 0;
    for (let k = 0; k < halfBins; k++) {
      const mag = Math.hypot(re[k], im[k]);
      const diff = mag - prevMag[k];
      if (diff > 0) {
        frameFlux += diff * weights[k];
      }
      prevMag[k] = mag;
    }
    flux[f] = f === 0 ? frameFlux * 0.5 : frameFlux;

    if (onProgress) {
      const pct = Math.floor(((f + 1) / numFrames) * 80);
      if (pct !== lastProgress) {
        lastProgress = pct;
        onProgress(pct);
      }
    }
  }

  let maxFlux = 0;
  let sumFlux = 0;
  for (let f = 0; f < numFrames; f++) {
    if (flux[f] > maxFlux) maxFlux = flux[f];
    sumFlux += flux[f];
  }

  if (maxFlux <= 1e-9) {
    if (onProgress) onProgress(100);
    return { onsets: [], bpm: 120, duration };
  }

  const meanFlux = sumFlux / numFrames;
  const medianRadius = Math.max(4, Math.round((0.45 * sampleRate) / HOP_SIZE));
  const medians = computeMovingMedian(flux, medianRadius);

  if (onProgress) onProgress(90);

  const multiplier = 1.6;
  const baseOffset = meanFlux * 0.35 + maxFlux * 0.015;
  const onsets = [];
  let lastOnsetTime = -MIN_ONSET_GAP;

  for (let f = 0; f < numFrames; f++) {
    const threshold = medians[f] * multiplier + baseOffset;
    const val = flux[f];
    if (val <= threshold) continue;
    const prev = f > 0 ? flux[f - 1] : 0;
    const next = f + 1 < numFrames ? flux[f + 1] : 0;
    if (val >= prev && val > next) {
      const time = (f * HOP_SIZE + FFT_SIZE * 0.5) / sampleRate;
      if (time - lastOnsetTime >= MIN_ONSET_GAP && time < duration) {
        onsets.push(Math.round(time * 1000) / 1000);
        lastOnsetTime = time;
      }
    }
  }

  const bpm = estimateBpmFromFlux(flux, sampleRate);
  if (onProgress) onProgress(100);

  return { onsets, bpm, duration };
}
