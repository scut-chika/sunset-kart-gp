// ai-drivers.js — the seven rival drivers and the playtest autopilot.
//
// Rivals follow a racing line through the bends, brake for the sharp
// ones, drift for boost, sit in slipstreams, defend their line when
// a chaser fills their mirrors, dodge oil they can see, and spend
// items with intent (oil when chased, turbo on straights). Pressure
// occasionally beats composure and a rival runs wide — a mistake you
// can capitalise on, never a teleport. A gentle rubber band keeps
// the pack honest. The autopilot drives the player's kart through
// the same physics for scripted playtests and screenshots.

import { MAX_SPEED, SEGMENT_LENGTH, segmentAt } from "./track.js";
import { advance, draftTarget, topSpeedFor, updateSpin, ACCELERATION, BRAKING } from "./physics.js";
import { useItem } from "./items.js";

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const approach = (v, t, step) =>
  v < t ? Math.min(v + step, t) : Math.max(v - step, t);

/** Curve strength a little way ahead, signed, plus the worst of it. */
function curveAhead(track, totalDist, segmentsAhead = 16) {
  let signed = 0, weightSum = 0, worst = 0;
  for (let i = 2; i < segmentsAhead; i++) {
    const seg = segmentAt(track, totalDist + i * SEGMENT_LENGTH);
    const weight = 1 - i / (segmentsAhead + 6);
    signed += seg.curve * weight;
    weightSum += weight;
    worst = Math.max(worst, Math.abs(seg.curve));
  }
  return { signed: signed / weightSum, worst };
}

/** The offset a good driver wants here: inside of the bend. */
export function racingLineOffset(track, totalDist) {
  // Positive curve bends right, so the inside of the bend is +offset.
  const { signed } = curveAhead(track, totalDist, 20);
  return clamp(signed * 0.17, -0.82, 0.82);
}

