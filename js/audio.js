export const DEMO_TRACKS = [
  {
    id: 'demo-neon',
    name: 'Neon Impuls',
    subtitle: '120 BPM · Sintveyv',
    bpm: 120,
    duration: 36,
    hue: 325
  },
  {
    id: 'demo-cyber',
    name: 'Kiber Tungi Yurish',
    subtitle: '132 BPM · Elektro',
    bpm: 132,
    duration: 40,
    hue: 192
  }
];

function createDrumBuffers(ctx) {
  const sr = ctx.sampleRate;
  const kickLen = Math.floor(sr * 0.28);
  const kick = ctx.createBuffer(1, kickLen, sr);
  const kd = kick.getChannelData(0);
  let phase = 0;
  for (let i = 0; i < kickLen; i++) {
    const t = i / sr;
    const freq = 44 + 105 * Math.exp(-t * 32);
    phase += (2 * Math.PI * freq) / sr;
    const env = Math.exp(-t * 14);
    kd[i] = Math.sin(phase) * env * 0.95;
  }

  const snareLen = Math.floor(sr * 0.18);
  const snare = ctx.createBuffer(1, snareLen, sr);
  const sd = snare.getChannelData(0);
  let seed = 1337;
  let lp = 0;
  let sPhase = 0;
  for (let i = 0; i < snareLen; i++) {
    const t = i / sr;
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const white = (seed / 0xffffffff) * 2 - 1;
    lp = lp * 0.65 + white * 0.35;
    const noise = white - lp * 0.4;
    sPhase += (2 * Math.PI * (185 - 70 * Math.min(1, t * 12))) / sr;
    sd[i] = noise * Math.exp(-t * 22) * 0.55 + Math.sin(sPhase) * Math.exp(-t * 28) * 0.35;
  }

  const hatClosedLen = Math.floor(sr * 0.05);
  const hatClosed = ctx.createBuffer(1, hatClosedLen, sr);
  const hcd = hatClosed.getChannelData(0);
  let prev = 0;
  for (let i = 0; i < hatClosedLen; i++) {
    const t = i / sr;
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const white = (seed / 0xffffffff) * 2 - 1;
    const hp = white - prev;
    prev = white * 0.85;
    hcd[i] = hp * Math.exp(-t * 75) * 0.22;
  }

  const hatOpenLen = Math.floor(sr * 0.14);
  const hatOpen = ctx.createBuffer(1, hatOpenLen, sr);
  const hod = hatOpen.getChannelData(0);
  prev = 0;
  for (let i = 0; i < hatOpenLen; i++) {
    const t = i / sr;
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const white = (seed / 0xffffffff) * 2 - 1;
    const hp = white - prev;
    prev = white * 0.85;
    hod[i] = hp * Math.exp(-t * 20) * 0.22;
  }

  return { kick, snare, hatClosed, hatOpen };
}

function scheduleBuffer(ctx, dest, buffer, time) {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(dest);
  src.start(time);
}

const demoBufferCache = new Map();

