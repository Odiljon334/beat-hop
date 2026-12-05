# Beat Hop — Review Bug Fixes Plan

- [x] Step 1: Fix `sw.js` (versioned cache, `beat-hop-` prefix cleanup, `cache: 'reload'` install fetch, network-first for HTML/JS).
- [x] Step 2: Fix `js/beat-core.js`, `js/beat-worker.js`, `js/beat.js` (rolling local noise floor / local median normalization; worker-side mixdown with transferred channel buffers; chunked async UI-yielding fallback).
- [x] Step 3: Fix `js/storage.js` and `js/app.js` (content fingerprint of first+last 64KB + size in track key; add to recent only on successful cache write; LRU eviction budget 150MB / 10 tracks removing audio+analysis).
- [x] Step 4: Fix `js/game.js` (track active `pointerId` until up/cancel/lostpointercapture; audio-clock timestamped pointer X & interpolated beat judgment; pause on `visibilitychange` hidden; tiles from time 0 with shifted lead-in; judge remaining tiles up to end without 50ms cut).
- [x] Step 5: Add test in `tests/beat.test.mjs` for finding 4 (1 loud click + 30 quiet clicks at 120 BPM >= 90%), run `node --check` on all JS files and `node tests/beat.test.mjs`.
