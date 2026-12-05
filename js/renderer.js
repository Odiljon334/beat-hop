export function getHeroEmoji(combo) {
  if (combo >= 50) return '🔥';
  if (combo >= 30) return '🤩';
  if (combo >= 15) return '😆';
  if (combo >= 5) return '😊';
  return '😐';
}

export class GameRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 390;
    this.height = 844;
    this.dpr = 1;
    this.particles = [];
    this.rings = [];
    this.floaters = [];
    this.shakeAmp = 0;
    this.zoomImpulse = 0;
    this.baseHue = 320;
    this.resize();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.width = Math.max(280, rect.width || window.innerWidth || 390);
    this.height = Math.max(400, rect.height || window.innerHeight || 844);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  resetEffects(hue = 320) {
    this.particles = [];
    this.rings = [];
    this.floaters = [];
    this.shakeAmp = 0;
    this.zoomImpulse = 0;
    this.baseHue = hue;
  }

  triggerShake(amount) {
    this.shakeAmp = Math.min(22, Math.max(this.shakeAmp, amount));
  }

  triggerBeatZoom(amount) {
    this.zoomImpulse = Math.min(0.08, Math.max(this.zoomImpulse, amount));
  }

  spawnHitEffects(wx, judgment, hue) {
    if (judgment === 'miss') {
      this.triggerShake(16);
      this.floaters.push({
        wx,
        wy: 0.45,
        wz: 0.1,
        vy: 1.5,
        emoji: '😵',
        life: 0.85,
        maxLife: 0.85,
        scale: 1.35
      });
      return;
    }

    const isPerfect = judgment === 'perfect';
    const reactionPool = isPerfect ? ['🔥', '😍', '✨'] : ['🙂', '👍'];
    const emoji = reactionPool[Math.floor(Math.random() * reactionPool.length)];
    this.floaters.push({
      wx,
      wy: 0.4,
      wz: 0.05,
      vy: isPerfect ? 2.1 : 1.5,
      emoji,
      life: 0.78,
      maxLife: 0.78,
      scale: isPerfect ? 1.25 : 1.0
    });

    this.rings.push({
      wx,
      wz: 0,
      radius: 0.18,
      maxRadius: isPerfect ? 0.65 : 0.44,
      life: 0.38,
      maxLife: 0.38,
      hue: isPerfect ? hue : (hue + 140) % 360
    });

    const count = isPerfect ? 20 : 10;
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const spd = (isPerfect ? 2.2 : 1.4) + Math.random() * 1.8;
      this.particles.push({
        wx,
        wy: 0.08,
        wz: 0,
        vx: Math.cos(angle) * spd * 0.55,
        vy: 1.2 + Math.random() * (isPerfect ? 2.4 : 1.4),
        vz: Math.sin(angle) * spd * 0.7,
        size: isPerfect ? 4.5 : 3.2,
        life: 0.45 + Math.random() * 0.25,
        maxLife: 0.7,
        hue: (hue + (i % 3) * 45) % 360
      });
    }
  }

  updateEffects(dt) {
    this.shakeAmp *= Math.pow(0.0015, dt);
    if (this.shakeAmp < 0.15) this.shakeAmp = 0;
    this.zoomImpulse *= Math.pow(0.01, dt);
    if (this.zoomImpulse < 0.001) this.zoomImpulse = 0;

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.wx += p.vx * dt;
      p.wy += p.vy * dt;
      p.wz += p.vz * dt;
      p.vy -= 5.8 * dt;
      if (p.wy < 0.02) {
        p.wy = 0.02;
        p.vy *= -0.35;
      }
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.rings.splice(i, 1);
        continue;
      }
      const progress = 1 - r.life / r.maxLife;
      r.radius = 0.16 + (r.maxRadius - 0.16) * progress;
    }

    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.life -= dt;
      if (f.life <= 0) {
        this.floaters.splice(i, 1);
        continue;
      }
      f.wy += f.vy * dt;
      f.vy *= Math.pow(0.35, dt);
    }
  }

  project(wx, wy, wz, camZoom, shakeX, shakeY) {
    const camZ = -2.2;
    const camY = 2.05;
    const dz = wz - camZ;
    if (dz <= 0.15) return null;
    const horizonY = this.height * 0.28;
    const fov = Math.min(this.width * 0.92, this.height * 0.62) * camZoom;
    const scale = fov / dz;
    return {
      x: this.width * 0.5 + wx * scale + shakeX,
      y: horizonY + (camY - wy) * scale + shakeY,
      scale
    };
  }

  render(state, energy, dt) {
    this.updateEffects(dt);

    if (energy.punch > 0.13) {
      this.triggerBeatZoom(0.025 + energy.punch * 0.06);
      this.triggerShake(2.2 + energy.punch * 6);
    }

    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const bass = energy.bass || 0;
    const mid = energy.mid || 0;
    const camZoom = 1 + this.zoomImpulse + bass * 0.032;
    const shakeX = this.shakeAmp ? (Math.random() - 0.5) * 2 * this.shakeAmp : 0;
    const shakeY = this.shakeAmp ? (Math.random() - 0.5) * 1.5 * this.shakeAmp : 0;
    const activeHue = (this.baseHue + state.songTime * 4 + bass * 26) % 360;
    const accentHue = (activeHue + 150) % 360;
    const horizonY = h * 0.28 + shakeY;

    const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
    skyGrad.addColorStop(0, '#0b0716');
    skyGrad.addColorStop(0.28, `hsla(${activeHue}, 58%, ${10 + bass * 8}%, 1)`);
    skyGrad.addColorStop(0.55, '#120926');
    skyGrad.addColorStop(1, '#090512');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h);

    const sunRadius = Math.min(w, h) * (0.14 + bass * 0.028);
    const sunX = w * 0.5 + shakeX * 0.4;
    const sunY = horizonY - sunRadius * 0.12;
    const sunGrad = ctx.createRadialGradient(sunX, sunY, sunRadius * 0.1, sunX, sunY, sunRadius * 1.7);
    sunGrad.addColorStop(0, `hsla(${activeHue}, 95%, 64%, ${0.42 + bass * 0.28})`);
    sunGrad.addColorStop(0.5, `hsla(${accentHue}, 90%, 55%, ${0.18 + bass * 0.12})`);
    sunGrad.addColorStop(1, 'rgba(11, 7, 22, 0)');
    ctx.fillStyle = sunGrad;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunRadius * 1.7, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, horizonY + 2);
    ctx.clip();
    const discGrad = ctx.createLinearGradient(0, sunY - sunRadius, 0, horizonY);
    discGrad.addColorStop(0, `hsla(${(activeHue + 30) % 360}, 95%, 66%, 0.72)`);
    discGrad.addColorStop(1, `hsla(${activeHue}, 92%, 54%, 0.22)`);
    ctx.fillStyle = discGrad;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const roadHalf = 1.05;
    const nearZ = -1.3;
    const farZ = 24;
    const nl = this.project(-roadHalf, 0, nearZ, camZoom, shakeX, shakeY);
    const nr = this.project(roadHalf, 0, nearZ, camZoom, shakeX, shakeY);
    const fl = this.project(-roadHalf, 0, farZ, camZoom, shakeX, shakeY);
    const fr = this.project(roadHalf, 0, farZ, camZoom, shakeX, shakeY);

    if (nl && nr && fl && fr) {
      const roadGrad = ctx.createLinearGradient(0, fl.y, 0, nl.y);
      roadGrad.addColorStop(0, 'rgba(18, 10, 38, 0.35)');
      roadGrad.addColorStop(1, 'rgba(20, 11, 42, 0.92)');
      ctx.fillStyle = roadGrad;
      ctx.beginPath();
      ctx.moveTo(fl.x, fl.y);
      ctx.lineTo(fr.x, fr.y);
      ctx.lineTo(nr.x, nr.y);
      ctx.lineTo(nl.x, nl.y);
      ctx.closePath();
      ctx.fill();
    }

    const gridStep = 1.6;
    const scrollOffset = ((state.songTime * state.speed) % gridStep + gridStep) % gridStep;
    ctx.lineWidth = 1;
    for (let z = -gridStep; z <= farZ; z += gridStep) {
      const wz = z - scrollOffset;
      if (wz < nearZ || wz > farZ) continue;
      const pL = this.project(-roadHalf * 1.8, 0, wz, camZoom, shakeX, shakeY);
      const pR = this.project(roadHalf * 1.8, 0, wz, camZoom, shakeX, shakeY);
      if (!pL || !pR) continue;
      const depthAlpha = Math.max(0.05, 1 - wz / farZ) * (0.22 + bass * 0.25);
      ctx.strokeStyle = `hsla(${accentHue}, 90%, 62%, ${depthAlpha})`;
      ctx.beginPath();
      ctx.moveTo(pL.x, pL.y);
      ctx.lineTo(pR.x, pR.y);
      ctx.stroke();
    }

    const laneCount = state.lanes.length;
    for (let i = 0; i <= laneCount; i++) {
      const lx = -0.95 + (1.9 * i) / laneCount;
      const pNear = this.project(lx, 0, nearZ, camZoom, shakeX, shakeY);
      const pFar = this.project(lx, 0, farZ, camZoom, shakeX, shakeY);
      if (!pNear || !pFar) continue;
      const isEdge = i === 0 || i === laneCount;
      ctx.lineWidth = isEdge ? 2.2 : 1;
      ctx.strokeStyle = isEdge
        ? `hsla(${activeHue}, 95%, 64%, ${0.55 + bass * 0.35})`
        : `hsla(${accentHue}, 85%, 60%, 0.16)`;
      ctx.beginPath();
      ctx.moveTo(pNear.x, pNear.y);
      ctx.lineTo(pFar.x, pFar.y);
      ctx.stroke();
    }

    const visibleTiles = [];
    for (let i = state.firstVisibleIndex; i < state.tiles.length; i++) {
      const tile = state.tiles[i];
      const wz = (tile.time - state.songTime) * state.speed;
      if (wz > farZ) break;
      if (wz < nearZ - 0.6) continue;
      visibleTiles.push({ tile, wz });
    }

    for (let i = visibleTiles.length - 1; i >= 0; i--) {
      const { tile, wz } = visibleTiles[i];
      this.drawTile(tile, wz, camZoom, shakeX, shakeY, activeHue, accentHue, bass, mid);
    }

    for (const r of this.rings) {
      const center = this.project(r.wx, 0.02, r.wz, camZoom, shakeX, shakeY);
      if (!center) continue;
      const alpha = Math.max(0, r.life / r.maxLife);
      ctx.save();
      ctx.strokeStyle = `hsla(${r.hue}, 100%, 68%, ${alpha * 0.9})`;
      ctx.lineWidth = 3 * alpha;
      ctx.beginPath();
      ctx.ellipse(center.x, center.y, r.radius * center.scale, r.radius * center.scale * 0.38, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    this.drawBall(state, camZoom, shakeX, shakeY, activeHue, bass);

    for (const p of this.particles) {
      const pt = this.project(p.wx, p.wy, p.wz, camZoom, shakeX, shakeY);
      if (!pt) continue;
      const alpha = Math.max(0, p.life / p.maxLife);
      const rad = Math.max(1.5, p.size * (pt.scale / 160) * alpha);
      ctx.fillStyle = `hsla(${p.hue}, 100%, 68%, ${alpha})`;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const f of this.floaters) {
      const pt = this.project(f.wx, f.wy, f.wz, camZoom, shakeX, shakeY);
      if (!pt) continue;
      const alpha = Math.min(1, (f.life / f.maxLife) * 1.4);
      const fontSize = Math.round(28 * f.scale * Math.min(1.3, pt.scale / 145));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `${fontSize}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(f.emoji, pt.x, pt.y);
      ctx.restore();
    }
  }

  drawTile(tile, wz, camZoom, shakeX, shakeY, activeHue, accentHue, bass, mid) {
    const ctx = this.ctx;
    const hw = 0.21;
    const hd = 0.38;
    const zFront = wz - hd;
    const zBack = wz + hd;
    const pFL = this.project(tile.x - hw, 0, zFront, camZoom, shakeX, shakeY);
    const pFR = this.project(tile.x + hw, 0, zFront, camZoom, shakeX, shakeY);
    const pBL = this.project(tile.x - hw, 0, zBack, camZoom, shakeX, shakeY);
    const pBR = this.project(tile.x + hw, 0, zBack, camZoom, shakeX, shakeY);
    if (!pFL || !pFR || !pBL || !pBR) return;

    const fade = Math.max(0.15, Math.min(1, 1 - wz / 24));
    const nearBoost = Math.max(0, 1 - Math.abs(wz) / 3.5);

    let fillColor;
    let strokeColor;
    if (tile.state === 'perfect') {
      fillColor = `hsla(${activeHue}, 100%, 62%, ${0.85 * fade})`;
      strokeColor = `hsla(52, 100%, 75%, ${fade})`;
    } else if (tile.state === 'good' || tile.state === 'rescued') {
      fillColor = `hsla(${accentHue}, 95%, 56%, ${0.75 * fade})`;
      strokeColor = `hsla(${accentHue}, 100%, 80%, ${fade})`;
    } else if (tile.state === 'miss') {
      fillColor = `rgba(255, 50, 90, ${0.45 * fade})`;
      strokeColor = `rgba(255, 90, 120, ${0.7 * fade})`;
    } else {
      const tileHue = tile.lane % 2 === 0 ? accentHue : activeHue;
      const light = 42 + nearBoost * 20 + bass * 14 + mid * 8;
      fillColor = `hsla(${tileHue}, 88%, ${light}%, ${(0.55 + nearBoost * 0.25) * fade})`;
      strokeColor = `hsla(${tileHue}, 100%, 76%, ${(0.85 + nearBoost * 0.15) * fade})`;
    }

    ctx.save();
    if (nearBoost > 0.2 || tile.state === 'perfect') {
      ctx.shadowColor = strokeColor;
      ctx.shadowBlur = 14 + nearBoost * 12 + bass * 8;
    }

    ctx.fillStyle = fillColor;
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = Math.max(1.2, 2.2 * fade);
    ctx.beginPath();
    ctx.moveTo(pBL.x, pBL.y);
    ctx.lineTo(pBR.x, pBR.y);
    ctx.lineTo(pFR.x, pFR.y);
    ctx.lineTo(pFL.x, pFL.y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    const innerScale = 0.56;
    const cx = (pFL.x + pFR.x + pBL.x + pBR.x) * 0.25;
    const cy = (pFL.y + pFR.y + pBL.y + pBR.y) * 0.25;
    ctx.fillStyle = `rgba(244, 241, 255, ${(0.22 + nearBoost * 0.25) * fade})`;
    ctx.beginPath();
    ctx.moveTo(cx + (pBL.x - cx) * innerScale, cy + (pBL.y - cy) * innerScale);
    ctx.lineTo(cx + (pBR.x - cx) * innerScale, cy + (pBR.y - cy) * innerScale);
    ctx.lineTo(cx + (pFR.x - cx) * innerScale, cy + (pFR.y - cy) * innerScale);
    ctx.lineTo(cx + (pFL.x - cx) * innerScale, cy + (pFL.y - cy) * innerScale);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  drawBall(state, camZoom, shakeX, shakeY, activeHue, bass) {
    const ctx = this.ctx;
    const shadowPt = this.project(state.ballX, 0.01, 0, camZoom, shakeX, shakeY);
    const ballPt = this.project(state.ballX, state.ballY, 0, camZoom, shakeX, shakeY);
    if (!ballPt) return;

    const baseRadius = Math.max(20, Math.min(34, 0.165 * ballPt.scale));
    if (shadowPt) {
      const heightFactor = Math.max(0.35, 1 - state.ballY * 0.45);
      ctx.fillStyle = `rgba(0, 0, 0, ${0.46 * heightFactor})`;
      ctx.beginPath();
      ctx.ellipse(
        shadowPt.x,
        shadowPt.y,
        baseRadius * 0.95 * heightFactor,
        baseRadius * 0.34 * heightFactor,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    const auraRadius = baseRadius * (1.45 + bass * 0.35);
    const aura = ctx.createRadialGradient(ballPt.x, ballPt.y, baseRadius * 0.2, ballPt.x, ballPt.y, auraRadius);
    aura.addColorStop(0, `hsla(${activeHue}, 100%, 66%, 0.7)`);
    aura.addColorStop(0.55, `hsla(${(activeHue + 130) % 360}, 95%, 60%, 0.32)`);
    aura.addColorStop(1, 'rgba(11, 7, 22, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(ballPt.x, ballPt.y, auraRadius, 0, Math.PI * 2);
    ctx.fill();

    const sphereGrad = ctx.createRadialGradient(
      ballPt.x - baseRadius * 0.25,
      ballPt.y - baseRadius * 0.25,
      baseRadius * 0.1,
      ballPt.x,
      ballPt.y,
      baseRadius
    );
    sphereGrad.addColorStop(0, `hsla(${(activeHue + 40) % 360}, 100%, 75%, 0.95)`);
    sphereGrad.addColorStop(0.65, `hsla(${activeHue}, 92%, 55%, 0.92)`);
    sphereGrad.addColorStop(1, '#200f45');

    ctx.save();
    ctx.translate(ballPt.x, ballPt.y);
    const tilt = Math.max(-0.22, Math.min(0.22, state.ballVx * 0.08));
    ctx.rotate(tilt);

    ctx.fillStyle = sphereGrad;
    ctx.strokeStyle = 'rgba(244, 241, 255, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, baseRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const emojiSize = Math.round(baseRadius * 1.48);
    ctx.font = `${emojiSize}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(getHeroEmoji(state.combo), 0, 1);
    ctx.restore();
  }
}
