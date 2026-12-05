import assert from 'node:assert/strict';
import {
  detectBeats,
  detectBeatsAsync,
  mixdownToMono,
  mixdownToMonoAsync,
  MIN_ONSET_GAP
} from '../js/beat-core.js';

function addClick(samples, sampleRate, timeSec, amplitude) {
  const clickLen = Math.floor(0.018 * sampleRate);
  const startIdx = Math.floor(timeSec * sampleRate);
  for (let i = 0; i < clickLen && startIdx + i < samples.length; i++) {
    const env = Math.exp(-i / (sampleRate * 0.003));
    const tone = Math.sin(2 * Math.PI * 1200 * (i / sampleRate)) * 0.6 +
      Math.sin(2 * Math.PI * 120 * (i / sampleRate)) * 0.4;
    samples[startIdx + i] += amplitude * env * tone;
  }
}

function synthesizeClickTrack(bpm, durationSec, sampleRate) {
  const totalSamples = Math.floor(durationSec * sampleRate);
  const samples = new Float32Array(totalSamples);
  const interval = 60 / bpm;
  const clickTimes = [];

  for (let t = 0.5; t < durationSec - 0.3; t += interval) {
    clickTimes.push(t);
    addClick(samples, sampleRate, t, 1.0);
  }

  return { samples, clickTimes };
}

function synthesizeLoudThenQuietTrack(bpm, quietCount, sampleRate) {
  const interval = 60 / bpm;
  const durationSec = 0.5 + (quietCount + 1) * interval + 0.5;
  const totalSamples = Math.floor(durationSec * sampleRate);
  const samples = new Float32Array(totalSamples);
  const clickTimes = [];

  addClick(samples, sampleRate, 0.5, 1.0);
  clickTimes.push(0.5);

  for (let i = 1; i <= quietCount; i++) {
    const t = 0.5 + i * interval;
    addClick(samples, sampleRate, t, 0.02);
    clickTimes.push(t);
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

const mixed = synthesizeLoudThenQuietTrack(120, 30, sampleRate);
const mixedResult = detectBeats(mixed.samples, sampleRate);
const quietTimes = mixed.clickTimes.slice(1);
let quietMatched = 0;
for (const expectedTime of quietTimes) {
  if (mixedResult.onsets.some((detected) => Math.abs(detected - expectedTime) <= 0.03)) {
    quietMatched++;
  }
}
const quietMatchRate = quietMatched / quietTimes.length;
console.log(`Loud+30 quiet clicks 120 BPM: ${quietMatched}/${quietTimes.length} quiet (${(quietMatchRate * 100).toFixed(1)}%) matched; BPM=${mixedResult.bpm}`);
assert.ok(quietMatchRate >= 0.9, `Expected >=90% quiet click detection, got ${(quietMatchRate * 100).toFixed(1)}%`);
assert.ok(Math.abs(mixedResult.bpm - 120) <= 2, `Expected BPM within ±2 of 120, got ${mixedResult.bpm}`);

const left = new Float32Array([1, -1, 0.5]);
const right = new Float32Array([0.5, 1, -0.5]);
const mono = mixdownToMono([left, right]);
assert.equal(mono.length, 3);
assert.ok(Math.abs(mono[0] - 0.75) < 1e-6);
assert.ok(Math.abs(mono[1] - 0.0) < 1e-6);
assert.ok(Math.abs(mono[2] - 0.0) < 1e-6);

const asyncMono = await mixdownToMonoAsync([left, right], 1);
assert.deepEqual(Array.from(asyncMono), Array.from(mono));

const asyncMixedResult = await detectBeatsAsync(mixed.samples, sampleRate);
assert.deepEqual(asyncMixedResult.onsets, mixedResult.onsets);
assert.equal(asyncMixedResult.bpm, mixedResult.bpm);

console.log('ALL BEAT DETECTION TESTS PASSED');