export function updateAiKart(racer, game, dt, hooks = {}) {
  const { track, player } = game;
  updateSpin(racer, dt);
  const segment = segmentAt(track, racer.totalDist);
  racer.onSand = segment.shortcut && racer.offset > 1.02 && racer.offset < 2.15;
  racer.offroad = Math.abs(racer.offset) > 1.08;
  if (racer.boostT > 0) racer.boostT -= dt;

  const { signed, worst } = curveAhead(track, racer.totalDist);
  const inControl = racer.spinT <= 0;

  // Slipstream: rivals use the pocket too, which keeps trains of
  // karts together and makes the slingshot a shared language.
  const wasDrafting = racer.drafting;
  racer.drafting = inControl && draftTarget(racer, game.racers) !== null;
  racer.draftT = racer.drafting ? racer.draftT + dt : 0;
  if (racer.drafting && !wasDrafting) hooks.onDraft?.(racer);

  // --- Pressure and mistakes. A chaser close behind for a while
  // tests composure; failing means running wide and lifting briefly.
  const chaser = game.racers.find((other) =>
    other !== racer && racer.totalDist - other.totalDist > 0 &&
    racer.totalDist - other.totalDist < 2400 &&
    Math.abs(other.offset - racer.offset) < 0.7);
  if (racer.aiMistakeT > 0) racer.aiMistakeT -= dt;
  if (inControl && chaser && worst > 2.6 && racer.aiMistakeT <= 0) {
    const pressure = (1 - racer.composure) * dt * 0.16;
    if (game.rng() < pressure) {
      racer.aiMistakeT = 1.1 + game.rng() * 0.7;
      hooks.onAiMistake?.(racer);
    }
  }
  const mistake = racer.aiMistakeT > 0;

  // --- Target speed: skill, bend severity, rubber band. ---
  const bendFactor = clamp(1 - Math.max(0, worst - 1.6) * 0.05, 0.62, 1);
  const gapToPlayer = player.totalDist - racer.totalDist;
  const rubberBand = clamp(1 + gapToPlayer / 280000, 0.965, 1.05);
  let targetSpeed = MAX_SPEED * racer.skill * bendFactor * rubberBand;
  if (mistake) targetSpeed *= 0.9;
  targetSpeed = Math.min(targetSpeed, topSpeedFor(racer));
  if (!inControl) targetSpeed = Math.min(targetSpeed, MAX_SPEED * 0.16);
  const rate = racer.speed < targetSpeed
    ? ACCELERATION * (racer.boostT > 0 ? 2.4 : racer.drafting ? 1.3 : 1.0)
    : BRAKING * 0.85;
  racer.speed = approach(racer.speed, targetSpeed, rate * dt);

  // --- Target offset: racing line, personal bias, hazard dodging,
  // and a defensive move toward the chaser's side when threatened.
  let targetOffset = racingLineOffset(track, racer.totalDist) + racer.lineBias;
  targetOffset += Math.sin(game.raceTime * 0.35 + racer.wobblePhase) * 0.14;
  if (chaser && !mistake && racer.aggression > 0.45) {
    // Cover the inside: drift toward the chaser's line, but never so
    // far that the bend itself is sacrificed.
    const cover = clamp(chaser.offset, -0.8, 0.8);
    targetOffset = targetOffset * 0.45 + cover * 0.55;
  }
  if (mistake) {
    // Running wide: the kart washes toward the outside of the bend.
    targetOffset += (signed >= 0 ? -0.55 : 0.55);
  }
  for (const slick of game.oilSlicks) {
    const dz = slick.totalDist - racer.totalDist;
    if (dz > 200 && dz < 2600 && Math.abs(slick.offset - racer.offset) < 0.55) {
      targetOffset = slick.offset + (racer.offset >= slick.offset ? 0.85 : -0.85);
    }
  }
  for (const other of game.racers) {
    if (other === racer) continue;
    const dz = other.totalDist - racer.totalDist;
    if (dz > 0 && dz < 700 && Math.abs(other.offset - racer.offset) < 0.4) {
      targetOffset = other.offset + (racer.offset >= other.offset ? 0.62 : -0.62);
    }
  }
  targetOffset = clamp(targetOffset, -0.92, 0.92);
  if (inControl) {
    const before = racer.offset;
    racer.offset = approach(racer.offset, targetOffset, dt * 1.55);
    racer.steerVisual = approach(racer.steerVisual,
      clamp((racer.offset - before) / Math.max(dt, 0.001) * 0.6, -1, 1), dt * 6);
    // The bend still pushes wide; skill decides how much it costs.
    racer.offset -= segment.curve * Math.pow(racer.speed / MAX_SPEED, 2) *
      0.028 * dt * 2;
    racer.offset = clamp(racer.offset, -1.6, 1.6);
  }

  // --- Drifting through the strong bends for a real boost. ---
  if (inControl && !mistake && worst > 3.4 && racer.speed > MAX_SPEED * 0.55) {
    if (!racer.drifting) {
      racer.drifting = true;
      racer.driftDir = Math.sign(signed) || 1;
      racer.aiDriftCharge = 0;
    }
    racer.aiDriftCharge += dt * 1.35;
    racer.driftCharge = racer.aiDriftCharge;
    racer.driftTier = racer.aiDriftCharge >= 2.2 ? 2
      : racer.aiDriftCharge >= 1.0 ? 1 : 0;
  } else if (racer.drifting) {
    if (racer.driftTier > 0) {
      racer.boostTier = Math.max(racer.boostTier, racer.driftTier);
      racer.boostT = Math.max(racer.boostT, racer.driftTier >= 2 ? 1.15 : 0.7);
    }
    racer.drifting = false;
    racer.driftTier = 0;
    racer.driftCharge = 0;
    racer.aiDriftCharge = 0;
  }

  // --- Item decisions, on a human-ish thinking cadence. ---
  racer.aiThinkT = (racer.aiThinkT ?? 0) - dt;
  if (racer.item && racer.aiThinkT <= 0 && inControl) {
    racer.aiThinkT = 0.7 + game.rng() * 0.9;
    const chaserClose = Boolean(chaser);
    const straightAhead = worst < 1.8;
    const wantUse =
      racer.item === "shield" || racer.item === "magnet" ||
      (racer.item === "oil" && (chaserClose || (racer.itemHeldT ?? 0) > 7)) ||
      (racer.item === "turbo" && straightAhead &&
        (racer.position >= 4 || racer.drafting ||
          game.rng() < racer.aggression * 0.5));
    if (wantUse) useItem(racer, game, hooks);
  }

  advance(racer, dt);
}

