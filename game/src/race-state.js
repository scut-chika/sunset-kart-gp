// race-state.js — racers, grid, laps, timing, standings, position
// tracking and the finish.
//
// A racer's progress is one number: totalDist, metres travelled since
// the grid (negative while still behind the start line). Lap, segment
// and rank all derive from it, which keeps the HUD, the minimap and
// the results table in perfect agreement. This module also owns the
// "story" bookkeeping the HUD narrates: position changes (overtakes),
// best position held, lap deltas against the racer's own best, and
// gaps to the karts immediately ahead and behind.

import { SEGMENT_LENGTH, TOTAL_LAPS } from "./track.js";

// The eight entrants. Colours are chosen to stay distinguishable at a
// glance in a screenshot; names are ours, the player is "YOU".
export const RACER_DEFS = [
  { name: "YOU", suit: "#0b7a70", body: "#12b5a5", accent: "#eafffb", helmet: "#ffd166", isPlayer: true },
  { name: "MARLO", suit: "#8f1d2c", body: "#e63946", accent: "#ffe3e3", helmet: "#ffffff" },
  { name: "PIXA", suit: "#4a34b8", body: "#7b5cff", accent: "#e6dfff", helmet: "#ffd166" },
  { name: "SUNNY", suit: "#e07b00", body: "#ffb703", accent: "#5b3a00", helmet: "#e63946" },
  { name: "VERDE", suit: "#1c7a46", body: "#2fbf71", accent: "#e4fff0", helmet: "#ffffff" },
  { name: "AZUL", suit: "#1d4f96", body: "#2f7fe0", accent: "#e0f0ff", helmet: "#ffb703" },
  { name: "ROSA", suit: "#c2185b", body: "#ff5d9e", accent: "#ffe6f1", helmet: "#7b5cff" },
  { name: "NOIR", suit: "#23262e", body: "#3a3f4b", accent: "#ffd166", helmet: "#e63946" },
];

// Grid slots, front row first: two columns, staggered rows behind the
// start line. The player starts last — the items are the way back.
const GRID_ROWS = 4;
const GRID_ROW_GAP = SEGMENT_LENGTH * 3.2;

export function createRacers(rng) {
  const aiDefs = RACER_DEFS.slice(1);
  // Shuffle the AI onto the grid so each race lines up differently.
  for (let i = aiDefs.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [aiDefs[i], aiDefs[j]] = [aiDefs[j], aiDefs[i]];
  }
  const ordered = [...aiDefs, RACER_DEFS[0]];
  return ordered.map((def, slot) => {
    const row = Math.floor(slot / 2);
    const column = slot % 2 === 0 ? -0.46 : 0.46;
    return {
      id: slot,
      name: def.name,
      body: def.body, accent: def.accent, helmet: def.helmet, suit: def.suit,
      isPlayer: Boolean(def.isPlayer),
      gridSlot: slot,
      totalDist: -row * GRID_ROW_GAP - SEGMENT_LENGTH * 3,
      offset: column,            // lateral position, -1..1 across the road
      speed: 0,
      steerVisual: 0,            // smoothed steering for the sprite lean
      lap: 1,
      lapStartTime: 0,
      lastLapTime: null,
      bestLapTime: null,
      lastLapDelta: null,        // last lap minus best lap (negative = PB pace)
      finished: false,
      finishTime: null,
      position: slot + 1,
      // Position-change story: where the racer was a moment ago, the
      // best they have held, and how many places they have gained by
      // passing (a gain must hold briefly to register, so paint
      // swapping in a bend does not inflate the count).
      prevPosition: slot + 1,
      bestPosition: slot + 1,
      placesGained: 0,
      positionHoldT: 0,
      positionDelta: 0,          // signed change at last confirmed swap
      positionDeltaT: 99,       // seconds since that swap (HUD arrow)
      // Driving state (physics.js / ai-drivers.js own the updates).
      drifting: false, driftDir: 0, driftCharge: 0, driftTier: 0,
      boostT: 0, boostTier: 0,
      spinT: 0, spinAngle: 0, spinCount: 0,
      offroad: false, onSand: false,
      drafting: false, draftT: 0, // slipstream state (physics.js)
      bouncePhase: rng() * Math.PI * 2,
      // Items and coins (items.js owns the updates).
      item: null, itemRouletteT: 0, itemCooldownT: 0, itemHeldT: 0,
      shieldT: 0, magnetT: 0, coins: 0, coinStreak: 0, coinStreakT: 0,
      // AI personality: pace, aggression, line preference, composure
      // (how rarely pressure turns into a mistake).
      skill: 1.0 + rng() * 0.05,
      aggression: 0.35 + rng() * 0.6,
      composure: 0.45 + rng() * 0.55,
      lineBias: (rng() - 0.5) * 0.5,
      wobblePhase: rng() * Math.PI * 2,
      aiDriftCharge: 0,
      aiMistakeT: 0,
    };
  });
}

