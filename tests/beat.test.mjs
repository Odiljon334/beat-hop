import assert from 'node:assert/strict';
import { detectBeats, mixdownToMono, MIN_ONSET_GAP } from '../js/beat-core.js';

function synthesizeClickTrack(bpm, durationSec, sampleRate) {
  const totalSamples = Math.floor(durationSec * sampleRate);
  const samples = new Float32Array(totalSamples);
  const interval = 60 / bpm;
  const clickTimes = [];
  const clickLen = Math.floor(0.018 * sampleRate);

  for (let t = 0.5; t < durationSec - 0.3; t += interval) {
    clickTimes.push(t);
    const startIdx = Math.floor(t * sampleRate);
    for (let i = 0; i < clickLen && startIdx + i < totalSamples; i++) {
      const env = Math.exp(-i / (sampleRate * 0.003));
      const tone = Math.sin(2 * Math.PI * 1200 * (i / sampleRate)) * 0.6 +
        Math.sin(2 * Math.PI * 120 * (i / sampleRate)) * 0.4;
      samples[startIdx + i] += env * tone;
    }
  }

  return { samples, clickTimes };
}

const sampleRate = 44100;
const bpm = 120;
const durationSec = 16;
const { samples, clickTimes } = synthesizeClickTrack(bpm, durationSec, sampleRate);

const progressSteps = [];
const result = detectBeats(samples, sampleRate, (p) => progressSteps.push(p));

assert.ok(progressSteps.length > 0, 'progress callback should be called');
assert.equal(progressSteps[progressSteps.length - 1], 100, 'final progress should be 100');

let matched = 0;
for (const expectedTime of clickTimes) {
  const hasMatch = result.onsets.some((detected) => Math.abs(detected - expectedTime) <= 0.03);
  if (hasMatch) matched++;
}

const matchRate = matched / clickTimes.length;
console.log(`Click track 120 BPM: ${matched}/${clickTimes.length} (${(matchRate * 100).toFixed(1)}%) matched within ±30ms; detected ${result.onsets.length} onsets; BPM=${result.bpm}`);

assert.ok(matchRate >= 0.9, `Expected >=90% onset match rate, got ${(matchRate * 100).toFixed(1)}%`);
assert.ok(Math.abs(result.bpm - bpm) <= 2, `Expected BPM within ±2 of ${bpm}, got ${result.bpm}`);

for (let i = 1; i < result.onsets.length; i++) {
  assert.ok(
    result.onsets[i] - result.onsets[i - 1] >= MIN_ONSET_GAP - 1e-6,
    `Onset gap violated at index ${i}: ${result.onsets[i] - result.onsets[i - 1]}`
  );
}

const left = new Float32Array([1, -1, 0.5]);
const right = new Float32Array([0.5, 1, -0.5]);
const mono = mixdownToMono([left, right]);
assert.equal(mono.length, 3);
assert.ok(Math.abs(mono[0] - 0.75) < 1e-6);
assert.ok(Math.abs(mono[1] - 0.0) < 1e-6);
assert.ok(Math.abs(mono[2] - 0.0) < 1e-6);

console.log('ALL BEAT DETECTION TESTS PASSED');
