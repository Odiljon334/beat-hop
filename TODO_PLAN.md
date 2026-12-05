# Beat Hop — Implementation Plan

- [x] Step 1: Implement `js/beat-core.js` (mono mixdown, radix-2 FFT, STFT 1024/512, low-band weighted spectral flux, adaptive moving median threshold + peak picking >=0.18s gap, BPM autocorrelation) and `tests/beat.test.mjs`, then verify `node tests/beat.test.mjs` passes.
- [x] Step 2: Implement `js/beat-worker.js`, `js/beat.js` (Web Worker + IndexedDB cache), `js/audio.js` (Web Audio decoding, 2 procedural `OfflineAudioContext` demo tracks, `AnalyserNode` bass energy, `audioCtx.currentTime` sync), and `js/storage.js`.
- [x] Step 3: Implement `js/renderer.js` (2.5D perspective Canvas, synthwave hue/bass pulse, scrolling grid, glowing tiles, emoji hero ball, particles, floating reactions, shake/zoom) and `js/game.js` (tile spawning 3-5 lanes max jump 2, drag steering, Perfect/Good/Miss judgment, combo multiplier, revive).
- [x] Step 4: Implement `index.html`, `style.css`, `js/app.js`, `manifest.webmanifest`, `sw.js`, `icon.svg` with Uzbek UI, custom palette, >=48px touch targets, and offline PWA caching.
- [x] Step 5: Run verification gates: `node --check` on all JS files, `node tests/beat.test.mjs`, and serve via `python3 -m http.server` to verify `index.html` loads and plays cleanly in headless browser with zero console errors.
