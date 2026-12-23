// render-road.js — the pseudo-3D world renderer.
//
// Segments are projected back-to-front with the classic racer model:
// each segment's curve bends the road sideways, heights make hills,
// red/white rumble strips mark the edges, and sunset fog swallows
// the distance. Scenery, pickups, oil and rival karts are drawn in
// the same pass so hills correctly hide what is behind them. The
// camera pulls back for the starting grid, then settles behind the
// player's kart (game.cameraBlend, 0 = grid, 1 = race).

import {
  CAMERA_DEPTH, CAMERA_HEIGHT, DRAW_DISTANCE, PLAYER_Z, ROAD_WIDTH,
  SEGMENT_LENGTH,
} from "./track.js";
import { drawCoin, drawItemBox, drawKart, drawOilSlick } from "./render-karts.js";

const KART_WIDTH_FACTOR = 0.34; // kart width as a share of half the road
const FOG_COLOR = "255,166,110";

const COLORS = {
  grassLight: "#6fae5e", grassDark: "#639e56",
  sandLight: "#ecca8d", sandDark: "#e2bf7d",
  waterLight: "#3387bd", waterDark: "#2d7aab",
  rumbleLight: "#fff7ea", rumbleDark: "#e63946",
  roadLight: "#5d5769", roadDark: "#544e60",
  lane: "#ffd166",
};

const lerp = (a, b, t) => a + (b - a) * t;

/** Project a world point to screen space for the given camera. */
function project(cam, worldX, worldY, worldZ, width, height) {
  const camZ = worldZ - cam.z;
  const scale = CAMERA_DEPTH / Math.max(camZ, 1);
  return {
    scale,
    x: width / 2 + scale * (worldX - cam.x) * (width / 2),
    y: height / 2 - scale * (worldY - cam.y) * (height / 2),
    w: scale * ROAD_WIDTH * (width / 2),
  };
}

function polygon(ctx, x1, y1, x2, y2, x3, y3, x4, y4, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x3, y3);
  ctx.lineTo(x4, y4);
  ctx.closePath();
  ctx.fill();
}

/**
 * Render one frame. Returns screen positions of the karts so main.js
 * can spawn particles (drift smoke, sand spray) in the right place.
 */
