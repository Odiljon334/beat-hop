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

function yieldToUi() {
  return new Promise((resolve) => setTimeout(resolve, 0));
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

export async function mixdownToMonoAsync(channels, chunkSize = 262144) {
  if (!channels || channels.length === 0) {
    return new Float32Array(0);
  }
  const length = channels[0].length;
  const mono = new Float32Array(length);
  const count = channels.length;
  const inv = 1 / count;
  for (let start = 0; start < length; start += chunkSize) {
    const end = Math.min(length, start + chunkSize);
    if (count === 1) {
      mono.set(channels[0].subarray(start, end), start);
    } else {
      for (let c = 0; c < count; c++) {
        const ch = channels[c];
        for (let i = start; i < end; i++) {
          mono[i] += ch[i] * inv;
        }
      }
    }
    if (end < length) {
      await yieldToUi();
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

function fillSortedWindow(values, start, end, scratch) {
  const len = end - start + 1;
  for (let j = 0; j < len; j++) {
    scratch[j] = values[start + j];
  }
  const view = scratch.subarray(0, len);
  view.sort();
  return view;
}

function computeMovingMedianRange(values, radius, from, to, medians, scratch) {
  const n = values.length;
  for (let i = from; i < to; i++) {
    const start = Math.max(0, i - radius);
    const end = Math.min(n - 1, i + radius);
    const view = fillSortedWindow(values, start, end, scratch);
    const len = view.length;
    medians[i] = len % 2 === 1
      ? view[len >> 1]
      : 0.5 * (view[(len >> 1) - 1] + view[len >> 1]);
  }
}

function computeTrimmedLocalMeanRange(values, radius, from, to, out, scratch) {
  const n = values.length;
  for (let i = from; i < to; i++) {
    const start = Math.max(0, i - radius);
    const end = Math.min(n - 1, i + radius);
    const view = fillSortedWindow(values, start, end, scratch);
    const len = view.length;
    const trim = Math.min(len - 1, Math.max(1, Math.floor(len * 0.04)));
    const keep = len - trim;
    let sum = 0;
    for (let j = 0; j < keep; j++) {
      sum += view[j];
    }
    out[i] = sum / keep;
  }
}

function buildNormalizedFlux(flux, medians, localFloor) {
  const n = flux.length;
  const norm = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const excess = Math.max(0, flux[i] - medians[i]);
    const scale = Math.max(localFloor[i], 1e-4);
    norm[i] = Math.min(12, excess / scale);
  }
  return norm;
}

function prepareBpmData(flux, sampleRate) {
  const n = flux.length;
  if (n < 16) return null;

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
  if (energy <= 1e-12) return null;

  const fps = sampleRate / HOP_SIZE;
  const minLag = Math.max(2, Math.floor((fps * 60) / 200));
  const maxLag = Math.min(n - 2, Math.ceil((fps * 60) / 60));
  if (maxLag <= minLag) return null;

  return {
    n,
    fps,
    centered,
    minLag,
    maxLag,
    lagStart: Math.max(1, minLag - 1),
    lagEnd: Math.min(n - 2, maxLag + 1),
    rawAc: new Float32Array(maxLag + 2)
  };
}

function computeAutocorrRange(bpmData, fromLag, toLag) {
  const { n, centered, rawAc } = bpmData;
  for (let lag = fromLag; lag <= toLag; lag++) {
    let acc = 0;
    const count = n - lag;
    for (let i = 0; i < count; i++) {
      acc += centered[i] * centered[i + lag];
    }
    rawAc[lag] = acc / count;
  }
}

function finalizeBpmFromData(bpmData) {
  if (!bpmData) return 120;
  const { fps, minLag, maxLag, rawAc } = bpmData;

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

function buildFluxWeights(sampleRate, halfBins) {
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
  return weights;
}

function computeFluxFrame(samples, offset, re, im, prevMag, weights, halfBins, isFirst) {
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
  return isFirst ? frameFlux * 0.5 : frameFlux;
}

function buildLocalFloor(medians, mads, trimmedMeans) {
  const n = medians.length;
  const localFloor = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    localFloor[i] = mads[i] * 0.6 + trimmedMeans[i] * 0.35 + 1e-5;
  }
  return localFloor;
}

function pickOnsets(flux, medians, localFloor, sampleRate, duration) {
  const numFrames = flux.length;
  const multiplier = 1.6;
  const onsets = [];
  let lastOnsetTime = -MIN_ONSET_GAP;

  for (let f = 0; f < numFrames; f++) {
    const threshold = medians[f] * multiplier + localFloor[f];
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
  return onsets;
}

export function detectBeats(samples, sampleRate, onProgress) {
  if (!samples || samples.length < FFT_SIZE || !sampleRate) {
    if (onProgress) onProgress(100);
    return { onsets: [], bpm: 120, duration: samples ? samples.length / (sampleRate || 44100) : 0 };
  }

  const duration = samples.length / sampleRate;
  const numFrames = Math.floor((samples.length - FFT_SIZE) / HOP_SIZE) + 1;
  const halfBins = (FFT_SIZE >> 1) + 1;
  const weights = buildFluxWeights(sampleRate, halfBins);
  const re = new Float32Array(FFT_SIZE);
  const im = new Float32Array(FFT_SIZE);
  const prevMag = new Float32Array(halfBins);
  const flux = new Float32Array(numFrames);

  let lastProgress = -1;
  let maxFlux = 0;
  for (let f = 0; f < numFrames; f++) {
    const v = computeFluxFrame(samples, f * HOP_SIZE, re, im, prevMag, weights, halfBins, f === 0);
    flux[f] = v;
    if (v > maxFlux) maxFlux = v;

    if (onProgress) {
      const pct = Math.floor(((f + 1) / numFrames) * 80);
      if (pct !== lastProgress) {
        lastProgress = pct;
        onProgress(pct);
      }
    }
  }

  if (maxFlux <= 1e-9) {
    if (onProgress) onProgress(100);
    return { onsets: [], bpm: 120, duration };
  }

  const medianRadius = Math.max(4, Math.round((0.45 * sampleRate) / HOP_SIZE));
  const floorRadius = Math.max(medianRadius, Math.round((1.0 * sampleRate) / HOP_SIZE));
  const medians = new Float32Array(numFrames);
  const mads = new Float32Array(numFrames);
  const trimmedMeans = new Float32Array(numFrames);
  const medianScratch = new Float32Array(medianRadius * 2 + 1);
  const floorScratch = new Float32Array(floorRadius * 2 + 1);

  computeMovingMedianRange(flux, medianRadius, 0, numFrames, medians, medianScratch);
  const absDev = new Float32Array(numFrames);
  for (let i = 0; i < numFrames; i++) {
    absDev[i] = Math.abs(flux[i] - medians[i]);
  }
  computeMovingMedianRange(absDev, medianRadius, 0, numFrames, mads, medianScratch);
  computeTrimmedLocalMeanRange(flux, floorRadius, 0, numFrames, trimmedMeans, floorScratch);

  if (onProgress) onProgress(90);

  const localFloor = buildLocalFloor(medians, mads, trimmedMeans);
  const onsets = pickOnsets(flux, medians, localFloor, sampleRate, duration);
  const normFlux = buildNormalizedFlux(flux, medians, localFloor);
  const bpmData = prepareBpmData(normFlux, sampleRate);
  if (bpmData) {
    computeAutocorrRange(bpmData, bpmData.lagStart, bpmData.lagEnd);
  }
  const bpm = finalizeBpmFromData(bpmData);

  if (onProgress) onProgress(100);
  return { onsets, bpm, duration };
}

export async function detectBeatsAsync(samples, sampleRate, onProgress) {
  if (!samples || samples.length < FFT_SIZE || !sampleRate) {
    if (onProgress) onProgress(100);
    return { onsets: [], bpm: 120, duration: samples ? samples.length / (sampleRate || 44100) : 0 };
  }

  const duration = samples.length / sampleRate;
  const numFrames = Math.floor((samples.length - FFT_SIZE) / HOP_SIZE) + 1;
  const halfBins = (FFT_SIZE >> 1) + 1;
  const weights = buildFluxWeights(sampleRate, halfBins);
  const re = new Float32Array(FFT_SIZE);
  const im = new Float32Array(FFT_SIZE);
  const prevMag = new Float32Array(halfBins);
  const flux = new Float32Array(numFrames);

  const frameChunk = 256;
  let lastProgress = -1;
  let maxFlux = 0;

  for (let start = 0; start < numFrames; start += frameChunk) {
    const end = Math.min(numFrames, start + frameChunk);
    for (let f = start; f < end; f++) {
      const v = computeFluxFrame(samples, f * HOP_SIZE, re, im, prevMag, weights, halfBins, f === 0);
      flux[f] = v;
      if (v > maxFlux) maxFlux = v;
    }
    if (onProgress) {
      const pct = Math.floor((end / numFrames) * 80);
      if (pct !== lastProgress) {
        lastProgress = pct;
        onProgress(pct);
      }
    }
    if (end < numFrames) {
      await yieldToUi();
    }
  }

  if (maxFlux <= 1e-9) {
    if (onProgress) onProgress(100);
    return { onsets: [], bpm: 120, duration };
  }

  const medianRadius = Math.max(4, Math.round((0.45 * sampleRate) / HOP_SIZE));
  const floorRadius = Math.max(medianRadius, Math.round((1.0 * sampleRate) / HOP_SIZE));
  const medians = new Float32Array(numFrames);
  const mads = new Float32Array(numFrames);
  const trimmedMeans = new Float32Array(numFrames);
  const medianScratch = new Float32Array(medianRadius * 2 + 1);
  const floorScratch = new Float32Array(floorRadius * 2 + 1);

  for (let start = 0; start < numFrames; start += frameChunk) {
    const end = Math.min(numFrames, start + frameChunk);
    computeMovingMedianRange(flux, medianRadius, start, end, medians, medianScratch);
    if (end < numFrames) await yieldToUi();
  }

  const absDev = new Float32Array(numFrames);
  for (let i = 0; i < numFrames; i++) {
    absDev[i] = Math.abs(flux[i] - medians[i]);
  }

  for (let start = 0; start < numFrames; start += frameChunk) {
    const end = Math.min(numFrames, start + frameChunk);
    computeMovingMedianRange(absDev, medianRadius, start, end, mads, medianScratch);
    computeTrimmedLocalMeanRange(flux, floorRadius, start, end, trimmedMeans, floorScratch);
    if (end < numFrames) await yieldToUi();
  }

  if (onProgress) onProgress(90);

  const localFloor = buildLocalFloor(medians, mads, trimmedMeans);
  const onsets = pickOnsets(flux, medians, localFloor, sampleRate, duration);
  const normFlux = buildNormalizedFlux(flux, medians, localFloor);
  const bpmData = prepareBpmData(normFlux, sampleRate);
  if (bpmData) {
    const lagChunk = 24;
    for (let lag = bpmData.lagStart; lag <= bpmData.lagEnd; lag += lagChunk) {
      const toLag = Math.min(bpmData.lagEnd, lag + lagChunk - 1);
      computeAutocorrRange(bpmData, lag, toLag);
      if (toLag < bpmData.lagEnd) await yieldToUi();
    }
  }
  const bpm = finalizeBpmFromData(bpmData);

  if (onProgress) onProgress(100);
  return { onsets, bpm, duration };
}