export async function renderDemoTrack(demoId) {
  if (demoBufferCache.has(demoId)) {
    return demoBufferCache.get(demoId);
  }
  const spec = DEMO_TRACKS.find((t) => t.id === demoId) || DEMO_TRACKS[0];
  const sampleRate = 44100;
  const totalSamples = Math.floor(spec.duration * sampleRate);
  const offline = new OfflineAudioContext(2, totalSamples, sampleRate);

  const master = offline.createGain();
  master.gain.setValueAtTime(0.78, 0);
  const compressor = offline.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(-12, 0);
  compressor.ratio.setValueAtTime(4, 0);
  master.connect(compressor);
  compressor.connect(offline.destination);

  const drums = createDrumBuffers(offline);

  const bassOsc = offline.createOscillator();
  bassOsc.type = 'sawtooth';
  const bassFilter = offline.createBiquadFilter();
  bassFilter.type = 'lowpass';
  bassFilter.frequency.setValueAtTime(260, 0);
  const bassGain = offline.createGain();
  bassGain.gain.setValueAtTime(0.0001, 0);
  bassOsc.connect(bassFilter);
  bassFilter.connect(bassGain);
  bassGain.connect(master);
  bassOsc.start(0);
  bassOsc.stop(spec.duration);

  const leadOsc1 = offline.createOscillator();
  const leadOsc2 = offline.createOscillator();
  leadOsc1.type = 'sawtooth';
  leadOsc2.type = 'triangle';
  const leadFilter = offline.createBiquadFilter();
  leadFilter.type = 'lowpass';
  leadFilter.frequency.setValueAtTime(1400, 0);
  const leadGain = offline.createGain();
  leadGain.gain.setValueAtTime(0.0001, 0);
  const leadPan = offline.createStereoPanner();
  leadOsc1.connect(leadFilter);
  leadOsc2.connect(leadFilter);
  leadFilter.connect(leadGain);
  leadGain.connect(leadPan);
  leadPan.connect(master);
  leadOsc1.start(0);
  leadOsc2.start(0);
  leadOsc1.stop(spec.duration);
  leadOsc2.stop(spec.duration);

  const beatDur = 60 / spec.bpm;
  const sixteenth = beatDur / 4;
  const startOffset = 0.5;

  const bassProgression = spec.id === 'demo-neon'
    ? [65.41, 65.41, 51.91, 58.27, 49.0, 49.0, 58.27, 65.41]
    : [73.42, 73.42, 87.31, 65.41, 82.41, 82.41, 98.0, 73.42];

  const leadScale = spec.id === 'demo-neon'
    ? [261.63, 311.13, 392.0, 466.16, 523.25, 392.0, 311.13, 349.23]
    : [293.66, 349.23, 440.0, 523.25, 587.33, 440.0, 392.0, 349.23];

  const totalSteps = Math.floor((spec.duration - startOffset - 0.6) / sixteenth);

  for (let step = 0; step < totalSteps; step++) {
    const t = startOffset + step * sixteenth;
    const barStep = step % 16;
    const barIndex = Math.floor(step / 16);
    const rootFreq = bassProgression[barIndex % bassProgression.length];

    if (barStep % 4 === 0) {
      scheduleBuffer(offline, master, drums.kick, t);
    } else if (spec.id === 'demo-cyber' && barStep === 14 && barIndex % 2 === 1) {
      scheduleBuffer(offline, master, drums.kick, t);
    }

    if (barStep === 4 || barStep === 12) {
      scheduleBuffer(offline, master, drums.snare, t);
    }

    if (barStep % 2 === 0) {
      scheduleBuffer(offline, master, barStep === 10 ? drums.hatOpen : drums.hatClosed, t);
      const octaveMul = barStep % 4 === 2 ? 2 : 1;
      const bDur = sixteenth * 1.65;
      bassOsc.frequency.setValueAtTime(rootFreq * octaveMul, t);
      bassFilter.frequency.setValueAtTime(980, t);
      bassFilter.frequency.exponentialRampToValueAtTime(240, t + bDur);
      bassGain.gain.setValueAtTime(0.28, t);
      bassGain.gain.exponentialRampToValueAtTime(0.001, t + bDur);
    }

    if (barIndex >= 1 && (barStep % 3 === 0 || (spec.id === 'demo-cyber' && barStep % 4 === 2))) {
      const note = leadScale[(step + barIndex) % leadScale.length];
      const lDur = sixteenth * 2.0;
      leadOsc1.frequency.setValueAtTime(note, t);
      leadOsc2.frequency.setValueAtTime(note * 1.005, t);
      leadPan.pan.setValueAtTime(Math.sin(step * 0.6) * 0.45, t);
      leadFilter.frequency.setValueAtTime(3400, t);
      leadFilter.frequency.exponentialRampToValueAtTime(1100, t + lDur);
      leadGain.gain.setValueAtTime(0.001, t);
      leadGain.gain.linearRampToValueAtTime(0.16, t + 0.012);
      leadGain.gain.exponentialRampToValueAtTime(0.001, t + lDur);
    }
  }

  const rendered = await offline.startRendering();
  demoBufferCache.set(demoId, rendered);
  return rendered;
}

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.analyser = null;
    this.gainNode = null;
    this.source = null;
    this.buffer = null;
    this.freqData = null;
    this.isPlaying = false;
    this.startTime = 0;
    this.pauseOffset = 0;
    this.prevBass = 0;
    this.onTrackEnd = null;
    this.playToken = 0;
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.72;
      this.gainNode = this.ctx.createGain();
      this.gainNode.gain.value = 0.92;
      this.analyser.connect(this.gainNode);
      this.gainNode.connect(this.ctx.destination);
      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    return this.ctx;
  }

  async decodeArrayBuffer(arrayBuffer) {
    const ctx = this.ensureContext();
    return ctx.decodeAudioData(arrayBuffer.slice(0));
  }

  start(buffer, offset = 0, leadIn = 1.2) {
    const ctx = this.ensureContext();
    this.stopSourceOnly();
    this.buffer = buffer;

    const token = ++this.playToken;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.analyser);

    const now = ctx.currentTime;
    if (offset < 0) {
      const delay = -offset;
      this.startTime = now + delay;
      src.start(this.startTime, 0);
    } else if (offset === 0 && leadIn > 0) {
      this.startTime = now + leadIn;
      src.start(this.startTime, 0);
    } else {
      this.startTime = now - offset;
      src.start(now, Math.max(0, offset));
    }

    src.onended = () => {
      if (this.playToken === token && this.isPlaying) {
        this.isPlaying = false;
        this.source = null;
        if (this.onTrackEnd) this.onTrackEnd();
      }
    };

    this.source = src;
    this.isPlaying = true;
    this.pauseOffset = offset;
  }

  pause() {
    if (!this.isPlaying || !this.ctx) return;
    this.pauseOffset = this.getSongTime();
    this.stopSourceOnly();
    this.isPlaying = false;
  }

  resume() {
    if (this.isPlaying || !this.buffer) return;
    this.start(this.buffer, this.pauseOffset, 0);
  }

  stop() {
    this.stopSourceOnly();
    this.isPlaying = false;
    this.pauseOffset = 0;
  }

  stopSourceOnly() {
    this.playToken++;
    if (this.source) {
      try {
        this.source.onended = null;
        this.source.stop();
        this.source.disconnect();
      } catch {
      }
      this.source = null;
    }
  }

  getSongTime() {
    if (!this.ctx) return 0;
    if (!this.isPlaying) return this.pauseOffset;
    return this.ctx.currentTime - this.startTime;
  }

  getEnergy() {
    if (!this.analyser || !this.freqData || !this.isPlaying) {
      this.prevBass *= 0.9;
      return { bass: 0, mid: 0, high: 0, punch: 0 };
    }
    this.analyser.getByteFrequencyData(this.freqData);
    const binHz = this.ctx.sampleRate / this.analyser.fftSize;
    const bassEnd = Math.max(2, Math.round(220 / binHz));
    const midEnd = Math.max(bassEnd + 2, Math.round(2200 / binHz));

    let bassSum = 0;
    for (let i = 0; i < bassEnd; i++) bassSum += this.freqData[i];
    const bass = bassSum / (bassEnd * 255);

    let midSum = 0;
    for (let i = bassEnd; i < midEnd; i++) midSum += this.freqData[i];
    const mid = midSum / ((midEnd - bassEnd) * 255);

    let highSum = 0;
    for (let i = midEnd; i < this.freqData.length; i++) highSum += this.freqData[i];
    const high = highSum / ((this.freqData.length - midEnd) * 255);

    const punch = Math.max(0, bass - this.prevBass);
    this.prevBass = this.prevBass * 0.7 + bass * 0.3;
    return { bass, mid, high, punch };
  }
}