export function renderWorld(ctx, game, width, height, dt) {
  const { track, player } = game;
  const segments = track.segments;
  const total = segments.length;

  // --- Camera: blend between the wide grid shot and the race chase. ---
  const blend = game.cameraBlend;
  const playerSegY = roadHeightAt(track, player.totalDist);
  const raceCam = {
    x: player.offset * ROAD_WIDTH,
    y: CAMERA_HEIGHT * 1.1 + playerSegY,
    z: player.totalDist - PLAYER_Z * 1.62,
  };
  const gridCam = {
    x: 0,
    y: CAMERA_HEIGHT * 1.82 + playerSegY,
    z: player.totalDist - PLAYER_Z * 2.72,
  };
  const cam = {
    x: lerp(gridCam.x, raceCam.x, blend),
    y: lerp(gridCam.y, raceCam.y, blend),
    z: lerp(gridCam.z, raceCam.z, blend),
  };
  // A whisper of shake at boost speed sells the velocity.
  if (player.boostT > 0 && blend > 0.9) {
    cam.y += Math.sin(game.time * 61) * 6;
  }

  const baseIndexAbs = Math.floor(cam.z / SEGMENT_LENGTH);
  const baseSegment = segments[mod(baseIndexAbs, total)];
  const basePercent = (cam.z - baseIndexAbs * SEGMENT_LENGTH) / SEGMENT_LENGTH;

  // Parallax sky layers drift against the bends.
  const speedPercent = player.speed / (SEGMENT_LENGTH * 62);
  game.skyOffset = (game.skyOffset ?? 0) -
    baseSegment.curve * speedPercent * dt * 0.55;
  game.hillOffset = (game.hillOffset ?? 0) -
    baseSegment.curve * speedPercent * dt * 0.22;

  drawSky(ctx, game, width, height);

  // --- Road pass, near to far, tracking the hill silhouette (maxy). ---
  let maxy = height;
  let x = 0;
  let dx = -(baseSegment.curve * basePercent);
  const drawn = [];
  for (let n = 0; n < DRAW_DISTANCE; n++) {
    const absIndex = baseIndexAbs + n;
    const seg = segments[mod(absIndex, total)];
    const z1 = absIndex * SEGMENT_LENGTH;
    const p1 = project(cam, x, seg.y1, z1, width, height);
    const p2 = project(cam, x + dx, seg.y2, z1 + SEGMENT_LENGTH, width, height);
    x += dx;
    dx += seg.curve;
    seg.screen = { p1, p2, clip: maxy, n };
    seg.visible = false;
    if (z1 + SEGMENT_LENGTH <= cam.z || p2.y >= p1.y || p2.y >= maxy) {
      continue;
    }
    seg.visible = true;
    drawn.push(seg);
    const fog = Math.min(1, Math.pow(n / DRAW_DISTANCE, 1.7) * 1.15);
    seg.screen.fog = fog;
    drawSegment(ctx, seg, width, height);
    maxy = p1.y;
  }

  // --- Sprite pass, far to near so nearer things paint over. ---
  const kartsBySegment = new Map();
  for (const racer of game.racers) {
    const n = Math.floor((racer.totalDist - cam.z) / SEGMENT_LENGTH);
    if (n < 0 || n >= DRAW_DISTANCE) continue;
    if (!kartsBySegment.has(n)) kartsBySegment.set(n, []);
    kartsBySegment.get(n).push(racer);
  }
  const kartScreens = new Map();
  for (let n = DRAW_DISTANCE - 1; n >= 0; n--) {
    const seg = segments[mod(baseIndexAbs + n, total)];
    if (!seg.visible || !seg.screen || seg.screen.n !== n) continue;
    const { p1, clip, fog } = seg.screen;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, clip);
    ctx.clip();
    if (fog > 0.02) ctx.globalAlpha = 1 - fog * 0.45;

    for (const sprite of seg.sprites) {
      drawScenery(ctx, sprite, seg, width, game);
    }
    if (n < 115) {
      for (const box of track.itemBoxes) {
        if (box.active && box.segIndex === seg.index) {
          const bx = p1.x + p1.scale * box.offset * ROAD_WIDTH * (width / 2);
          drawItemBox(ctx, bx, p1.y, p1.w * 0.34, game.time, box.spinPhase);
        }
      }
      for (const coin of track.coins) {
        if (coin.active && coin.segIndex === seg.index) {
          const cx = p1.x + p1.scale * coin.offset * ROAD_WIDTH * (width / 2);
          drawCoin(ctx, cx, p1.y, p1.w * 0.2, game.time, coin.spinPhase);
        }
      }
      for (const slick of game.oilSlicks) {
        const slickN = Math.floor((slick.totalDist - cam.z) / SEGMENT_LENGTH);
        if (slickN === n) {
          const sx = p1.x + p1.scale * slick.offset * ROAD_WIDTH * (width / 2);
          drawOilSlick(ctx, sx, p1.y, p1.w * 0.62, game.time, slick.ownerId * 2);
        }
      }
    }
    const karts = kartsBySegment.get(n);
    if (karts) {
      // Within a segment, draw the farther kart first.
      karts.sort((a, b) => a.totalDist - b.totalDist);
      for (const racer of karts) {
        const percent = mod(racer.totalDist, SEGMENT_LENGTH) / SEGMENT_LENGTH;
        const scale = lerp(seg.screen.p1.scale, seg.screen.p2.scale, percent);
        const roadX = lerp(seg.screen.p1.x, seg.screen.p2.x, percent);
        const roadY = lerp(seg.screen.p1.y, seg.screen.p2.y, percent);
        const kartX = roadX + scale * racer.offset * ROAD_WIDTH * (width / 2);
        const bounce = racer.offroad && racer.speed > 3000
          ? Math.sin(game.time * 34 + racer.bouncePhase) * scale * 9000
          : Math.sin(game.time * 9 + racer.bouncePhase) * scale * 1600 *
            (racer.speed / (SEGMENT_LENGTH * 62));
        const kartW = scale * ROAD_WIDTH * (width / 2) * KART_WIDTH_FACTOR;
        drawKart(ctx, kartX, roadY + bounce, kartW, racer, game.time);
        kartScreens.set(racer.id, { x: kartX, y: roadY, w: kartW });
      }
    }
    ctx.restore();
  }

  // Speed lines sell velocity: full strength on boost, a whisper at
  // flat-out pace or while drafting in the pocket.
  if (blend > 0.9 && player.boostT > 0) {
    drawSpeedLines(ctx, game, width, height, 1);
  } else if (blend > 0.9 && (player.drafting ||
      player.speed > SEGMENT_LENGTH * 62 * 0.97)) {
    drawSpeedLines(ctx, game, width, height, 0.45);
  }
  drawVignette(ctx, width, height);
  return { kartScreens, playerScreen: kartScreens.get(player.id) ?? null };
}

const mod = (a, n) => ((a % n) + n) % n;

/** Interpolated road height at an absolute distance. */
export function roadHeightAt(track, totalDist) {
  const segments = track.segments;
  const index = Math.floor(totalDist / SEGMENT_LENGTH);
  const seg = segments[mod(index, segments.length)];
  const percent = mod(totalDist, SEGMENT_LENGTH) / SEGMENT_LENGTH;
  return lerp(seg.y1, seg.y2, percent);
}

