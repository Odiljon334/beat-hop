import { AudioEngine, DEMO_TRACKS, renderDemoTrack } from './audio.js';
import { analyzeAudioBuffer } from './beat.js';
import { BeatHopGame } from './game.js';
import { GameRenderer } from './renderer.js';
import {
  addRecentTrack,
  computeContentFingerprint,
  getBestScore,
  getCachedAudioFile,
  getRecentTracks,
  makeTrackKey,
  saveBestScore,
  saveCachedAudioFile
} from './storage.js';

const screens = {
  home: document.getElementById('screen-home'),
  analyzing: document.getElementById('screen-analyzing'),
  game: document.getElementById('screen-game'),
  results: document.getElementById('screen-results')
};

const overlays = {
  pause: document.getElementById('overlay-pause'),
  revive: document.getElementById('overlay-revive')
};

const homeError = document.getElementById('home-error');
const fileInput = document.getElementById('audio-file-input');
const demoListEl = document.getElementById('demo-tracks-list');
const recentListEl = document.getElementById('recent-tracks-list');

const analyzingTrackEl = document.getElementById('analyzing-track');
const analyzingBarEl = document.getElementById('analyzing-bar');
const analyzingPctEl = document.getElementById('analyzing-pct');
const analyzingProgressTrack = document.querySelector('#screen-analyzing .progress-track');

const hudScoreEl = document.getElementById('hud-score');
const hudEmojiEl = document.getElementById('hud-emoji');
const hudComboEl = document.getElementById('hud-combo');
const hudMultEl = document.getElementById('hud-mult');
const songProgressBarEl = document.getElementById('song-progress-bar');
const dragHintEl = document.getElementById('drag-hint');

const resEmojiEl = document.getElementById('res-emoji');
const resHeadingEl = document.getElementById('res-heading');
const resTrackEl = document.getElementById('res-track');
const resNewBestEl = document.getElementById('res-new-best');
const resScoreEl = document.getElementById('res-score');
const resBestEl = document.getElementById('res-best');
const resPerfectEl = document.getElementById('res-perfect');
const resComboEl = document.getElementById('res-combo');
const reviveScoreTextEl = document.getElementById('revive-score-text');

const audio = new AudioEngine();
const renderer = new GameRenderer(document.getElementById('game-canvas'));
let currentTrack = null;
let hintTimer = null;

function showScreen(name) {
  Object.entries(screens).forEach(([k, el]) => {
    el.classList.toggle('active', k === name);
  });
}

function hideOverlays() {
  overlays.pause.classList.add('hidden');
  overlays.revive.classList.add('hidden');
}

function showError(msg) {
  homeError.textContent = msg;
  homeError.classList.remove('hidden');
}

function clearError() {
  homeError.classList.add('hidden');
  homeError.textContent = '';
}

function setAnalyzeProgress(pct) {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  analyzingBarEl.style.width = `${clamped}%`;
  analyzingPctEl.textContent = `${clamped}%`;
  analyzingProgressTrack.setAttribute('aria-valuenow', String(clamped));
}