/**
 * Autopilot for scripted playtests: produces the same boolean input a
 * keyboard would, so screenshots show a genuinely driven race. It
 * holds drifts through bends, dodges oil, aims for item boxes when
 * empty-handed, tucks into slipstreams on straights, and spends
 * items like a rival would.
 */
export function autopilotInput(player, game) {
  const { track } = game;
  const input = { left: false, right: false, up: true, down: false,
    drift: false, useItem: false };
  if (player.spinT > 0) { input.up = false; return input; }

  const { signed, worst } = curveAhead(track, player.totalDist, 18);
  let target = racingLineOffset(track, player.totalDist);

  // Aim for the next item box when empty-handed, else the coin line.
  const lapZ = ((player.totalDist % track.trackLength) + track.trackLength) %
    track.trackLength;
  const seek = (list) => {
    let best = null, bestDz = Infinity;
    for (const entry of list) {
      if (!entry.active) continue;
      let dz = entry.z - lapZ;
      if (dz < -track.trackLength / 2) dz += track.trackLength;
      if (dz > 0 && dz < bestDz) { bestDz = dz; best = entry; }
    }
    return bestDz < 5200 ? best : null;
  };
  if (!player.item && player.itemRouletteT <= 0) {
    const box = seek(track.itemBoxes);
    if (box) target = box.offset;
  } else {
    const coin = seek(track.coins);
    if (coin && worst < 3) target = coin.offset;
  }
  // On a straight, tuck behind the kart ahead for the draft, then
  // step out once the pocket has done its work.
  if (worst < 1.8 && player.boostT <= 0) {
    const ahead = game.racers
      .filter((other) => other !== player &&
        other.totalDist - player.totalDist > 500 &&
        other.totalDist - player.totalDist < 3200)
      .sort((a, b) => a.totalDist - b.totalDist)[0];
    if (ahead && player.draftT < 1.6) target = ahead.offset;
    else if (ahead && player.drafting) {
      target = ahead.offset + (player.offset >= ahead.offset ? 0.75 : -0.75);
    }
  }
  // Dodge oil in the path.
  for (const slick of game.oilSlicks) {
    const dz = slick.totalDist - player.totalDist;
    if (dz > 150 && dz < 3000 && Math.abs(slick.offset - player.offset) < 0.6) {
      target = slick.offset + (player.offset >= slick.offset ? 0.9 : -0.9);
    }
  }
  target = clamp(target, -0.92, 0.92);

  const error = target - player.offset;
  const inBend = worst > 3.1 && player.speed > MAX_SPEED * 0.5;
  if (inBend || player.drifting) {
    // Drift with the bend; release once the orange tier is banked or
    // the road straightens, banking the boost like a human would.
    const bendDir = Math.sign(signed) || (error >= 0 ? 1 : -1);
    if (player.driftTier >= 2 || (worst < 1.6 && player.drifting)) {
      input.drift = false;
      if (error > 0.06) input.right = true;
      else if (error < -0.06) input.left = true;
    } else {
      // Hold the drift but steer for the line: full lock only while
      // the kart is still outside the target, easing off inside it.
      input.drift = true;
      const insideError = bendDir > 0 ? -error : error;
      if (!player.drifting || insideError < 0.42) {
        if (bendDir > 0) input.right = true; else input.left = true;
      } else if (error > 0.3) input.right = true;
      else if (error < -0.3) input.left = true;
    }
  } else if (error > 0.07) input.right = true;
  else if (error < -0.07) input.left = true;

  // Brake a touch for the hairpin if arriving very hot and wide.
  if (worst > 5.6 && player.speed > MAX_SPEED * 0.93 &&
      Math.abs(player.offset) > 0.75) {
    input.up = false;
    input.down = true;
  }

  // Spend items with the same intent as the rivals.
  if (player.item && player.itemCooldownT <= 0) {
    const chaserClose = game.racers.some((other) =>
      other !== player && player.totalDist - other.totalDist > 0 &&
      player.totalDist - other.totalDist < 3400);
    input.useItem =
      player.item === "shield" || player.item === "magnet" ||
      (player.item === "oil" && (chaserClose || (player.itemHeldT ?? 0) > 6)) ||
      (player.item === "turbo" && worst < 2.2);
  }
  return input;
}