/** One road segment: ground, rumble, asphalt, markings, fog. */
function drawSegment(ctx, seg, width, height) {
  const { p1, p2, fog } = seg.screen;
  const light = seg.band === "light";
  const ground = seg.bridge
    ? (light ? COLORS.waterLight : COLORS.waterDark)
    : (light ? COLORS.grassLight : COLORS.grassDark);
  ctx.fillStyle = ground;
  ctx.fillRect(0, p2.y, width, p1.y - p2.y);

  // Beach sand shoulder on the shortcut side of the hairpin.
  if (seg.shortcut) {
    polygon(ctx,
      p1.x + p1.w * 1.0, p1.y, p1.x + p1.w * 2.3, p1.y,
      p2.x + p2.w * 2.3, p2.y, p2.x + p2.w * 1.0, p2.y,
      light ? COLORS.sandLight : COLORS.sandDark);
    // Tyre tracks through the sand.
    polygon(ctx,
      p1.x + p1.w * 1.42, p1.y, p1.x + p1.w * 1.58, p1.y,
      p2.x + p2.w * 1.58, p2.y, p2.x + p2.w * 1.42, p2.y,
      "rgba(160,120,70,0.55)");
  }

  const rumbleW1 = p1.w * 0.16, rumbleW2 = p2.w * 0.16;
  const rumble = light ? COLORS.rumbleLight : COLORS.rumbleDark;
  polygon(ctx, p1.x - p1.w - rumbleW1, p1.y, p1.x - p1.w, p1.y,
    p2.x - p2.w, p2.y, p2.x - p2.w - rumbleW2, p2.y, rumble);
  polygon(ctx, p1.x + p1.w + rumbleW1, p1.y, p1.x + p1.w, p1.y,
    p2.x + p2.w, p2.y, p2.x + p2.w + rumbleW2, p2.y, rumble);

  polygon(ctx, p1.x - p1.w, p1.y, p1.x + p1.w, p1.y,
    p2.x + p2.w, p2.y, p2.x - p2.w, p2.y,
    light ? COLORS.roadLight : COLORS.roadDark);

  if (seg.startLine) {
    drawStartLine(ctx, seg);
  } else if (light) {
    // Centre dashes on light bands only, like painted lane marks.
    const laneW1 = p1.w * 0.022, laneW2 = p2.w * 0.022;
    polygon(ctx, p1.x - laneW1, p1.y, p1.x + laneW1, p1.y,
      p2.x + laneW2, p2.y, p2.x - laneW2, p2.y, COLORS.lane);
    for (const side of [-0.5, 0.5]) {
      polygon(ctx,
        p1.x + p1.w * side - laneW1 * 0.7, p1.y,
        p1.x + p1.w * side + laneW1 * 0.7, p1.y,
        p2.x + p2.w * side + laneW2 * 0.7, p2.y,
        p2.x + p2.w * side - laneW2 * 0.7, p2.y,
        "rgba(255,247,234,0.5)");
    }
  }

  if (seg.bridge) {
    // Causeway rails: pale posts and a top bar each side.
    for (const side of [-1, 1]) {
      polygon(ctx,
        p1.x + side * p1.w * 1.14, p1.y - p1.w * 0.09,
        p1.x + side * p1.w * 1.2, p1.y - p1.w * 0.09,
        p2.x + side * p2.w * 1.2, p2.y - p2.w * 0.09,
        p2.x + side * p2.w * 1.14, p2.y - p2.w * 0.09,
        "#fff7ea");
      if (seg.index % 3 === 0) {
        polygon(ctx,
          p1.x + side * p1.w * 1.15, p1.y,
          p1.x + side * p1.w * 1.19, p1.y,
          p2.x + side * p2.w * 1.19, p2.y - p2.w * 0.09,
          p2.x + side * p2.w * 1.15, p2.y - p2.w * 0.09,
          "#e8ddcb");
      }
    }
  }

  if (fog > 0.01) {
    ctx.fillStyle = `rgba(${FOG_COLOR},${(fog * 0.82).toFixed(3)})`;
    ctx.fillRect(0, p2.y, width, p1.y - p2.y);
  }
}

/** Chequered start/finish paint across the asphalt. */
function drawStartLine(ctx, seg) {
  const { p1, p2 } = seg.screen;
  const cols = 10;
  for (let c = 0; c < cols; c++) {
    const t0 = -1 + (c / cols) * 2;
    const t1 = -1 + ((c + 1) / cols) * 2;
    const dark = (c + seg.index) % 2 === 0;
    polygon(ctx,
      p1.x + p1.w * t0, p1.y, p1.x + p1.w * t1, p1.y,
      p2.x + p2.w * t1, p2.y, p2.x + p2.w * t0, p2.y,
      dark ? "#2b2735" : "#fff7ea");
  }
}

