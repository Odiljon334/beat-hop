import { getHeroEmoji } from './renderer.js';

export function getComboMultiplier(combo) {
  if (combo >= 50) return 5;
  if (combo >= 30) return 4;
  if (combo >= 15) return 3;
  if (combo >= 5) return 2;
  return 1;
}

export function getResultEmoji(perfectPct, completed) {
  if (completed && perfectPct >= 80) return '🏆';
  if (completed && perfectPct >= 55) return '🔥';
  if (completed) return '🤩';
  if (perfectPct >= 40) return '😊';
  return '😅';
}

function buildLanes(bpm) {
  const count = bpm < 110 ? 3 : bpm < 126 ? 4 : 5;
  const lanes = [];
  const span = count === 3 ? 0.64 : count === 4 ? 0.72 : 0.78;
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    lanes.push(-span + t * span * 2);
  }
  return lanes;
}

function generateTiles(onsets, lanes) {
  const tiles = [];
  let currentLane = Math.floor(lanes.length / 2);

  for (let i = 0; i < onsets.length; i++) {
    const time = onsets[i];
    if (i > 0) {
      const minLane = Math.max(0, currentLane - 2);
      const maxLane = Math.min(lanes.length - 1, currentLane + 2);
      const candidates = [];
      for (let l = minLane; l <= maxLane; l++) {
        candidates.push(l);
      }
      currentLane = candidates[Math.floor(Math.random() * candidates.length)];
    }
    tiles.push({
      index: i,
      time,
      lane: currentLane,
      x: lanes[currentLane],
      state: 'pending'
    });
  }
  return tiles;
}

export class BeatHopGame {
  constructor(audio, renderer, callbacks) {
    this.audio = audio;
    this.renderer = renderer;
    this.callbacks = callbacks;
    this.rafId = null;
    this.lastFrameTs = 0;
    this.active = false;
    this.paused = false;
    this.state = null;
    this.pointerActive = false;
    this.pointerId = null;
    this.lastPointerX = 0;
    this.keys = { left: false, right: false };
    this.bindInput();
  }

  resetPointer() {
    if (this.pointerActive && this.pointerId !== null && this.renderer && this.renderer.canvas) {
      const canvas = this.renderer.canvas;
      if (typeof canvas.releasePointerCapture === 'function') {
        try {
          if (!canvas.hasPointerCapture || canvas.hasPointerCapture(this.pointerId)) {
            canvas.releasePointerCapture(this.pointerId);
          }
        } catch {
        }
      }
    }
    this.pointerActive = false;
    this.pointerId = null;
  }

  getEventSongTime(e) {
    let t = this.audio.getSongTime();
    if (e && typeof e.timeStamp === 'number' && e.timeStamp > 0 && typeof performance !== 'undefined') {
      const ageSec = (performance.now() - e.timeStamp) / 1000;
      if (ageSec >= 0 && ageSec < 0.1) {
        t -= ageSec;
      }
    }
    return t;
  }

  recordSteerSample(time, x) {
    const s = this.state;
    if (!s) return;
    const history = s.xHistory;
    const clampedTime = history.length > 0 ? Math.max(history[history.length - 1].time, time) : time;
    if (history.length > 0 && Math.abs(history[history.length - 1].time - clampedTime) < 1e-6) {
      history[history.length - 1].x = x;
    } else {
      history.push({ time: clampedTime, x });
    }
  }

  getInterpolatedXAt(targetTime) {
    const s = this.state;
    if (!s || s.xHistory.length === 0) return s ? s.ballX : 0;
    const history = s.xHistory;
    if (targetTime <= history[0].time) return history[0].x;
    const lastIdx = history.length - 1;
    if (targetTime >= history[lastIdx].time) return history[lastIdx].x;
    for (let i = 0; i < lastIdx; i++) {
      const a = history[i];
      const b = history[i + 1];
      if (targetTime >= a.time && targetTime <= b.time) {
        const span = b.time - a.time;
        if (span <= 1e-6) return b.x;
        const u = (targetTime - a.time) / span;
        return a.x + (b.x - a.x) * u;
      }
    }
    return history[lastIdx].x;
  }

