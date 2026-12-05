const DB_NAME = 'BeatHopDB';
const DB_VERSION = 1;
const STORE_ANALYSIS = 'analysis';
const STORE_FILES = 'audioFiles';
const LS_SCORES_KEY = 'beatHop_bestScores_v1';
const LS_RECENT_KEY = 'beatHop_recentTracks_v1';
const MAX_RECENT = 8;
const MAX_IDB_BYTES = 150 * 1024 * 1024;
const MAX_IDB_TRACKS = 10;
const MAX_ANALYSIS_ENTRIES = 16;
const FINGERPRINT_CHUNK = 65536;

let dbPromise = null;

export function computeContentFingerprint(buffer) {
  if (!buffer) return '';
  let bytes;
  if (buffer instanceof Uint8Array) {
    bytes = buffer;
  } else if (buffer instanceof ArrayBuffer) {
    bytes = new Uint8Array(buffer);
  } else if (ArrayBuffer.isView(buffer)) {
    bytes = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  } else {
    return '';
  }

  const len = bytes.byteLength;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  const mix = (b) => {
    h1 ^= b;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= b + (h1 >>> 16);
    h2 = Math.imul(h2, 0x85ebca6b);
  };

  const headEnd = Math.min(len, FINGERPRINT_CHUNK);
  for (let i = 0; i < headEnd; i++) {
    mix(bytes[i]);
  }
  const tailStart = Math.max(0, len - FINGERPRINT_CHUNK);
  for (let i = tailStart; i < len; i++) {
    mix(bytes[i]);
  }
  mix(len & 0xff);
  mix((len >>> 8) & 0xff);
  mix((len >>> 16) & 0xff);
  mix((len >>> 24) & 0xff);

  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}-${len}`;
}

export function makeTrackKey(meta) {
  const name = meta.name || 'trek';
  const size = Number(meta.size || 0);
  const duration = Number(meta.duration || 0).toFixed(3);
  const base = `${name}:${size}:${duration}`;
  return meta.fingerprint ? `${base}:${meta.fingerprint}` : base;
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

function touchRecord(db, storeName, key) {
  try {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const req = store.get(key);
    req.onsuccess = () => {
      if (req.result) {
        req.result.lastAccessedAt = Date.now();
        store.put(req.result);
      }
    };
  } catch {
  }
}

function collectStoreMeta(store, mapRecord) {
  return new Promise((resolve) => {
    const items = [];
    try {
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve(items);
          return;
        }
        items.push(mapRecord(cursor.value));
        cursor.continue();
      };
      req.onerror = () => resolve(items);
    } catch {
      resolve(items);
    }
  });
}

function pruneRecentKeys(evictedKeys) {
  if (!evictedKeys || evictedKeys.length === 0 || typeof localStorage === 'undefined') return;
  const evictedSet = new Set(evictedKeys);
  const list = getRecentTracks().filter((item) => item && !evictedSet.has(item.key));
  writeJson(LS_RECENT_KEY, list);
}

async function evictIdbBudget(db, incomingKey, incomingBytes) {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction([STORE_FILES, STORE_ANALYSIS], 'readwrite');
      const filesStore = tx.objectStore(STORE_FILES);
      const analysisStore = tx.objectStore(STORE_ANALYSIS);
      const evictedKeys = [];

      Promise.all([
        collectStoreMeta(filesStore, (v) => ({
          key: v.key,
          bytes: v.buffer ? v.buffer.byteLength : Number(v.size || 0),
          ts: v.lastAccessedAt || v.savedAt || 0
        })),
        collectStoreMeta(analysisStore, (v) => ({
          key: v.key,
          ts: v.lastAccessedAt || v.cachedAt || 0
        }))
      ]).then(([fileItems, analysisItems]) => {
        const candidates = fileItems
          .filter((item) => item.key !== incomingKey)
          .sort((a, b) => a.ts - b.ts);

        let totalTracks = (incomingBytes > 0 ? 1 : 0) + candidates.length;
        let totalBytes = incomingBytes + candidates.reduce((acc, item) => acc + item.bytes, 0);
        const keptFileKeys = new Set();
        if (incomingBytes > 0 && incomingKey) keptFileKeys.add(incomingKey);

        for (const item of candidates) {
          if (totalTracks > MAX_IDB_TRACKS || totalBytes > MAX_IDB_BYTES) {
            filesStore.delete(item.key);
            analysisStore.delete(item.key);
            evictedKeys.push(item.key);
            totalTracks--;
            totalBytes -= item.bytes;
          } else {
            keptFileKeys.add(item.key);
          }
        }

        const analysisSorted = analysisItems
          .filter((item) => item.key !== incomingKey && !evictedKeys.includes(item.key))
          .sort((a, b) => a.ts - b.ts);

        let analysisCount = analysisSorted.length + (incomingKey ? 1 : 0);
        for (const item of analysisSorted) {
          if (analysisCount <= MAX_ANALYSIS_ENTRIES) break;
          if (keptFileKeys.has(item.key)) continue;
          analysisStore.delete(item.key);
          analysisCount--;
        }
      });

      tx.oncomplete = () => {
        pruneRecentKeys(evictedKeys);
        resolve();
      };
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function getCachedAnalysis(key) {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_ANALYSIS, 'readonly');
      const req = tx.objectStore(STORE_ANALYSIS).get(key);
      req.onsuccess = () => {
        const res = req.result || null;
        if (res) touchRecord(db, STORE_ANALYSIS, key);
        resolve(res);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveCachedAnalysis(key, data) {
  const db = await openDb();
  if (!db) return false;
  await evictIdbBudget(db, key, 0);
  const now = Date.now();
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_ANALYSIS, 'readwrite');
      tx.objectStore(STORE_ANALYSIS).put({
        key,
        onsets: data.onsets,
        bpm: data.bpm,
        duration: data.duration,
        cachedAt: now,
        lastAccessedAt: now
      });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function saveCachedAudioFile(key, buffer, meta) {
  const db = await openDb();
  if (!db || !buffer || buffer.byteLength > 25 * 1024 * 1024) return false;
  await evictIdbBudget(db, key, buffer.byteLength);
  const now = Date.now();
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_FILES, 'readwrite');
      tx.objectStore(STORE_FILES).put({
        key,
        name: meta.name,
        size: meta.size,
        duration: meta.duration,
        fingerprint: meta.fingerprint || null,
        buffer,
        savedAt: now,
        lastAccessedAt: now
      });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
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
      req.onsuccess = () => {
        const res = req.result || null;
        if (res) touchRecord(db, STORE_FILES, key);
        resolve(res);
      };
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
  return writeJson(LS_RECENT_KEY, list.slice(0, MAX_RECENT));
}