function formatDuration(sec) {
  const s = Math.max(0, Math.round(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

const game = new BeatHopGame(audio, renderer, {
  onHud(hud) {
    hudScoreEl.textContent = String(hud.score);
    hudEmojiEl.textContent = hud.emoji;
    hudComboEl.textContent = String(hud.combo);
    hudMultEl.textContent = `${hud.multiplier}x`;
  },
  onProgress(pct) {
    songProgressBarEl.style.width = `${pct.toFixed(1)}%`;
  },
  onPause() {
    overlays.pause.classList.remove('hidden');
  },
  onReviveOffer(summary) {
    reviveScoreTextEl.textContent = `Joriy hisob: ${summary.score}`;
    overlays.revive.classList.remove('hidden');
  },
  onFinish(summary) {
    hideOverlays();
    const prevBest = getBestScore(summary.trackKey);
    const best = saveBestScore(summary.trackKey, summary.score);
    const isNewBest = summary.score > prevBest && summary.score > 0;

    resEmojiEl.textContent = summary.emojiRating;
    resHeadingEl.textContent = summary.completed ? 'Trek yakunlandi!' : "O'yin tugadi";
    resTrackEl.textContent = summary.trackName;
    resNewBestEl.classList.toggle('hidden', !isNewBest);
    resScoreEl.textContent = String(summary.score);
    resBestEl.textContent = String(best);
    resPerfectEl.textContent = `${summary.perfectPct}%`;
    resComboEl.textContent = String(summary.maxCombo);

    renderTrackLists();
    showScreen('results');
  }
});

function startGameplay(trackData) {
  currentTrack = trackData;
  hideOverlays();
  songProgressBarEl.style.width = '0%';
  dragHintEl.classList.remove('fade-out');
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => {
    dragHintEl.classList.add('fade-out');
  }, 3000);
  showScreen('game');
  game.startRun(trackData);
}

async function loadAndAnalyzeBuffer(buffer, meta) {
  setAnalyzeProgress(5);
  analyzingTrackEl.textContent = meta.name;
  showScreen('analyzing');

  const analysis = await analyzeAudioBuffer(buffer, meta, (pct) => {
    setAnalyzeProgress(pct);
  });

  if (!analysis.onsets || analysis.onsets.length === 0) {
    showScreen('home');
    showError("Musiqada ritm topilmadi. Boshqa trek tanlang.");
    return;
  }

  const trackData = {
    key: analysis.key,
    name: meta.name,
    size: meta.size || 0,
    duration: analysis.duration,
    bpm: analysis.bpm,
    hue: Number.isFinite(meta.hue) ? meta.hue : (Math.round(analysis.bpm * 3.7) % 360),
    isDemo: Boolean(meta.isDemo),
    demoId: meta.demoId || null,
    onsets: analysis.onsets,
    buffer
  };

  if (meta.isDemo || meta.cacheSaved) {
    addRecentTrack(trackData);
    renderTrackLists();
  }
  startGameplay(trackData);
}

async function handleDemoPlay(demo) {
  clearError();
  audio.ensureContext();
  analyzingTrackEl.textContent = demo.name;
  setAnalyzeProgress(2);
  showScreen('analyzing');

  try {
    const buffer = await renderDemoTrack(demo.id);
    await loadAndAnalyzeBuffer(buffer, {
      name: demo.name,
      size: Math.round(demo.duration * 1000),
      fingerprint: demo.id,
      isDemo: true,
      demoId: demo.id,
      hue: demo.hue
    });
  } catch {
    showScreen('home');
    showError("Demo trekni yaratishda xatolik yuz berdi.");
  }
}

async function handleFileSelect(file) {
  if (!file) return;
  clearError();
  audio.ensureContext();
  analyzingTrackEl.textContent = file.name;
  setAnalyzeProgress(2);
  showScreen('analyzing');

  try {
    const rawBuffer = await file.arrayBuffer();
    const fingerprint = computeContentFingerprint(rawBuffer);
    const audioBuffer = await audio.decodeArrayBuffer(rawBuffer);
    const key = makeTrackKey({
      name: file.name,
      size: file.size,
      duration: audioBuffer.duration,
      fingerprint
    });
    const cacheSaved = await saveCachedAudioFile(key, rawBuffer, {
      name: file.name,
      size: file.size,
      duration: audioBuffer.duration,
      fingerprint
    });
    await loadAndAnalyzeBuffer(audioBuffer, {
      key,
      name: file.name,
      size: file.size,
      fingerprint,
      cacheSaved,
      isDemo: false
    });
  } catch {
    showScreen('home');
    showError("Audio faylni ochib bo'lmadi. MP3, M4A, OGG yoki WAV fayl tanlang.");
  }
}

async function handleRecentPlay(entry) {
  clearError();
  audio.ensureContext();
  if (entry.isDemo && entry.demoId) {
    const demo = DEMO_TRACKS.find((d) => d.id === entry.demoId) || DEMO_TRACKS[0];
    await handleDemoPlay(demo);
    return;
  }

  const cachedFile = await getCachedAudioFile(entry.key);
  if (!cachedFile || !cachedFile.buffer) {
    showError("Bu fayl keshda topilmadi. Iltimos, faylni qaytadan tanlang.");
    return;
  }

  analyzingTrackEl.textContent = entry.name;
  setAnalyzeProgress(5);
  showScreen('analyzing');
  try {
    const fingerprint = cachedFile.fingerprint || computeContentFingerprint(cachedFile.buffer);
    const audioBuffer = await audio.decodeArrayBuffer(cachedFile.buffer);
    await loadAndAnalyzeBuffer(audioBuffer, {
      key: entry.key,
      name: entry.name,
      size: entry.size,
      fingerprint,
      cacheSaved: true,
      hue: entry.hue,
      isDemo: false
    });
  } catch {
    showScreen('home');
    showError("Saqlangan trekni ochib bo'lmadi.");
  }
}

function renderTrackLists() {
  demoListEl.innerHTML = '';
  for (const demo of DEMO_TRACKS) {
    const key = makeTrackKey({
      name: demo.name,
      size: Math.round(demo.duration * 1000),
      duration: demo.duration,
      fingerprint: demo.id
    });
    const best = getBestScore(key);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'track-item';
    btn.innerHTML = `
      <span class="track-meta">
        <span class="track-name">${demo.name}</span>
        <span class="track-sub">${demo.subtitle} · ${formatDuration(demo.duration)}</span>
      </span>
      <span class="track-badge">Rekord: ${best}</span>
    `;
    btn.addEventListener('click', () => handleDemoPlay(demo));
    demoListEl.appendChild(btn);
  }

  const recent = getRecentTracks();
  recentListEl.innerHTML = '';
  if (recent.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = "Hali trek o'ynalmagan. Demo yoki o'z musiqangizni tanlang.";
    recentListEl.appendChild(empty);
    return;
  }

  for (const item of recent) {
    const best = getBestScore(item.key);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'track-item';

    const metaSpan = document.createElement('span');
    metaSpan.className = 'track-meta';
    const nameSpan = document.createElement('span');
    nameSpan.className = 'track-name';
    nameSpan.textContent = item.name;
    const subSpan = document.createElement('span');
    subSpan.className = 'track-sub';
    subSpan.textContent = `${Math.round(item.bpm || 120)} BPM · ${formatDuration(item.duration)}`;
    metaSpan.append(nameSpan, subSpan);

    const badge = document.createElement('span');
    badge.className = 'track-badge';
    badge.textContent = `Rekord: ${best}`;

    btn.append(metaSpan, badge);
    btn.addEventListener('click', () => handleRecentPlay(item));
    recentListEl.appendChild(btn);
  }
}

fileInput.addEventListener('change', (e) => {
  const file = e.target.files && e.target.files[0];
  fileInput.value = '';
  handleFileSelect(file);
});

document.getElementById('btn-pause').addEventListener('click', () => {
  game.pause();
  overlays.pause.classList.remove('hidden');
});

document.getElementById('btn-resume').addEventListener('click', () => {
  overlays.pause.classList.add('hidden');
  game.resume();
});

document.getElementById('btn-pause-restart').addEventListener('click', () => {
  if (currentTrack) {
    game.abort();
    startGameplay(currentTrack);
  }
});

document.getElementById('btn-pause-home').addEventListener('click', () => {
  game.abort();
  hideOverlays();
  renderTrackLists();
  showScreen('home');
});

document.getElementById('btn-revive').addEventListener('click', () => {
  overlays.revive.classList.add('hidden');
  game.revive();
});

document.getElementById('btn-skip-revive').addEventListener('click', () => {
  overlays.revive.classList.add('hidden');
  game.finishRun(false);
});

document.getElementById('btn-replay').addEventListener('click', () => {
  if (currentTrack) {
    startGameplay(currentTrack);
  }
});

document.getElementById('btn-results-home').addEventListener('click', () => {
  renderTrackLists();
  showScreen('home');
});

window.addEventListener('resize', () => {
  if (screens.game.classList.contains('active')) {
    renderer.resize();
  }
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

renderTrackLists();