  pruneSteerHistory(upToTime) {
    const s = this.state;
    if (!s || s.xHistory.length <= 2) return;
    while (s.xHistory.length > 2 && s.xHistory[1].time <= upToTime) {
      s.xHistory.shift();
    }
  }

  bindInput() {
    const canvas = this.renderer.canvas;

    canvas.addEventListener('pointerdown', (e) => {
      if (!this.active || this.paused || this.pointerActive) return;
      this.pointerActive = true;
      this.pointerId = e.pointerId;
      this.lastPointerX = e.clientX;
      if (this.state) {
        this.recordSteerSample(this.getEventSongTime(e), this.state.ballX);
      }
      if (typeof canvas.setPointerCapture === 'function') {
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch {
        }
      }
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!this.active || this.paused || !this.pointerActive || e.pointerId !== this.pointerId) return;
      const sensitivity = 2.15 / Math.max(240, this.renderer.width * 0.72);
      const coalesced = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : null;
      const events = coalesced && coalesced.length > 0 ? coalesced : [e];
      for (const ev of events) {
        const dx = ev.clientX - this.lastPointerX;
        this.lastPointerX = ev.clientX;
        this.steerBy(dx * sensitivity);
        if (this.state) {
          this.recordSteerSample(this.getEventSongTime(ev), this.state.ballX);
        }
      }
    });

    const releasePointer = (e) => {
      if (e.pointerId === this.pointerId) {
        if (this.active && !this.paused && this.state) {
          this.recordSteerSample(this.getEventSongTime(e), this.state.ballX);
        }
        this.resetPointer();
      }
    };
    canvas.addEventListener('pointerup', releasePointer);
    canvas.addEventListener('pointercancel', releasePointer);
    canvas.addEventListener('lostpointercapture', releasePointer);

