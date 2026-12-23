// render-karts.js — drawing the karts and everything that moves with
// them: rear-view kart sprites in eight liveries, drift flames and
// wheel sparks, slipstream streaks, shield bubbles, magnet rings,
// spin-outs, item boxes, coins and oil slicks. All vector shapes on
// Canvas 2D; no image assets anywhere.

function roundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function ellipse(ctx, x, y, rx, ry) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Draw one kart from behind, centred at (x, y) on the road surface
 * with the given pixel width. `time` animates flames and the bubble.
 */
export function drawKart(ctx, x, y, w, racer, time) {
  const h = w * 0.74;
  ctx.save();
  ctx.translate(x, y);

  // Ground shadow first, unrotated, so spins still read as grounded.
  ctx.fillStyle = "rgba(30,10,40,0.38)";
  ellipse(ctx, 0, -h * 0.015, w * 0.52, h * 0.1);

  // Lean into steering/drifting; a spin-out rotates the whole kart
  // exactly once (physics.js drives spinAngle from 0 to 2π).
  const lean = racer.steerVisual * 0.05 +
    (racer.drifting ? racer.driftDir * 0.13 : 0);
  ctx.rotate(lean + (racer.spinT > 0 ? racer.spinAngle : 0));
  ctx.translate(0, -h * 0.42);
  const u = w / 100; // design units: the kart is 100 wide, 74 tall

  // Boost flames behind the exhausts, blue tier then orange tier.
  if (racer.boostT > 0) drawBoostFlames(ctx, u, racer.boostTier, time);
  if (racer.drifting && racer.driftTier > 0) {
    drawBoostFlames(ctx, u, racer.driftTier, time, 0.55);
  }
  // Drift sparks spit from the loaded rear tyre, coloured by the
  // tier being banked — the charge is readable from behind.
  if (racer.drifting) drawDriftSparks(ctx, u, racer, time);
  // Slipstream streaks hug the kart while it sits in the pocket.
  if (racer.drafting) drawDraftStreaks(ctx, u, time, racer.id);
  // Magnet ring: a dashed gold orbit while coins are being pulled in.
  if (racer.magnetT > 0) drawMagnetRing(ctx, u, time);

  // Rear tyres, chunky with pale hubs.
  for (const side of [-1, 1]) {
    ctx.fillStyle = "#23202b";
    roundedRect(ctx, side * 47 * u - (side > 0 ? 0 : 21 * u),
      8 * u, 21 * u, 30 * u, 7 * u);
    ctx.fill();
    ctx.fillStyle = "#3c3748";
    roundedRect(ctx, side * 47 * u - (side > 0 ? -2 * u : 19 * u),
      11 * u, 17 * u, 24 * u, 6 * u);
    ctx.fill();
    ctx.fillStyle = "#cfd6e4";
    ellipse(ctx, side * 36.5 * u, 23 * u, 5.2 * u, 6.4 * u);
    ctx.fillStyle = racer.body;
    ellipse(ctx, side * 36.5 * u, 23 * u, 2.6 * u, 3.2 * u);
  }
  // Front tyres peeking out ahead of the bodywork.
  for (const side of [-1, 1]) {
    ctx.fillStyle = "#2b2735";
    roundedRect(ctx, side * 35 * u - (side > 0 ? 0 : 13 * u),
      -6 * u, 13 * u, 19 * u, 5 * u);
    ctx.fill();
  }

  // Main body shell with a darker lower band and centre stripe.
  ctx.fillStyle = racer.body;
  ctx.beginPath();
  ctx.moveTo(-34 * u, 34 * u);
  ctx.quadraticCurveTo(-38 * u, 6 * u, -27 * u, -8 * u);
  ctx.quadraticCurveTo(0, -16 * u, 27 * u, -8 * u);
  ctx.quadraticCurveTo(38 * u, 6 * u, 34 * u, 34 * u);
  ctx.quadraticCurveTo(0, 41 * u, -34 * u, 34 * u);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "rgba(0,0,0,0.22)";
  ctx.beginPath();
  ctx.moveTo(-34 * u, 34 * u);
  ctx.quadraticCurveTo(0, 41 * u, 34 * u, 34 * u);
  ctx.quadraticCurveTo(33 * u, 22 * u, 30 * u, 18 * u);
  ctx.lineTo(-30 * u, 18 * u);
  ctx.quadraticCurveTo(-33 * u, 22 * u, -34 * u, 34 * u);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = racer.accent;
  roundedRect(ctx, -6.5 * u, -13 * u, 13 * u, 47 * u, 6 * u);
  ctx.fill();
  // Number roundel on the back.
  ctx.fillStyle = "#fff7ea";
  ellipse(ctx, 0, 24 * u, 9.5 * u, 9.5 * u);
  ctx.fillStyle = "#33122e";
  ctx.font = `900 ${13 * u}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(racer.gridSlot + 1), 0, 24.5 * u);

  // Rear wing on two struts.
  ctx.fillStyle = "#2b2735";
  ctx.fillRect(-24 * u, -16 * u, 5 * u, 14 * u);
  ctx.fillRect(19 * u, -16 * u, 5 * u, 14 * u);
  ctx.fillStyle = racer.body;
  roundedRect(ctx, -40 * u, -24 * u, 80 * u, 13 * u, 6 * u);
  ctx.fill();
  ctx.fillStyle = "rgba(0,0,0,0.25)";
  roundedRect(ctx, -40 * u, -16 * u, 80 * u, 5 * u, 2 * u);
  ctx.fill();
  ctx.fillStyle = racer.accent;
  roundedRect(ctx, -40 * u, -24 * u, 80 * u, 4.5 * u, 2 * u);
  ctx.fill();
  for (const side of [-1, 1]) { // wing endplates
    ctx.fillStyle = racer.body;
    roundedRect(ctx, side * 40 * u - (side > 0 ? 4 * u : 0),
      -29 * u, 4 * u, 19 * u, 2 * u);
    ctx.fill();
  }

  // Exhaust pipes.
  for (const side of [-1, 1]) {
    ctx.fillStyle = "#8d93a5";
    roundedRect(ctx, side * 17 * u - 4 * u, 33 * u, 8 * u, 7 * u, 3 * u);
    ctx.fill();
    ctx.fillStyle = "#3c3748";
    ellipse(ctx, side * 17 * u, 39.5 * u, 3.2 * u, 2 * u);
  }

  // Driver: suit shoulders, arms to the wheel, striped helmet.
  ctx.fillStyle = racer.suit;
  ctx.beginPath();
  ctx.moveTo(-19 * u, -6 * u);
  ctx.quadraticCurveTo(-20 * u, -24 * u, -10 * u, -28 * u);
  ctx.lineTo(10 * u, -28 * u);
  ctx.quadraticCurveTo(20 * u, -24 * u, 19 * u, -6 * u);
  ctx.quadraticCurveTo(0, -1 * u, -19 * u, -6 * u);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = racer.accent;
  roundedRect(ctx, -5 * u, -27 * u, 10 * u, 24 * u, 5 * u);
  ctx.fill();
  ctx.strokeStyle = racer.suit;
  ctx.lineWidth = 7.5 * u;
  ctx.lineCap = "round";
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 15 * u, -20 * u);
    ctx.quadraticCurveTo(side * 24 * u, -14 * u, side * 17 * u, -7 * u);
    ctx.stroke();
  }
  // Helmet with a centre stripe and dark visor band.
  ctx.fillStyle = racer.helmet;
  ellipse(ctx, 0, -37 * u, 13 * u, 12.5 * u);
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0, -37 * u, 13 * u, 12.5 * u, 0, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = racer.body;
  ctx.fillRect(-4.5 * u, -54 * u, 9 * u, 32 * u);
  ctx.fillStyle = "rgba(20,16,34,0.85)";
  ctx.fillRect(-15 * u, -33 * u, 30 * u, 5.5 * u);
  ctx.fillStyle = "rgba(255,255,255,0.5)";
  ellipse(ctx, -6 * u, -46 * u, 4.5 * u, 3 * u);
  ctx.restore();

  // Shield bubble over everything; it flickers as it runs out so the
  // driver knows the protection is about to drop.
  if (racer.shieldT > 0) {
    if (racer.shieldT < 1.6 && Math.sin(time * 18) > 0.35) {
      ctx.restore();
      drawNameTag(ctx, x, y, w, h, racer);
      return;
    }
    const pulse = 1 + Math.sin(time * 6 + racer.id) * 0.02;
    ctx.fillStyle = "rgba(79,195,247,0.2)";
    ellipse(ctx, 0, -8 * u, 56 * u * pulse, 52 * u * pulse);
    ctx.strokeStyle = "rgba(140,220,255,0.9)";
    ctx.lineWidth = 2.6 * u;
    ctx.beginPath();
    ctx.ellipse(0, -8 * u, 56 * u * pulse, 52 * u * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 3.4 * u;
    ctx.beginPath();
    ctx.ellipse(0, -8 * u, 50 * u * pulse, 46 * u * pulse, 0,
      Math.PI * 1.08, Math.PI * 1.42);
    ctx.stroke();
  }
  ctx.restore();
  drawNameTag(ctx, x, y, w, h, racer);
}

/** Name tag for rivals once they are big enough to read, with the
 *  live position so a screenshot tells the race story at a glance. */
function drawNameTag(ctx, x, y, w, h, racer) {
  if (racer.isPlayer || w <= 175) return;
  ctx.save();
  ctx.font = `800 ${Math.max(11, w * 0.085)}px system-ui, sans-serif`;
  const label = `${racer.position} ${racer.name}`;
  const tw = ctx.measureText(label).width;
  const tagY = y - h * 1.06;
  ctx.fillStyle = "rgba(38,18,48,0.62)";
  roundedRect(ctx, x - tw / 2 - 7, tagY - 11, tw + 14, 20, 10);
  ctx.fill();
  ctx.fillStyle = racer.body;
  ellipse(ctx, x - tw / 2 - 0, tagY - 1, 4, 4);
  ctx.fillStyle = "#fff7ea";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(label, x - tw / 2 + 7, tagY);
  ctx.restore();
}

/** Layered exhaust flames; tier 1 is blue, tier 2 is orange. */
function drawBoostFlames(ctx, u, tier, time, strength = 1) {
  const flicker = 0.82 + Math.sin(time * 47) * 0.18 +
    Math.sin(time * 31 + 2) * 0.1;
  const length = (tier >= 2 ? 34 : 24) * u * flicker * strength;
  const layers = tier >= 2
    ? ["rgba(255,107,53,0.85)", "rgba(255,183,3,0.95)", "rgba(255,247,234,0.95)"]
    : ["rgba(64,156,255,0.85)", "rgba(120,220,255,0.95)", "rgba(255,255,255,0.95)"];
  for (const side of [-1, 1]) {
    const ex = side * 17 * u, ey = 38 * u;
    layers.forEach((color, i) => {
      const shrink = 1 - i * 0.3;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(ex - 7.5 * u * shrink, ey);
      ctx.quadraticCurveTo(ex - 3 * u * shrink, ey + length * 0.55 * shrink,
        ex, ey + length * shrink);
      ctx.quadraticCurveTo(ex + 3 * u * shrink, ey + length * 0.55 * shrink,
        ex + 7.5 * u * shrink, ey);
      ctx.closePath();
      ctx.fill();
    });
  }
}

/** Sparks from the loaded rear tyre while drifting, tier-coloured. */
function drawDriftSparks(ctx, u, racer, time) {
  const colors = ["rgba(220,215,235,0.9)", "rgba(120,220,255,0.95)",
    "rgba(255,170,60,0.95)"];
  ctx.fillStyle = colors[Math.min(2, racer.driftTier)];
  const side = racer.driftDir >= 0 ? 1 : -1;
  for (let i = 0; i < 9; i++) {
    // Deterministic pseudo-random spray, reseeded every frame slice.
    const seed = Math.sin(i * 127.1 + Math.floor(time * 24) * 311.7) * 43758.5;
    const frac = seed - Math.floor(seed);
    const seed2 = Math.sin(i * 269.5 + Math.floor(time * 24) * 183.3) * 28001.8;
    const frac2 = seed2 - Math.floor(seed2);
    const sx = side * (40 + frac * 26) * u;
    const sy = (34 - frac2 * 16) * u;
    const r = (1.1 + frac2 * 1.8) * u;
    ellipse(ctx, sx, sy, r * 1.7, r * 0.7);
  }
}

/** Wind streaks wrapping a kart that is drafting in the pocket. */
function drawDraftStreaks(ctx, u, time, id) {
  ctx.strokeStyle = "rgba(210,240,255,0.55)";
  ctx.lineCap = "round";
  for (let i = 0; i < 6; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const lane = Math.floor(i / 2);
    const phase = (time * 2.6 + i * 0.37 + id * 0.13) % 1;
    const y = (-34 + phase * 78) * u;
    const x = side * (52 + lane * 9) * u;
    ctx.lineWidth = (2.6 - lane * 0.6) * u;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + side * 7 * u, y + 16 * u, x, y + 30 * u);
    ctx.stroke();
  }
}

/** Dashed gold orbit shown while the coin magnet is active. */
function drawMagnetRing(ctx, u, time) {
  ctx.save();
  ctx.strokeStyle = "rgba(255,201,60,0.8)";
  ctx.lineWidth = 2.4 * u;
  ctx.setLineDash([7 * u, 6 * u]);
  ctx.lineDashOffset = -time * 46 * u;
  ctx.beginPath();
  ctx.ellipse(0, -6 * u, 62 * u, 50 * u, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/** A glowing item box: glassy cube, spinning question star inside. */
export function drawItemBox(ctx, x, y, size, time, phase) {
  const bob = Math.sin(time * 3.2 + phase) * size * 0.07;
  const cy = y - size * 0.62 + bob;
  ctx.save();
  ctx.translate(x, cy);
  // Halo and ground glow.
  const halo = ctx.createRadialGradient(0, 0, size * 0.1, 0, 0, size * 0.95);
  halo.addColorStop(0, "rgba(255,214,120,0.5)");
  halo.addColorStop(1, "rgba(255,214,120,0)");
  ctx.fillStyle = halo;
  ellipse(ctx, 0, 0, size * 0.95, size * 0.95);
  ctx.fillStyle = "rgba(255,190,80,0.35)";
  ellipse(ctx, 0, size * 0.62 - bob, size * 0.42, size * 0.1);
  // Cube faces (simple isometric-ish front + top + side).
  const s = size * 0.34;
  const squash = 0.72 + Math.abs(Math.cos(time * 2.4 + phase)) * 0.28;
  ctx.scale(squash, 1);
  ctx.fillStyle = "rgba(255,170,60,0.92)";
  roundedRect(ctx, -s, -s, s * 2, s * 2, s * 0.28);
  ctx.fill();
  ctx.fillStyle = "rgba(255,224,150,0.95)";
  ctx.beginPath();
  ctx.moveTo(-s, -s + s * 0.28);
  ctx.lineTo(-s * 0.55, -s * 1.42);
  ctx.lineTo(s * 1.45, -s * 1.42);
  ctx.lineTo(s, -s + s * 0.28);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "rgba(214,110,30,0.95)";
  ctx.beginPath();
  ctx.moveTo(s, -s + s * 0.28);
  ctx.lineTo(s * 1.45, -s * 1.42);
  ctx.lineTo(s * 1.45, s * 0.58);
  ctx.lineTo(s, s);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "rgba(255,247,234,0.95)";
  ctx.lineWidth = size * 0.035;
  roundedRect(ctx, -s, -s, s * 2, s * 2, s * 0.28);
  ctx.stroke();
  // Question mark.
  ctx.fillStyle = "#fff7ea";
  ctx.font = `900 ${size * 0.52}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("?", 0, size * 0.02);
  ctx.restore();
}

