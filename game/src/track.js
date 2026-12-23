// track.js — the Sunset Seaside Circuit: segment data and layout.
//
// The road is a loop of fixed-length segments (the classic pseudo-3D
// racer model). Each segment carries a curve value, world heights at
// both ends, roadside scenery, and flags for the start line, the bridge
// and the sandy shortcut. Item-box rows and coin lines are placed here
// too, so renderers and physics share one source of truth.

export const SEGMENT_LENGTH = 200;      // world units per segment
export const RUMBLE_LENGTH = 3;         // segments per red/white rumble band
export const ROAD_WIDTH = 2150;         // half-width of the asphalt, world units
export const CAMERA_HEIGHT = 1080;      // camera height above the road
export const CAMERA_DEPTH = 0.84;       // 1 / tan(field-of-view / 2)
export const PLAYER_Z = CAMERA_HEIGHT * CAMERA_DEPTH; // camera-to-player distance
export const DRAW_DISTANCE = 150;       // segments drawn ahead of the camera
export const MAX_SPEED = SEGMENT_LENGTH * 62; // top speed, world units / second
export const TOTAL_LAPS = 3;
export const RACER_COUNT = 8;

const easeIn = (a, b, t) => a + (b - a) * t * t;
const easeInOut = (a, b, t) => a + (b - a) * (-Math.cos(t * Math.PI) / 2 + 0.5);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Deterministic seeded RNG so races (and screenshots) are reproducible. */
export function makeRng(seed) {
  let state = (seed >>> 0) || 1;
  return function nextRandom() {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/**
 * Build the whole circuit. Returns segments plus the placed pickups:
 * item boxes (rows of four), coin lines, the shortcut zone and a
 * minimap outline integrated from the curve values.
 */
export function buildTrack(rng) {
  const segments = [];
  let lastY = 0;

  function addSegment(curve, y) {
    const n = segments.length;
    segments.push({
      index: n,
      curve,
      y1: lastY,
      y2: y,
      band: Math.floor(n / RUMBLE_LENGTH) % 2 === 0 ? "light" : "dark",
      sprites: [],        // roadside scenery: {kind, offset, scale}
      shortcut: false,    // sandy cut on the inside of the hairpin
      bridge: false,      // raised causeway over the bay
      startLine: false,
    });
    lastY = y;
  }

  // A stretch of road: curve and height ease in, hold, then ease out.
  function addRoad(enter, hold, leave, curve, dy = 0) {
    const startY = lastY;
    const endY = startY + dy * SEGMENT_LENGTH;
    const total = enter + hold + leave;
    for (let n = 0; n < enter; n++) {
      addSegment(easeIn(0, curve, n / enter),
        easeInOut(startY, endY, n / total));
    }
    for (let n = 0; n < hold; n++) {
      addSegment(curve, easeInOut(startY, endY, (enter + n) / total));
    }
    for (let n = 0; n < leave; n++) {
      addSegment(easeInOut(curve, 0, n / leave),
        easeInOut(startY, endY, (enter + hold + n) / total));
    }
  }
  const addStraight = (n, dy = 0) => addRoad(n, n, n, 0, dy);
  const addCurve = (n, curve, dy = 0) => addRoad(n, n, n, curve, dy);

  // ---- Circuit layout, in driving order from the start line ----
  addStraight(16);                    // start straight, gantry overhead
  addCurve(34, 2.2, 6);               // gentle right, climbing past the stands
  addStraight(14, 2);
  addCurve(26, -4.2, -4);             // S-bend, left…
  addCurve(26, 4.2, -2);              // …then right, coins on the racing line
  addStraight(16, 10);                // climb to the cliff
  const hairpinStart = segments.length;
  addCurve(30, 6.4, -6);              // the lighthouse hairpin (shortcut inside)
  const hairpinEnd = segments.length;
  addStraight(18, -8);                // drop toward the bay
  const bridgeStart = segments.length;
  addRoad(10, 34, 10, 0.8, 0);        // causeway bridge over the water
  const bridgeEnd = segments.length;
  addCurve(36, -3.1, 4);              // long left sweeper along the beach
  addStraight(12, 2);
  addCurve(18, -5.2, 0);              // chicane, left…
  addCurve(18, 5.2, 0);               // …right, item boxes on the exit
  addStraight(16, -12);               // downhill run
  addCurve(30, 3.4, -4);              // final right onto the home straight
  addStraight(14, 0);

  // Close the loop: spread the net height change evenly over the lap
  // so the last segment meets the first with no cliff at the join.
  const totalSegments = segments.length;
  const netHeight = lastY;
  for (let n = 0; n < totalSegments; n++) {
    const seg = segments[n];
    seg.y1 -= netHeight * (n / totalSegments);
    seg.y2 -= netHeight * ((n + 1) / totalSegments);
  }
  segments[0].startLine = true;
  segments[1].startLine = true;

  // The sandy shortcut hugs the inside (right) of the hairpin: slower
  // than asphalt, but it cuts the corner and banks extra distance.
  for (let n = hairpinStart + 18; n < hairpinEnd - 12; n++) {
    segments[n].shortcut = true;
  }
  for (let n = bridgeStart; n < bridgeEnd; n++) segments[n].bridge = true;

  placeScenery(segments, rng, { hairpinStart, bridgeStart, bridgeEnd });
  placeChevronSigns(segments);
  const itemBoxes = placeItemBoxes(segments);
  const coins = placeCoins(segments);
  const outline = buildMinimapOutline(segments);

  return {
    segments,
    trackLength: totalSegments * SEGMENT_LENGTH,
    itemBoxes,
    coins,
    outline,
    shortcut: { from: hairpinStart + 18, to: hairpinEnd - 12, side: 1 },
  };
}

/** Roadside dressing: palms, lamps, signs, stands, lighthouse, gantry. */
function placeScenery(segments, rng, marks) {
  const total = segments.length;
  const add = (index, kind, offset, scale = 1) => {
    segments[((index % total) + total) % total].sprites.push({ kind, offset, scale });
  };

  // Start gantry and grandstands either side of the home straight.
  add(2, "gantry", 0, 1);
  for (let n = -14; n < 26; n += 9) {
    add(n, "grandstand", -3.7, 0.95);
    add(n + 4, "grandstand", 3.7, 0.95);
  }
  // The lighthouse watches the hairpin from the headland.
  add(marks.hairpinStart + 44, "lighthouse", -3.4, 1.5);
  add(marks.hairpinStart + 30, "rocks", -2.2, 1);
  add(marks.hairpinStart + 58, "rocks", 2.3, 1.1);
  // A "SHORTCUT" sign where the sand cut begins.
  add(marks.hairpinStart + 16, "shortcut-sign", 1.85, 1);
  // Billboards on the straights (all fictional, all ours).
  const billboards = [
    [64, -2.5, "billboard-sunset"], [150, 2.5, "billboard-turbo"],
    [300, -2.5, "billboard-kart"], [430, 2.5, "billboard-sunset"],
    [560, -2.5, "billboard-turbo"], [700, 2.5, "billboard-kart"],
  ];
  for (const [index, offset, kind] of billboards) add(index, kind, offset, 1.1);

  // Palms, lamps and beach dressing along the rest of the lap.
  for (let n = 8; n < total; n += 4) {
    const seg = segments[n];
    if (seg.bridge) {
      if (n % 12 === 0) { add(n, "lamp", -1.45, 0.9); add(n, "lamp", 1.45, 0.9); }
      continue;
    }
    const side = (n / 4) % 2 === 0 ? -1 : 1;
    const roll = rng();
    if (roll < 0.52) add(n, "palm", side * (2.25 + rng() * 1.0), 0.85 + rng() * 0.5);
    else if (roll < 0.72) add(n, "lamp", side * 1.5, 0.95);
    else if (roll < 0.84) add(n, "umbrella", side * (2.6 + rng() * 0.8), 0.9);
    else if (roll < 0.93) add(n, "rocks", side * (2.3 + rng() * 0.7), 0.8 + rng() * 0.4);
    else add(n, "pine", side * (2.5 + rng() * 0.9), 1 + rng() * 0.4);
    // A second, farther row on some segments for depth.
    if (rng() < 0.4) {
      add(n + 2, rng() < 0.7 ? "palm" : "pine",
        -side * (3.0 + rng() * 1.2), 1.1 + rng() * 0.6);
    }
  }
}

/**
 * Chevron warning boards on the outside of every sharp bend, so the
 * road telegraphs its hardest corners before the curve arrives.
 * The renderer draws them from the sprite kind and facing.
 */
function placeChevronSigns(segments) {
  const total = segments.length;
  for (let n = 6; n < total; n += 7) {
    const seg = segments[n];
    if (Math.abs(seg.curve) < 3.6 || seg.bridge) continue;
    // Outside of the bend: curve right means boards on the left.
    const side = seg.curve > 0 ? -1 : 1;
    seg.sprites.push({
      kind: seg.curve > 0 ? "chevron-right" : "chevron-left",
      offset: side * 1.62, scale: 0.9,
    });
  }
}

/** Rows of four glowing item boxes across the road. */
function placeItemBoxes(segments) {
  const rowsAt = [0.055, 0.21, 0.38, 0.52, 0.68, 0.84, 0.95];
  const boxes = [];
  for (const fraction of rowsAt) {
    const segIndex = Math.floor(fraction * segments.length);
    for (const offset of [-0.68, -0.23, 0.23, 0.68]) {
      boxes.push({
        segIndex, offset,
        z: segIndex * SEGMENT_LENGTH + SEGMENT_LENGTH / 2,
        active: true, respawnT: 0,
        spinPhase: offset * 4 + fraction * 9,
      });
    }
  }
  return boxes;
}

/** Coin lines that trace the racing line through the bends. */
function placeCoins(segments) {
  const coins = [];
  const total = segments.length;
  const linesAt = [0.1, 0.27, 0.45, 0.6, 0.76, 0.9];
  for (const fraction of linesAt) {
    const start = Math.floor(fraction * total);
    for (let i = 0; i < 9; i++) {
      const segIndex = (start + i * 2) % total;
      const curve = segments[segIndex].curve;
      // Sit on the inside of the bend, drifting across as it unwinds.
      const offset = clamp(curve * 0.14, -0.75, 0.75) +
        Math.sin(i / 8 * Math.PI) * 0.18;
      coins.push({
        segIndex, offset: clamp(offset, -0.85, 0.85),
        z: segIndex * SEGMENT_LENGTH + SEGMENT_LENGTH / 2,
        active: true, respawnT: 0,
        spinPhase: i * 0.7 + fraction * 20,
      });
    }
  }
  return coins;
}

/**
 * Integrate heading from curve values to get a closed minimap outline,
 * normalised into a 0..1 box. A linear closure correction hides the
 * small mismatch where the loop joins.
 */
function buildMinimapOutline(segments) {
  const points = [];
  let heading = -Math.PI / 2, x = 0, y = 0;
  const curveSum = segments.reduce((sum, seg) => sum + seg.curve, 0);
  const headingPerCurve = (Math.PI * 2) / curveSum;
  for (const seg of segments) {
    heading += seg.curve * headingPerCurve;
    x += Math.cos(heading);
    y += Math.sin(heading);
    points.push({ x, y });
  }
  const n = points.length;
  const driftX = points[n - 1].x, driftY = points[n - 1].y;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  points.forEach((p, i) => {
    p.x -= driftX * (i / n);
    p.y -= driftY * (i / n);
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  });
  const span = Math.max(maxX - minX, maxY - minY) || 1;
  return points.map((p) => ({
    x: 0.08 + ((p.x - minX) / span) * 0.84,
    y: 0.08 + ((p.y - minY) / span) * 0.84,
  }));
}

/** Segment at an absolute lap distance (wraps around the loop). */
export function segmentAt(track, distance) {
  const wrapped = ((distance % track.trackLength) + track.trackLength) %
    track.trackLength;
  return track.segments[Math.floor(wrapped / SEGMENT_LENGTH)];
}

/** Shortest signed distance from a to b along the loop. */
export function loopDelta(track, from, to) {
  let d = (to - from) % track.trackLength;
  if (d > track.trackLength / 2) d -= track.trackLength;
  if (d < -track.trackLength / 2) d += track.trackLength;
  return d;
}
