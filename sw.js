const CACHE_PREFIX = 'beat-hop-';
const CACHE_NAME = 'beat-hop-v2';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './manifest.webmanifest',
  './icon.svg',
  './js/app.js',
  './js/audio.js',
  './js/beat-core.js',
  './js/beat-worker.js',
  './js/beat.js',
  './js/game.js',
  './js/renderer.js',
  './js/storage.js'
];

function isNetworkFirst(request) {
  if (request.mode === 'navigate') return true;
  if (request.destination === 'document' || request.destination === 'script') return true;
  const url = new URL(request.url);
  return url.pathname.endsWith('/') || url.pathname.endsWith('.html') || url.pathname.endsWith('.js');
}

function cacheIfValid(request, response) {
  if (!response || response.status !== 200 || response.type !== 'basic') {
    return response;
  }
  const clone = response.clone();
  caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
  return response;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) =>
        Promise.all(
          ASSETS.map((asset) =>
            fetch(new Request(asset, { cache: 'reload' })).then((response) => {
              if (!response || !response.ok) {
                throw new Error(`Failed to fetch ${asset}`);
              }
              return cache.put(asset, response);
            })
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  if (isNetworkFirst(event.request)) {
    event.respondWith(
      fetch(event.request)
        .then((response) => cacheIfValid(event.request, response))
        .catch(() =>
          caches.match(event.request).then((cached) => {
            if (cached) return cached;
            if (event.request.mode === 'navigate') {
              return caches.match('./index.html');
            }
            return cached;
          })
        )
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((response) => cacheIfValid(event.request, response));
    })
  );
});