/** A spinning gold coin. */
export function drawCoin(ctx, x, y, size, time, phase) {
  const bob = Math.sin(time * 3.6 + phase) * size * 0.08;
  const cy = y - size * 0.5 + bob;
  const squash = Math.abs(Math.cos(time * 3.4 + phase)) * 0.82 + 0.18;
  ctx.save();
  ctx.translate(x, cy);
  ctx.fillStyle = "rgba(255,200,60,0.3)";
  ellipse(ctx, 0, size * 0.5 - bob, size * 0.34, size * 0.08);
  ctx.scale(squash, 1);
  const grad = ctx.createRadialGradient(
    -size * 0.12, -size * 0.14, size * 0.05, 0, 0, size * 0.42);
  grad.addColorStop(0, "#fff3b0");
  grad.addColorStop(0.55, "#ffc93c");
  grad.addColorStop(1, "#d98a00");
  ctx.fillStyle = grad;
  ellipse(ctx, 0, 0, size * 0.4, size * 0.42);
  ctx.strokeStyle = "#ffe9a3";
  ctx.lineWidth = size * 0.05;
  ctx.beginPath();
  ctx.ellipse(0, 0, size * 0.3, size * 0.32, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "#b96f00";
  ctx.font = `900 ${size * 0.42}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("S", 0, size * 0.02);
  ctx.restore();
}

/** A glossy oil slick lying on the asphalt. */
export function drawOilSlick(ctx, x, y, w, time, phase) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = "rgba(43,32,74,0.92)";
  ctx.beginPath();
  ctx.ellipse(0, 0, w * 0.5, w * 0.17, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(96,72,160,0.75)";
  ctx.beginPath();
  ctx.ellipse(-w * 0.14, -w * 0.035, w * 0.3, w * 0.1, -0.12, 0, Math.PI * 2);
  ctx.fill();
  const sheen = 0.35 + Math.sin(time * 2.6 + phase) * 0.18;
  ctx.fillStyle = `rgba(190,170,255,${sheen})`;
  ctx.beginPath();
  ctx.ellipse(-w * 0.2, -w * 0.06, w * 0.16, w * 0.045, -0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(255,180,120,0.5)";
  ctx.beginPath();
  ctx.ellipse(w * 0.18, w * 0.03, w * 0.12, w * 0.035, 0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Screen-space particle pool: drift smoke, boost sparks, sand spray,
 * coin sparkles and confetti. main.js spawns at kart screen positions.
 */
export function createParticles() {
  const pool = [];
  return {
    spawn(x, y, options = {}) {
      const count = options.count ?? 6;
      for (let i = 0; i < count; i++) {
        if (pool.length > 420) pool.shift();
        const angle = (options.angle ?? -Math.PI / 2) +
          (Math.random() - 0.5) * (options.spread ?? 1.2);
        const speed = (options.speed ?? 120) * (0.4 + Math.random() * 0.9);
        pool.push({
          x, y,
          vx: Math.cos(angle) * speed + (options.vx ?? 0),
          vy: Math.sin(angle) * speed + (options.vy ?? 0),
          life: 0,
          maxLife: (options.life ?? 0.7) * (0.6 + Math.random() * 0.8),
          size: (options.size ?? 9) * (0.6 + Math.random() * 0.9),
          color: options.color ?? "rgba(255,247,234,0.8)",
          gravity: options.gravity ?? -60,
          grow: options.grow ?? 14,
        });
      }
    },
    update(dt) {
      for (let i = pool.length - 1; i >= 0; i--) {
        const p = pool[i];
        p.life += dt;
        if (p.life >= p.maxLife) { pool.splice(i, 1); continue; }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += p.gravity * dt;
        p.size += p.grow * dt;
      }
    },
    draw(ctx) {
      for (const p of pool) {
        const fade = 1 - p.life / p.maxLife;
        ctx.globalAlpha = Math.max(0, fade) * 0.85;
        ctx.fillStyle = p.color;
        const radius = Math.max(0.6, p.size);
        ellipse(ctx, p.x, p.y, radius, radius * 0.82);
      }
      ctx.globalAlpha = 1;
    },
    get count() { return pool.length; },
  };
}