/** Live standings, best first. Finished racers rank by finish time. */
export function computeStandings(racers) {
  const sorted = [...racers].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.totalDist - a.totalDist;
  });
  sorted.forEach((racer, i) => { racer.position = i + 1; });
  return sorted;
}

/**
 * Confirm position changes once they hold for a beat, so two karts
 * swapping paint in a bend do not spam overtake events. Returns a
 * list of {racer, from, to} for confirmed changes this step.
 */
export function updatePositionTracking(racers, dt) {
  const events = [];
  for (const racer of racers) {
    racer.positionDeltaT += dt;
    if (racer.position === racer.prevPosition) {
      racer.positionHoldT = 0;
      continue;
    }
    racer.positionHoldT += dt;
    if (racer.positionHoldT < 0.45) continue;
    const from = racer.prevPosition;
    const to = racer.position;
    racer.prevPosition = to;
    racer.positionHoldT = 0;
    racer.positionDelta = from - to; // positive = places gained
    racer.positionDeltaT = 0;
    if (to < racer.bestPosition) racer.bestPosition = to;
    if (from > to) racer.placesGained += from - to;
    events.push({ racer, from, to });
  }
  return events;
}

/**
 * Advance lap bookkeeping for one racer. Returns an event string when
 * something worth announcing happened: "lap", "final-lap" or "finish".
 * A lap that beats the racer's own best also sets racer.justSetBestLap
 * so the director can announce a personal best (or race fastest lap).
 */
export function updateLapProgress(racer, track, raceTime) {
  racer.justSetBestLap = false;
  if (racer.finished) return null;
  const lapsDone = Math.floor(racer.totalDist / track.trackLength);
  const currentLap = Math.min(TOTAL_LAPS, lapsDone + 1);
  if (racer.totalDist >= TOTAL_LAPS * track.trackLength) {
    racer.finished = true;
    racer.finishTime = raceTime;
    recordLap(racer, raceTime);
    return "finish";
  }
  if (currentLap > racer.lap) {
    racer.lap = currentLap;
    recordLap(racer, raceTime);
    return currentLap === TOTAL_LAPS ? "final-lap" : "lap";
  }
  return null;
}

function recordLap(racer, raceTime) {
  if (racer.lapStartTime > 0 || racer.lastLapTime !== null) {
    const lapTime = raceTime - racer.lapStartTime;
    if (lapTime > 3) { // ignore the grid-to-line roll-out
      racer.lastLapDelta = racer.bestLapTime === null
        ? null : lapTime - racer.bestLapTime;
      racer.lastLapTime = lapTime;
      if (racer.bestLapTime === null || lapTime < racer.bestLapTime) {
        racer.bestLapTime = lapTime;
        racer.justSetBestLap = true;
      }
    }
  }
  racer.lapStartTime = raceTime;
}

/** The fastest lap set by anyone so far, or null before lap two. */
export function fastestLapHolder(racers) {
  let best = null;
  for (const racer of racers) {
    if (racer.bestLapTime === null) continue;
    if (best === null || racer.bestLapTime < best.bestLapTime) best = racer;
  }
  return best;
}

/** Gap in seconds from the leader, estimated from distance and pace. */
export function gapToLeader(racer, leader, track) {
  if (racer === leader) return 0;
  if (racer.finished && leader.finished) {
    return racer.finishTime - leader.finishTime;
  }
  const distGap = leader.totalDist - racer.totalDist;
  const pace = 9800; // steady reference pace keeps gaps comparable
  return distGap / pace;
}

/**
 * Gaps to the karts immediately ahead and behind in the standings,
 * in seconds at reference pace. Either side is null at the ends.
 */
export function neighbourGaps(racer, standings) {
  const index = standings.indexOf(racer);
  const pace = 9800;
  const ahead = index > 0 ? standings[index - 1] : null;
  const behind = index >= 0 && index < standings.length - 1
    ? standings[index + 1] : null;
  return {
    ahead: ahead ? Math.max(0, (ahead.totalDist - racer.totalDist) / pace) : null,
    aheadName: ahead ? ahead.name : null,
    behind: behind ? Math.max(0, (racer.totalDist - behind.totalDist) / pace) : null,
    behindName: behind ? behind.name : null,
  };
}

export function formatTime(seconds) {
  if (seconds === null || seconds === undefined || !isFinite(seconds)) {
    return "--:--.--";
  }
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return m + ":" + s.toFixed(2).padStart(5, "0");
}

/** Signed delta like "-0.42" / "+1.07" for lap-delta readouts. */
export function formatDelta(seconds) {
  if (seconds === null || seconds === undefined || !isFinite(seconds)) return "";
  const sign = seconds < 0 ? "-" : "+";
  return sign + Math.abs(seconds).toFixed(2);
}

export function ordinal(n) {
  const suffix = ["th", "st", "nd", "rd"][
    n % 100 >= 11 && n % 100 <= 13 ? 0 : Math.min(n % 10, 4)] || "th";
  return n + suffix;
}
