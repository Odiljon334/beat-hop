# Beat Hop — SPEC (original game, rhythm-hop genre; NOT a clone of any existing game: own name, art, look)

## Stack
- PWA: plain HTML + vanilla JS (ES modules), Canvas 2D (2.5D perspective). No build step, no frameworks, no CDN. Files: index.html, style.css, js/*.js, manifest.webmanifest, sw.js, icon.svg.
- Runs offline. Mobile-first portrait, 60fps target.

## Features (MVP, all required, no stubs)
1. **Music**: file picker (mp3/m4a/ogg/wav) -> decode via Web Audio `decodeAudioData`. Local only, never uploaded. 2 built-in demo tracks generated procedurally in JS (synth beats via OfflineAudioContext) — no copyrighted audio.
2. **Beat detection (js/beat.js)**: offline, in-browser. Mono mixdown -> STFT (FFT 1024, hop 512) -> spectral flux (+ low-band weighting) -> adaptive threshold (moving median * k) + peak picking with min gap 0.18s -> onset times. Also estimate BPM via autocorrelation of flux. Cache result in IndexedDB keyed by file name+size+duration. Run in a Web Worker so UI doesn't freeze; show progress %.
3. **Gameplay**: ball hops forward; one tile per onset, tiles spaced by time*speed. Tile lateral position random among 3-5 lanes (smooth, max lane jump 2). Player drags finger/mouse horizontally to steer ball X. Landing on tile = hit; miss = game over (one optional revive via "continue" button). Timing judged by horizontal distance to tile center: Perfect / Good / Miss.
4. **Emoji hero**: the ball is an emoji whose face changes with combo: 😐 (0) → 😊 (5) → 😆 (15) → 🤩 (30) → 🔥 (50). Every hit spawns floating reaction emoji (Perfect: 🔥😍✨ random, Good: 🙂👍). Miss: 😵 + shake.
5. **Effects**: neon/synthwave dark background; colors driven by audio energy (AnalyserNode, bass band) — hue shifts per track & pulses on bass; particle bursts on hit; screen shake + slight camera zoom on strong beats; tile glow; perspective grid floor scrolling.
6. **Score**: Perfect=3, Good=1, combo multiplier. Best score per track in localStorage (try/catch). Results screen: score, best, perfect%, emoji rating.
7. **Screens**: Home (pick file / demo tracks list / recent tracks), Analyzing (progress), Game (HUD: score, combo, emoji), Pause, Results.
8. Audio and visuals synced via `audioCtx.currentTime` (not Date/rAF time).

## UI
- Custom palette (not generic): bg #0b0716, magenta #ff3d9a, cyan #2de2e6, violet #7b5cff, text #f4f1ff. WCAG AA+ contrast for text. Large touch targets (>=48px).
- Uzbek UI text.

## Verification
- `node tests/beat.test.mjs` : synthesize click track at 120 BPM (pure JS, no deps), run onset detector core (pure function exported from js/beat-core.js, usable in Node and Worker) -> assert detected onsets match clicks within ±30ms for >=90%, BPM within ±2.
- `node --check` passes on all js files.
- `python3 -m http.server` serves and index.html loads with no console errors.
