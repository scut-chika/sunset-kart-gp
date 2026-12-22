// race-state.js — racers, grid, laps, timing, standings and the finish.
//
// A racer's progress is one number: totalDist, metres travelled since
// the grid (negative while still behind the start line). Lap, segment
// and rank all derive from it, which keeps the HUD, the minimap and
// the results table in perfect agreement.

import { SEGMENT_LENGTH, TOTAL_LAPS } from "./track.js";

// The eight entrants. Colours are chosen to stay distinguishable at a
// glance in a screenshot; names are ours, the player is "YOU".
export const RACER_DEFS = [
  { name: "YOU", suit: "#0b7a70",   body: "#12b5a5", accent: "#eafffb", helmet: "#ffd166", isPlayer: true },
  { name: "MARLO", suit: "#8f1d2c", body: "#e63946", accent: "#ffe3e3", helmet: "#ffffff" },
  { name: "PIXA", suit: "#4a34b8",  body: "#7b5cff", accent: "#e6dfff", helmet: "#ffd166" },
  { name: "SUNNY", suit: "#e07b00", body: "#ffb703", accent: "#5b3a00", helmet: "#e63946" },
  { name: "VERDE", suit: "#1c7a46", body: "#2fbf71", accent: "#e4fff0", helmet: "#ffffff" },
  { name: "AZUL", suit: "#1d4f96",  body: "#2f7fe0", accent: "#e0f0ff", helmet: "#ffb703" },
  { name: "ROSA", suit: "#c2185b",  body: "#ff5d9e", accent: "#ffe6f1", helmet: "#7b5cff" },
  { name: "NOIR", suit: "#23262e",  body: "#3a3f4b", accent: "#ffd166", helmet: "#e63946" },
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
      finished: false,
      finishTime: null,
      position: slot + 1,
      // Driving state (physics.js / ai-drivers.js own the updates).
      drifting: false, driftDir: 0, driftCharge: 0, driftTier: 0,
      boostT: 0, boostTier: 0,
      spinT: 0, spinAngle: 0, spinCount: 0,
      offroad: false, onSand: false,
      bouncePhase: rng() * Math.PI * 2,
      // Items and coins (items.js owns the updates).
      item: null, itemRouletteT: 0, itemCooldownT: 0, itemHeldT: 0,
      shieldT: 0, magnetT: 0, coins: 0,
      // AI personality: pace, aggression, line preference.
      skill: 1.0 + rng() * 0.05,
      aggression: 0.35 + rng() * 0.6,
      lineBias: (rng() - 0.5) * 0.5,
      wobblePhase: rng() * Math.PI * 2,
      aiDriftCharge: 0,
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
 * Advance lap bookkeeping for one racer. Returns an event string when
 * something worth announcing happened: "lap", "final-lap" or "finish".
 */
export function updateLapProgress(racer, track, raceTime) {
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
      racer.lastLapTime = lapTime;
      if (racer.bestLapTime === null || lapTime < racer.bestLapTime) {
        racer.bestLapTime = lapTime;
      }
    }
  }
  racer.lapStartTime = raceTime;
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

export function formatTime(seconds) {
  if (seconds === null || seconds === undefined || !isFinite(seconds)) {
    return "--:--.--";
  }
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return m + ":" + s.toFixed(2).padStart(5, "0");
}

export function ordinal(n) {
  const suffix = ["th", "st", "nd", "rd"][
    n % 100 >= 11 && n % 100 <= 13 ? 0 : Math.min(n % 10, 4)] || "th";
  return n + suffix;
}