/** Sunset sky: gradient, sun, clouds, headland and sea. */
function drawSky(ctx, game, width, height) {
  const horizon = height * 0.5;
  const sky = ctx.createLinearGradient(0, 0, 0, horizon * 1.15);
  sky.addColorStop(0, "#35245e");
  sky.addColorStop(0.38, "#8e3a6d");
  sky.addColorStop(0.68, "#e65c5c");
  sky.addColorStop(0.9, "#ff9e57");
  sky.addColorStop(1, "#ffd166");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, horizon + 2);

  // Sea below the horizon (the road covers most of it).
  const sea = ctx.createLinearGradient(0, horizon, 0, height);
  sea.addColorStop(0, "#e8845f");
  sea.addColorStop(0.25, "#7a5a8e");
  sea.addColorStop(1, "#3c3a6e");
  ctx.fillStyle = sea;
  ctx.fillRect(0, horizon, width, height - horizon);

  // The sun, low over the water, drifting with the bends.
  const sunX = width * 0.5 + ((game.skyOffset ?? 0) % 1.6) * width * 0.42;
  const sunY = horizon - height * 0.055;
  const glow = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, height * 0.42);
  glow.addColorStop(0, "rgba(255,220,140,0.85)");
  glow.addColorStop(0.35, "rgba(255,160,90,0.38)");
  glow.addColorStop(1, "rgba(255,140,90,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, horizon + 4);
  ctx.fillStyle = "#ffe9b0";
  ctx.beginPath();
  ctx.arc(sunX, sunY, height * 0.088, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ffd166";
  ctx.beginPath();
  ctx.arc(sunX, sunY, height * 0.074, 0, Math.PI * 2);
  ctx.fill();
  // Sun glitter path on the sea.
  ctx.fillStyle = "rgba(255,205,120,0.5)";
  for (let i = 0; i < 26; i++) {
    const y = horizon + 4 + i * i * 0.32;
    if (y > height) break;
    const wobble = Math.sin(i * 12.9898) * 26;
    const w = 14 + i * 5.5;
    ctx.fillRect(sunX - w / 2 + wobble, y, w, 2.4);
  }

  // Cloud bands, two parallax layers of soft capsules.
  drawCloudLayer(ctx, game.skyOffset ?? 0, width, height, 0.1, "rgba(255,170,140,0.34)", 5);
  drawCloudLayer(ctx, (game.skyOffset ?? 0) * 0.55 + 0.37, width, height, 0.24, "rgba(255,205,160,0.45)", 4);

  // Gulls riding the evening air, drifting against the bends.
  drawGulls(ctx, game, width, height);

  // Headland silhouette with the far lighthouse blink.
  const hillShift = ((game.hillOffset ?? 0) % 1) * width;
  ctx.fillStyle = "#5b3260";
  ctx.beginPath();
  ctx.moveTo(0, horizon + 2);
  for (let px = 0; px <= width; px += 32) {
    const t = (px + hillShift * 0.4) / width;
    const y = horizon - Math.max(0,
      Math.sin(t * 9.2) * 26 + Math.sin(t * 23.7 + 1.4) * 12 + 16);
    ctx.lineTo(px, y);
  }
  ctx.lineTo(width, horizon + 2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "rgba(255,230,170,0.9)";
  const blink = Math.sin(game.time * 2.2) > 0.55 ? 3.2 : 1.4;
  ctx.beginPath();
  ctx.arc(width * 0.83 - hillShift * 0.1, horizon - 44, blink, 0, Math.PI * 2);
  ctx.fill();
}

function drawCloudLayer(ctx, offset, width, height, baseY, color, count) {
  ctx.fillStyle = color;
  for (let i = 0; i < count; i++) {
    const span = width * 1.5;
    let cx = ((i / count + offset * 0.35) % 1.5) * span - width * 0.25;
    if (cx < -width * 0.3) cx += span;
    const cy = height * (baseY + (i % 3) * 0.055);
    const w = width * (0.16 + (i % 3) * 0.045);
    const h = height * 0.028;
    ctx.beginPath();
    ctx.ellipse(cx, cy, w, h, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + w * 0.45, cy + h * 0.5, w * 0.7, h * 0.8, 0, 0, Math.PI * 2);
    ctx.ellipse(cx - w * 0.5, cy + h * 0.55, w * 0.62, h * 0.75, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Radial streaks at speed; strength scales count and opacity. */
function drawSpeedLines(ctx, game, width, height, strength = 1) {
  ctx.save();
  ctx.strokeStyle = `rgba(255,247,234,${0.4 * strength})`;
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  const cx = width / 2, cy = height * 0.56;
  for (let i = 0; i < 22; i++) {
    const angle = (i / 22) * Math.PI * 2 + game.time * 0.7;
    const r0 = height * (0.42 + ((i * 37 + Math.floor(game.time * 18)) % 10) / 34);
    const r1 = r0 + height * 0.09;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * r0 * 1.5, cy + Math.sin(angle) * r0);
    ctx.lineTo(cx + Math.cos(angle) * r1 * 1.5, cy + Math.sin(angle) * r1);
    ctx.stroke();
  }
  ctx.restore();
}

/** A loose skein of gulls: two-stroke wings, slow flap, parallax drift. */
function drawGulls(ctx, game, width, height) {
  ctx.strokeStyle = "rgba(51,18,46,0.55)";
  ctx.lineCap = "round";
  for (let i = 0; i < 7; i++) {
    const drift = ((i * 0.19 + game.time * 0.008 -
      (game.skyOffset ?? 0) * 0.12) % 1.2 + 1.2) % 1.2;
    const gx = drift * width - width * 0.1;
    const gy = height * (0.13 + (i % 3) * 0.045) +
      Math.sin(game.time * 0.9 + i * 1.7) * 5;
    const flap = Math.sin(game.time * 6 + i * 2.3) * 4.5;
    const wing = 11 + (i % 3) * 3;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(gx - wing, gy + flap);
    ctx.quadraticCurveTo(gx - wing * 0.4, gy - 3, gx, gy);
    ctx.quadraticCurveTo(gx + wing * 0.4, gy - 3, gx + wing, gy + flap);
    ctx.stroke();
  }
}

function drawVignette(ctx, width, height) {
  const grad = ctx.createRadialGradient(
    width / 2, height / 2, height * 0.55,
    width / 2, height / 2, height * 1.05);
  grad.addColorStop(0, "rgba(30,8,40,0)");
  grad.addColorStop(1, "rgba(30,8,40,0.3)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);
}

// ---------------------------------------------------------------------
// Roadside scenery. Each kind has a world width; height follows from
// its own drawing. Sizes scale with the segment projection.
// ---------------------------------------------------------------------

const SCENERY_WIDTHS = {
  palm: 980, pine: 820, lamp: 300, umbrella: 720, rocks: 860,
  grandstand: 2100, lighthouse: 1250,
  "billboard-sunset": 1550, "billboard-turbo": 1550, "billboard-kart": 1550,
  "shortcut-sign": 560, "chevron-left": 620, "chevron-right": 620,
};

function drawScenery(ctx, sprite, seg, width, game) {
  const { p1 } = seg.screen;
  if (sprite.kind === "gantry") {
    drawGantry(ctx, seg, game);
    return;
  }
  const worldW = (SCENERY_WIDTHS[sprite.kind] ?? 1200) * sprite.scale;
  const destW = p1.scale * worldW * (width / 2);
  if (destW < 3) return;
  const destX = p1.x + p1.scale * sprite.offset * ROAD_WIDTH * (width / 2);
  const destY = p1.y;
  ctx.save();
  ctx.translate(destX, destY);
  const u = destW / 100;
  switch (sprite.kind) {
    case "palm": drawPalm(ctx, u, sprite.offset); break;
    case "pine": drawPine(ctx, u); break;
    case "lamp": drawLamp(ctx, u, sprite.offset); break;
    case "umbrella": drawUmbrella(ctx, u); break;
    case "rocks": drawRocks(ctx, u); break;
    case "grandstand": drawGrandstand(ctx, u, game.time); break;
    case "lighthouse": drawLighthouse(ctx, u, game.time); break;
    case "shortcut-sign": drawShortcutSign(ctx, u); break;
    case "chevron-left": drawChevron(ctx, u, -1); break;
    case "chevron-right": drawChevron(ctx, u, 1); break;
    default: drawBillboard(ctx, u, sprite.kind); break;
  }
  ctx.restore();
}

function drawPalm(ctx, u, offset) {
  const lean = (offset > 0 ? -1 : 1) * 16 * u;
  ctx.strokeStyle = "#7a5230";
  ctx.lineWidth = 7 * u;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(lean * 0.3, -52 * u, lean, -96 * u);
  ctx.stroke();
  ctx.strokeStyle = "#8a6238";
  ctx.lineWidth = 3 * u;
  for (let i = 1; i <= 4; i++) {
    const t = i / 5;
    const x = lean * t * t, y = -96 * u * t;
    ctx.beginPath();
    ctx.moveTo(x - 4 * u, y);
    ctx.lineTo(x + 4 * u, y - 3 * u);
    ctx.stroke();
  }
  // Fronds.
  ctx.strokeStyle = "#2e8b57";
  ctx.lineWidth = 7 * u;
  for (let i = 0; i < 7; i++) {
    const angle = Math.PI * (0.08 + i * 0.14);
    const fx = lean + Math.cos(angle) * 44 * u * (i < 3.5 ? -1 : 1) *
      (0.6 + Math.abs(i - 3) * 0.16);
    const fy = -96 * u - Math.sin(angle) * 26 * u + Math.abs(i - 3) * 7 * u;
    ctx.beginPath();
    ctx.moveTo(lean, -96 * u);
    ctx.quadraticCurveTo(lean + (fx - lean) * 0.6, fy - 14 * u, fx, fy + 12 * u);
    ctx.stroke();
  }
  ctx.fillStyle = "#6b4423";
  for (const dx of [-6, 5]) {
    ctx.beginPath();
    ctx.arc(lean + dx * u, -92 * u, 5 * u, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawPine(ctx, u) {
  ctx.fillStyle = "#6b4423";
  ctx.fillRect(-4 * u, -26 * u, 8 * u, 26 * u);
  const layers = [[46, -18], [38, -48], [29, -76], [19, -102]];
  ctx.fillStyle = "#2f7d4f";
  for (const [halfW, topY] of layers) {
    ctx.beginPath();
    ctx.moveTo(-halfW * u, topY * u + 34 * u);
    ctx.lineTo(0, topY * u);
    ctx.lineTo(halfW * u, topY * u + 34 * u);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = "rgba(255,180,110,0.35)";
  ctx.beginPath();
  ctx.moveTo(0, -102 * u);
  ctx.lineTo(19 * u, -68 * u);
  ctx.lineTo(0, -68 * u);
  ctx.closePath();
  ctx.fill();
}

function drawLamp(ctx, u, offset) {
  const dir = offset > 0 ? -1 : 1;
  ctx.strokeStyle = "#3c3748";
  ctx.lineWidth = 5 * u;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, -150 * u);
  ctx.quadraticCurveTo(0, -164 * u, dir * 34 * u, -164 * u);
  ctx.stroke();
  const glow = ctx.createRadialGradient(
    dir * 38 * u, -160 * u, 2, dir * 38 * u, -160 * u, 34 * u);
  glow.addColorStop(0, "rgba(255,230,160,0.95)");
  glow.addColorStop(1, "rgba(255,200,110,0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(dir * 38 * u, -160 * u, 34 * u, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fff3d6";
  ctx.beginPath();
  ctx.arc(dir * 38 * u, -160 * u, 7 * u, 0, Math.PI * 2);
  ctx.fill();
}

function drawUmbrella(ctx, u) {
  ctx.strokeStyle = "#e8ddcb";
  ctx.lineWidth = 4 * u;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(6 * u, -52 * u);
  ctx.stroke();
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = i % 2 ? "#fff7ea" : "#ff5d9e";
    ctx.beginPath();
    ctx.moveTo(6 * u, -56 * u);
    const a0 = Math.PI + (i / 6) * Math.PI;
    const a1 = Math.PI + ((i + 1) / 6) * Math.PI;
    ctx.lineTo(6 * u + Math.cos(a0) * 48 * u, -56 * u + Math.sin(a0) * 30 * u);
    ctx.lineTo(6 * u + Math.cos(a1) * 48 * u, -56 * u + Math.sin(a1) * 30 * u);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = "#ffd166";
  ctx.fillRect(-30 * u, -6 * u, 52 * u, 6 * u); // beach towel
}

function drawRocks(ctx, u) {
  const rocks = [[-26, 0, 30, 20], [4, 0, 38, 28], [30, 0, 24, 15]];
  for (const [cx, cy, w, h] of rocks) {
    ctx.fillStyle = "#7d7488";
    ctx.beginPath();
    ctx.moveTo((cx - w / 2) * u, cy * u);
    ctx.lineTo((cx - w * 0.28) * u, (cy - h) * u);
    ctx.lineTo((cx + w * 0.18) * u, (cy - h * 1.08) * u);
    ctx.lineTo((cx + w / 2) * u, cy * u);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "rgba(255,190,130,0.4)";
    ctx.beginPath();
    ctx.moveTo((cx - w * 0.28) * u, (cy - h) * u);
    ctx.lineTo((cx + w * 0.18) * u, (cy - h * 1.08) * u);
    ctx.lineTo((cx + w * 0.1) * u, (cy - h * 0.4) * u);
    ctx.closePath();
    ctx.fill();
  }
}

function drawGrandstand(ctx, u, time) {
  // Tiered stand with a dotted crowd and a striped roof.
  ctx.fillStyle = "#4a3a5e";
  ctx.fillRect(-50 * u, -58 * u, 100 * u, 58 * u);
  const crowdColors = ["#ffd166", "#ff5d9e", "#4fc3f7", "#fff7ea", "#2fbf71", "#ff6b35"];
  for (let row = 0; row < 5; row++) {
    for (let seat = 0; seat < 16; seat++) {
      const bounce = Math.sin(time * 5 + seat * 1.7 + row * 2.3) > 0.55 ? -2.4 : 0;
      ctx.fillStyle = crowdColors[(seat * 7 + row * 3) % crowdColors.length];
      ctx.beginPath();
      ctx.arc((-44 + seat * 5.9) * u, (-14 - row * 9 + bounce) * u,
        2.5 * u, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = "#e63946";
  ctx.beginPath();
  ctx.moveTo(-56 * u, -58 * u);
  ctx.lineTo(56 * u, -58 * u);
  ctx.lineTo(48 * u, -76 * u);
  ctx.lineTo(-48 * u, -76 * u);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "rgba(255,247,234,0.85)";
  for (let i = 0; i < 6; i++) {
    ctx.fillRect((-48 + i * 16) * u, -75 * u, 8 * u, 6 * u);
  }
  ctx.fillStyle = "#33122e";
  ctx.fillRect(-34 * u, -66 * u, 68 * u, 11 * u);
  ctx.fillStyle = "#ffd166";
  ctx.font = `900 ${9.5 * u}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("SUNSET GP", 0, -60.2 * u);
}

function drawLighthouse(ctx, u, time) {
  // Striped tower on the headland, lamp sweeping.
  ctx.fillStyle = "#6b5a78";
  ctx.beginPath();
  ctx.moveTo(-42 * u, 0);
  ctx.lineTo(-18 * u, -20 * u);
  ctx.lineTo(22 * u, -20 * u);
  ctx.lineTo(44 * u, 0);
  ctx.closePath();
  ctx.fill();
  for (let band = 0; band < 5; band++) {
    const y0 = -20 - band * 26;
    const wBottom = 17 - band * 1.6;
    const wTop = 17 - (band + 1) * 1.6;
    ctx.fillStyle = band % 2 ? "#e63946" : "#fff7ea";
    ctx.beginPath();
    ctx.moveTo(-wBottom * u, y0 * u);
    ctx.lineTo(wBottom * u, y0 * u);
    ctx.lineTo(wTop * u, (y0 - 26) * u);
    ctx.lineTo(-wTop * u, (y0 - 26) * u);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = "#33122e";
  ctx.fillRect(-11 * u, -162 * u, 22 * u, 14 * u);
  ctx.fillStyle = "#ffe9b0";
  ctx.fillRect(-7 * u, -159 * u, 14 * u, 9 * u);
  ctx.fillStyle = "#e63946";
  ctx.beginPath();
  ctx.moveTo(-14 * u, -162 * u);
  ctx.lineTo(0, -178 * u);
  ctx.lineTo(14 * u, -162 * u);
  ctx.closePath();
  ctx.fill();
  // Rotating beam.
  const sweep = Math.sin(time * 0.9) * 0.7;
  ctx.save();
  ctx.translate(0, -154 * u);
  ctx.rotate(sweep);
  const beam = ctx.createLinearGradient(0, 0, 190 * u, 0);
  beam.addColorStop(0, "rgba(255,233,176,0.5)");
  beam.addColorStop(1, "rgba(255,233,176,0)");
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(190 * u, -26 * u);
  ctx.lineTo(190 * u, 26 * u);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawShortcutSign(ctx, u) {
  ctx.fillStyle = "#6b4423";
  ctx.fillRect(-3 * u, -64 * u, 6 * u, 64 * u);
  ctx.fillStyle = "#e8c98a";
  ctx.strokeStyle = "#8a6238";
  ctx.lineWidth = 3 * u;
  ctx.beginPath();
  ctx.moveTo(-40 * u, -96 * u);
  ctx.lineTo(26 * u, -96 * u);
  ctx.lineTo(44 * u, -79 * u);
  ctx.lineTo(26 * u, -62 * u);
  ctx.lineTo(-40 * u, -62 * u);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#5b3a00";
  ctx.font = `900 ${15 * u}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.fillText("SAND CUT", -4 * u, -74 * u);
}

/** Chevron warning board on the outside of a sharp bend. */
function drawChevron(ctx, u, dir) {
  ctx.fillStyle = "#3c3748";
  ctx.fillRect(-26 * u, -34 * u, 6 * u, 34 * u);
  ctx.fillRect(20 * u, -34 * u, 6 * u, 34 * u);
  ctx.fillStyle = "#fff7ea";
  ctx.strokeStyle = "#e63946";
  ctx.lineWidth = 4 * u;
  ctx.beginPath();
  ctx.roundRect(-48 * u, -78 * u, 96 * u, 46 * u, 7 * u);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = "#e63946";
  ctx.lineWidth = 11 * u;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const cx of [-24, 2, 28]) {
    ctx.beginPath();
    ctx.moveTo((cx - dir * 11) * u, -68 * u);
    ctx.lineTo((cx + dir * 9) * u, -55 * u);
    ctx.lineTo((cx - dir * 11) * u, -42 * u);
    ctx.stroke();
  }
}

function drawBillboard(ctx, u, kind) {
  ctx.fillStyle = "#4a3a5e";
  ctx.fillRect(-34 * u, -52 * u, 7 * u, 52 * u);
  ctx.fillRect(27 * u, -52 * u, 7 * u, 52 * u);
  const themes = {
    "billboard-sunset": ["#ff9e57", "#e65c5c", "SUNSET GP", "3 LAPS · 8 KARTS"],
    "billboard-turbo": ["#2b2735", "#ff6b35", "TURBO CAN", "FEEL THE FIZZ"],
    "billboard-kart": ["#12b5a5", "#0b7a70", "KART CLUB", "DRIFT · BOOST · WIN"],
  };
  const [top, bottom, title, sub] = themes[kind] ?? themes["billboard-sunset"];
  const grad = ctx.createLinearGradient(0, -118 * u, 0, -50 * u);
  grad.addColorStop(0, top);
  grad.addColorStop(1, bottom);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(-52 * u, -118 * u, 104 * u, 68 * u, 8 * u);
  ctx.fill();
  ctx.strokeStyle = "#fff7ea";
  ctx.lineWidth = 4 * u;
  ctx.stroke();
  ctx.fillStyle = "#fff7ea";
  ctx.textAlign = "center";
  ctx.font = `900 ${21 * u}px system-ui, sans-serif`;
  ctx.fillText(title, 0, -86 * u);
  ctx.font = `800 ${12.5 * u}px system-ui, sans-serif`;
  ctx.fillText(sub, 0, -64 * u);
}

/** Start gantry: posts, chequered banner, countdown lights. */
function drawGantry(ctx, seg, game) {
  const { p1 } = seg.screen;
  const halfSpan = p1.w * 1.22;
  const topY = p1.y - p1.w * 0.92;
  const postW = Math.max(3, p1.w * 0.055);
  ctx.fillStyle = "#3c3748";
  ctx.fillRect(p1.x - halfSpan - postW / 2, topY, postW, p1.y - topY);
  ctx.fillRect(p1.x + halfSpan - postW / 2, topY, postW, p1.y - topY);
  // Banner with chequered trim.
  const bannerH = p1.w * 0.3;
  ctx.fillStyle = "#33122e";
  ctx.fillRect(p1.x - halfSpan, topY, halfSpan * 2, bannerH);
  const cell = bannerH / 3;
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col * cell < halfSpan * 2; col++) {
      if ((row + col) % 2 === 0) continue;
      ctx.fillStyle = "#fff7ea";
      ctx.fillRect(p1.x - halfSpan + col * cell, topY + row * cell, cell, cell);
    }
  }
  ctx.fillStyle = "rgba(51,18,46,0.88)";
  const labelW = halfSpan * 1.24;
  ctx.fillRect(p1.x - labelW / 2, topY + bannerH * 0.14, labelW, bannerH * 0.72);
  ctx.fillStyle = "#ffd166";
  ctx.font = `900 ${bannerH * 0.52}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("SUNSET KART GP", p1.x, topY + bannerH * 0.52);
  // Countdown lights under the banner.
  const lights = game.countdownLights ?? 0; // 0 off, 1-3 red, 4 green
  const lightR = Math.max(3, p1.w * 0.045);
  for (let i = 0; i < 3; i++) {
    const lx = p1.x + (i - 1) * lightR * 3.1;
    const ly = topY + bannerH + lightR * 1.7;
    ctx.fillStyle = "#241a30";
    ctx.beginPath();
    ctx.arc(lx, ly, lightR * 1.25, 0, Math.PI * 2);
    ctx.fill();
    const lit = lights === 4 || (lights > 0 && i < lights);
    ctx.fillStyle = lit ? (lights === 4 ? "#51e07a" : "#ff4757") : "#4a3a5e";
    ctx.beginPath();
    ctx.arc(lx, ly, lightR, 0, Math.PI * 2);
    ctx.fill();
    if (lit) {
      ctx.fillStyle = lights === 4
        ? "rgba(81,224,122,0.35)" : "rgba(255,71,87,0.35)";
      ctx.beginPath();
      ctx.arc(lx, ly, lightR * 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
