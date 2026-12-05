const DB_NAME = 'BeatHopDB';
const DB_VERSION = 1;
const STORE_ANALYSIS = 'analysis';
const STORE_FILES = 'audioFiles';
const LS_SCORES_KEY = 'beatHop_bestScores_v1';
const LS_RECENT_KEY = 'beatHop_recentTracks_v1';
const MAX_RECENT = 8;

let dbPromise = null;

export function makeTrackKey(meta) {
  const name = meta.name || 'trek';
  const size = Number(meta.size || 0);
  const duration = Number(meta.duration || 0).toFixed(3);
  return `${name}:${size}:${duration}`;
}

function openDb() {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_ANALYSIS)) {
          db.createObjectStore(STORE_ANALYSIS, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_FILES)) {
          db.createObjectStore(STORE_FILES, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

export async function getCachedAnalysis(key) {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_ANALYSIS, 'readonly');
      const req = tx.objectStore(STORE_ANALYSIS).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveCachedAnalysis(key, data) {
  const db = await openDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_ANALYSIS, 'readwrite');
      tx.objectStore(STORE_ANALYSIS).put({
        key,
        onsets: data.onsets,
        bpm: data.bpm,
        duration: data.duration,
        cachedAt: Date.now()
      });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function saveCachedAudioFile(key, buffer, meta) {
  const db = await openDb();
  if (!db || !buffer || buffer.byteLength > 25 * 1024 * 1024) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_FILES, 'readwrite');
      tx.objectStore(STORE_FILES).put({
        key,
        name: meta.name,
        size: meta.size,
        duration: meta.duration,
        buffer,
        savedAt: Date.now()
      });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function getCachedAudioFile(key) {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_FILES, 'readonly');
      const req = tx.objectStore(STORE_FILES).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function getBestScore(trackKey) {
  const map = readJson(LS_SCORES_KEY, {});
  return Number(map[trackKey] || 0);
}

export function saveBestScore(trackKey, score) {
  const map = readJson(LS_SCORES_KEY, {});
  const prev = Number(map[trackKey] || 0);
  if (score > prev) {
    map[trackKey] = score;
    writeJson(LS_SCORES_KEY, map);
    return score;
  }
  return prev;
}

export function getRecentTracks() {
  const list = readJson(LS_RECENT_KEY, []);
  return Array.isArray(list) ? list : [];
}

export function addRecentTrack(entry) {
  const list = getRecentTracks().filter((item) => item && item.key !== entry.key);
  list.unshift({
    key: entry.key,
    name: entry.name,
    size: entry.size || 0,
    duration: entry.duration || 0,
    bpm: entry.bpm || 120,
    isDemo: Boolean(entry.isDemo),
    demoId: entry.demoId || null,
    hue: Number.isFinite(entry.hue) ? entry.hue : 320,
    updatedAt: Date.now()
  });
  writeJson(LS_RECENT_KEY, list.slice(0, MAX_RECENT));
}