    window.addEventListener('keydown', (e) => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') this.keys.left = true;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') this.keys.right = true;
      if (e.code === 'Escape' && this.active && !this.paused) {
        this.pause();
        if (this.callbacks.onPause) this.callbacks.onPause();
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') this.keys.left = false;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') this.keys.right = false;
    });

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && this.active && !this.paused) {
          this.pause();
          if (this.callbacks.onPause) this.callbacks.onPause();
        }
      });
    }
  }

  steerBy(deltaX) {
    if (!this.state) return;
    const prevX = this.state.ballX;
    this.state.ballX = Math.max(-0.95, Math.min(0.95, prevX + deltaX));
    this.state.ballVx = (this.state.ballX - prevX) * 40;
  }

  startRun(trackData) {
    this.resetPointer();
    const bpm = trackData.bpm || 120;
    const lanes = buildLanes(bpm);
    const validOnsets = trackData.onsets.filter((t) => Number.isFinite(t) && t >= 0);
    const tiles = generateTiles(validOnsets, lanes);
    const speed = 7.6 + Math.min(3.4, Math.max(0, (bpm - 95) * 0.045));
    const hue = Number.isFinite(trackData.hue) ? trackData.hue : (Math.round(bpm * 3.7) % 360);
    const firstOnset = validOnsets.length > 0 ? validOnsets[0] : 0.08;
    const leadIn = 1.2 + Math.max(0, 0.08 - firstOnset);
    const initialX = tiles.length > 0 ? tiles[0].x : 0;

    this.state = {
      trackKey: trackData.key,
      trackName: trackData.name,
      buffer: trackData.buffer,
      duration: trackData.duration || trackData.buffer.duration,
      bpm,
      hue,
      lanes,
      tiles,
      speed,
      songTime: -leadIn,
      firstVisibleIndex: 0,
      nextTileIndex: 0,
      prevTileTime: -leadIn,
      ballX: initialX,
      ballY: 0.18,
      ballVx: 0,
      xHistory: [{ time: -leadIn, x: initialX }],
      score: 0,
      combo: 0,
      maxCombo: 0,
      perfectCount: 0,
      goodCount: 0,
      missCount: 0,
      reviveUsed: false,
      lastMissedIndex: -1
    };

    this.renderer.resetEffects(hue);
    this.renderer.resize();
    this.active = true;
    this.paused = false;

    this.audio.onTrackEnd = () => {
      if (!this.active || this.paused || !this.state) return;
      const endTime = Math.max(this.state.duration, this.audio.getSongTime());
      this.state.songTime = endTime;
      this.recordSteerSample(endTime, this.state.ballX);
      if (this.judgeTilesUpTo(endTime) && this.active && !this.paused) {
        this.finishRun(true);
      }
    };
    this.audio.start(this.state.buffer, 0, leadIn);
    this.emitHud();
    this.startLoop();
  }

  pause() {
    if (!this.active || this.paused) return;
    if (this.state) {
      this.recordSteerSample(this.audio.getSongTime(), this.state.ballX);
    }
    this.resetPointer();
    this.paused = true;
    this.audio.pause();
    this.stopLoop();
  }

  resume() {
    if (!this.active || !this.paused) return;
    this.paused = false;
    this.audio.resume();
    if (this.state) {
      this.state.xHistory = [{ time: this.audio.getSongTime(), x: this.state.ballX }];
    }
    this.startLoop();
  }

  revive() {
    if (!this.state || this.state.reviveUsed) return;
    this.resetPointer();
    const s = this.state;
    s.reviveUsed = true;
    const idx = Math.max(0, s.lastMissedIndex);
    const missedTile = s.tiles[idx];
    if (missedTile) {
      missedTile.state = 'rescued';
      s.ballX = missedTile.x;
      s.nextTileIndex = idx + 1;
      s.prevTileTime = missedTile.time;
    }

    for (let i = s.nextTileIndex; i < s.tiles.length; i++) {
      s.tiles[i].state = 'pending';
    }

    const resumeAt = missedTile ? missedTile.time - 0.85 : s.songTime - 0.85;
    s.prevTileTime = resumeAt - 0.3;
    s.songTime = resumeAt;
    s.xHistory = [{ time: resumeAt, x: s.ballX }];
    this.paused = false;
    this.active = true;
    this.audio.start(s.buffer, resumeAt, 0);
    this.emitHud();
    this.startLoop();
  }

  abort() {
    this.resetPointer();
    this.active = false;
    this.paused = false;
    this.audio.onTrackEnd = null;
    this.audio.stop();
    this.stopLoop();
  }

  startLoop() {
    this.stopLoop();
    this.lastFrameTs = performance.now();
    const tick = (now) => {
      if (!this.active || this.paused) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTs) / 1000));
      this.lastFrameTs = now;
      this.update(dt);
      if (this.active && !this.paused) {
        const energy = this.audio.getEnergy();
        this.renderer.render(this.state, energy, dt);
        this.rafId = requestAnimationFrame(tick);
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stopLoop() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  judgeTilesUpTo(targetTime) {
    const s = this.state;
    if (!s) return true;

    while (s.nextTileIndex < s.tiles.length && targetTime >= s.tiles[s.nextTileIndex].time) {
      const tile = s.tiles[s.nextTileIndex];
      const judgedX = this.getInterpolatedXAt(tile.time);
      const dist = Math.abs(judgedX - tile.x);
      s.prevTileTime = tile.time;

      if (dist <= 0.115) {
        tile.state = 'perfect';
        s.combo++;
        if (s.combo > s.maxCombo) s.maxCombo = s.combo;
        s.perfectCount++;
        s.score += 3 * getComboMultiplier(s.combo);
        this.renderer.spawnHitEffects(tile.x, 'perfect', s.hue);
        s.nextTileIndex++;
        this.emitHud();
      } else if (dist <= 0.27) {
        tile.state = 'good';
        s.combo++;
        if (s.combo > s.maxCombo) s.maxCombo = s.combo;
        s.goodCount++;
        s.score += 1 * getComboMultiplier(s.combo);
        this.renderer.spawnHitEffects(tile.x, 'good', s.hue);
        s.nextTileIndex++;
        this.emitHud();
      } else {
        tile.state = 'miss';
        s.combo = 0;
        s.missCount++;
        s.lastMissedIndex = s.nextTileIndex;
        s.nextTileIndex++;
        this.renderer.spawnHitEffects(judgedX, 'miss', s.hue);
        this.emitHud();
        this.handleMiss();
        return false;
      }
    }
    return true;
  }

  update(dt) {
    const s = this.state;
    if (!s) return;

    const nowTime = this.audio.getSongTime();

    if (this.keys.left && !this.keys.right) {
      this.steerBy(-1.85 * dt);
      this.recordSteerSample(nowTime, s.ballX);
    } else if (this.keys.right && !this.keys.left) {
      this.steerBy(1.85 * dt);
      this.recordSteerSample(nowTime, s.ballX);
    } else if (!this.pointerActive) {
      s.ballVx *= Math.pow(0.01, dt);
      this.recordSteerSample(nowTime, s.ballX);
    }

    s.songTime = nowTime;

    while (
      s.firstVisibleIndex < s.tiles.length &&
      (s.tiles[s.firstVisibleIndex].time - s.songTime) * s.speed < -2.2
    ) {
      s.firstVisibleIndex++;
    }

    if (!this.judgeTilesUpTo(nowTime)) {
      return;
    }

    this.pruneSteerHistory(nowTime);

    const nextTile = s.tiles[s.nextTileIndex];
    const targetTime = nextTile ? nextTile.time : s.duration;
    const span = Math.max(0.14, targetTime - s.prevTileTime);
    const u = Math.max(0, Math.min(1, (s.songTime - s.prevTileTime) / span));
    const hopHeight = Math.min(1.1, Math.max(0.42, span * 1.1));
    s.ballY = 0.18 + 4 * hopHeight * u * (1 - u);

    if (s.nextTileIndex >= s.tiles.length && s.songTime >= s.duration) {
      this.finishRun(true);
    } else if (this.callbacks.onProgress) {
      const pct = Math.max(0, Math.min(100, (s.songTime / s.duration) * 100));
      this.callbacks.onProgress(pct);
    }
  }

  handleMiss() {
    this.resetPointer();
    this.paused = true;
    this.audio.pause();
    this.stopLoop();
    const energy = this.audio.getEnergy();
    this.renderer.render(this.state, energy, 0.016);

    if (!this.state.reviveUsed && this.callbacks.onReviveOffer) {
      this.callbacks.onReviveOffer(this.buildSummary(false));
    } else {
      this.finishRun(false);
    }
  }

  finishRun(completed) {
    if (!this.state) return;
    this.resetPointer();
    this.active = false;
    this.paused = false;
    this.audio.onTrackEnd = null;
    this.audio.stop();
    this.stopLoop();
    if (this.callbacks.onFinish) {
      this.callbacks.onFinish(this.buildSummary(completed));
    }
  }

  buildSummary(completed) {
    const s = this.state;
    const judged = s.perfectCount + s.goodCount + s.missCount;
    const perfectPct = judged > 0 ? Math.round((s.perfectCount / judged) * 100) : 0;
    return {
      trackKey: s.trackKey,
      trackName: s.trackName,
      score: s.score,
      maxCombo: s.maxCombo,
      perfectCount: s.perfectCount,
      goodCount: s.goodCount,
      missCount: s.missCount,
      perfectPct,
      completed,
      emojiRating: getResultEmoji(perfectPct, completed)
    };
  }

  emitHud() {
    if (!this.state || !this.callbacks.onHud) return;
    this.callbacks.onHud({
      score: this.state.score,
      combo: this.state.combo,
      multiplier: getComboMultiplier(this.state.combo),
      emoji: getHeroEmoji(this.state.combo)
    });
  }
}
