// physics.js — kart movement: acceleration, steering, drifting with
// two boost tiers, slipstream drafting, off-road slowdown, the sandy
// shortcut, spin-outs and kart-to-kart bumps. The player and the
// autopilot both drive through updatePlayerKart, so scripted
// playtests use real physics.

import { MAX_SPEED, segmentAt } from "./track.js";

export const ACCELERATION = MAX_SPEED / 4.4;   // 0 to top speed in ~4.4 s
export const BRAKING = MAX_SPEED / 1.5;
export const COAST_DECEL = MAX_SPEED / 7;
export const OFFROAD_TOP = MAX_SPEED * 0.4;    // grass and beach sand
export const SAND_TOP = MAX_SPEED * 0.66;      // the shortcut's packed sand
export const DRIFT_TIER_TIMES = [1.0, 2.2];   // seconds of charge per tier
export const SPIN_DURATION = 1.15;             // one full rotation, exactly
const CENTRIFUGAL = 0.21;                      // how hard bends push you wide
const STEER_RATE = 2.35;                       // lateral speed at full pace
const DRIFT_STEER_RATE = 3.5;
// Slipstream: sit in the pocket behind a rival and the air does some
// of the work — a small top-speed and acceleration bonus that rewards
// patience before the slingshot pass. It fades the moment you pull
// out of line, so it is a setup tool, not a permanent tow.
export const DRAFT_RANGE = 2600;               // world units behind the leader kart
export const DRAFT_WIDTH = 0.34;               // lateral tolerance, road offsets
const DRAFT_TOP_BONUS = 1.045;
const DRAFT_ACCEL_BONUS = 1.35;

/** Current top speed for a racer, including boosts and coin bonus. */
export function topSpeedFor(racer) {
  let top = MAX_SPEED * (1 + Math.min(racer.coins, 10) * 0.0035);
  if (racer.boostT > 0) top *= racer.boostTier >= 2 ? 1.19 : 1.11;
  else if (racer.drafting) top *= DRAFT_TOP_BONUS;
  if (racer.offroad) top = Math.min(top, racer.onSand ? SAND_TOP : OFFROAD_TOP);
  if (racer.spinT > 0) top = Math.min(top, MAX_SPEED * 0.16);
  return top;
}

/**
 * Is `racer` sitting in another kart's slipstream? Needs a rival
 * directly ahead inside the pocket, both at real racing speed, on
 * the asphalt. Returns the kart being drafted, or null.
 */
export function draftTarget(racer, racers) {
  if (racer.spinT > 0 || racer.offroad) return null;
  if (racer.speed < MAX_SPEED * 0.55) return null;
  let best = null;
  let bestDz = Infinity;
  for (const other of racers) {
    if (other === racer || other.finished) continue;
    const dz = other.totalDist - racer.totalDist;
    if (dz < 320 || dz > DRAFT_RANGE) continue;
    if (Math.abs(other.offset - racer.offset) > DRAFT_WIDTH) continue;
    if (dz < bestDz) { bestDz = dz; best = other; }
  }
  return best;
}

/** Drift charge as 0..1 toward the next tier, for the HUD bar. */
export function driftChargeFraction(racer) {
  if (!racer.drifting) return 0;
  const [t1, t2] = DRIFT_TIER_TIMES;
  if (racer.driftCharge < t1) return racer.driftCharge / t1 * 0.5;
  return 0.5 + Math.min(1, (racer.driftCharge - t1) / (t2 - t1)) * 0.5;
}

const approach = (value, target, step) =>
  value < target ? Math.min(value + step, target) : Math.max(value - step, target);

/**
 * Drive the player's kart for one step. `input` is
 * {left, right, up, down, drift} booleans; `hooks` receives sound and
 * particle cues (onDriftTier, onBoost, onSandSpray, onDraft…).
 * `racers` (optional) enables slipstream detection.
 */
export function updatePlayerKart(racer, input, track, dt, hooks = {}, racers = null) {
  const segment = segmentAt(track, racer.totalDist);
  const speedPercent = racer.speed / MAX_SPEED;
  const steer = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  racer.steerVisual = approach(racer.steerVisual,
    racer.drifting ? racer.driftDir : steer, dt * 7);

  updateSpin(racer, dt);
  const inControl = racer.spinT <= 0;

  // --- Slipstream pocket, checked before speed so topSpeedFor sees it.
  const wasDrafting = racer.drafting;
  racer.drafting = racers ? draftTarget(racer, racers) !== null : false;
  if (racer.drafting) {
    racer.draftT += dt;
    if (!wasDrafting) hooks.onDraft?.(racer);
  } else {
    racer.draftT = 0;
  }

  // --- Drifting: hold Space while steering at speed to charge. ---
  const wantsDrift = inControl && input.drift && steer !== 0 &&
    racer.speed > MAX_SPEED * 0.42;
  if (wantsDrift && !racer.drifting) {
    racer.drifting = true;
    racer.driftDir = steer;
    racer.driftCharge = 0;
    racer.driftTier = 0;
  }
  if (racer.drifting) {
    const stillDrifting = inControl && input.drift &&
      racer.speed > MAX_SPEED * 0.3;
    if (stillDrifting) {
      // Charging is faster when the bend agrees with the drift.
      const bendHelp = 1 + Math.max(0, segment.curve * racer.driftDir) * 0.07;
      racer.driftCharge += dt * bendHelp;
      const tier = racer.driftCharge >= DRIFT_TIER_TIMES[1] ? 2
        : racer.driftCharge >= DRIFT_TIER_TIMES[0] ? 1 : 0;
      if (tier > racer.driftTier) {
        racer.driftTier = tier;
        hooks.onDriftTier?.(tier);
      }
    } else {
      // Release: banked charge becomes a boost, blue then orange.
      // Releasing into an active boost chains it — the new tier wins
      // if it is stronger, and leftover time is never thrown away.
      if (racer.driftTier > 0 && inControl) {
        const chained = racer.boostT > 0;
        racer.boostTier = Math.max(racer.boostTier, racer.driftTier);
        racer.boostT = Math.max(racer.boostT,
          racer.driftTier >= 2 ? 1.15 : 0.7) + (chained ? 0.25 : 0);
        hooks.onBoost?.(racer.driftTier, chained);
      }
      racer.drifting = false;
      racer.driftCharge = 0;
      racer.driftTier = 0;
    }
  }

  // --- Steering and the bend pushing the kart wide. ---
  if (inControl) {
    const rate = (racer.drifting ? DRIFT_STEER_RATE : STEER_RATE) *
      Math.min(1, speedPercent * 1.6 + 0.12);
    racer.offset += steer * rate * dt;
    if (racer.drifting) {
      // A drifting kart rotates into the bend instead of sliding wide.
      racer.offset += racer.driftDir * 0.55 * dt * speedPercent;
    }
  }
  const grip = racer.drifting ? 0.45 : 1;
  racer.offset -= segment.curve * speedPercent * speedPercent *
    CENTRIFUGAL * grip * dt * 2;
  racer.offset = Math.max(-2.6, Math.min(2.6, racer.offset));

  // --- Surface: asphalt, shortcut sand, or slow grass. ---
  racer.onSand = segment.shortcut && racer.offset > 1.02 && racer.offset < 2.15;
  racer.offroad = Math.abs(racer.offset) > 1.08;

  // --- Longitudinal speed. ---
  const top = topSpeedFor(racer);
  if (!inControl) {
    racer.speed = approach(racer.speed, top, BRAKING * 0.8 * dt);
  } else if (input.up || racer.boostT > 0) {
    let accel = racer.boostT > 0 ? ACCELERATION * 2.6 : ACCELERATION;
    if (racer.drafting && racer.boostT <= 0) accel *= DRAFT_ACCEL_BONUS;
    racer.speed = approach(racer.speed, top, accel * dt);
  } else if (input.down) {
    racer.speed = approach(racer.speed, 0, BRAKING * dt);
  } else {
    racer.speed = approach(racer.speed, 0, COAST_DECEL * dt);
  }
  if (racer.offroad && racer.speed > top) {
    racer.speed = approach(racer.speed, top, BRAKING * 0.55 * dt);
  }
  // Grip driving scrubs speed in hard bends; a drift holds the pace
  // and banks boost instead — that trade is the game's core skill.
  if (!racer.drifting && racer.boostT <= 0) {
    const bendCap = MAX_SPEED *
      (1 - Math.max(0, Math.abs(segment.curve) - 2) * 0.048);
    if (racer.speed > bendCap) {
      racer.speed = approach(racer.speed, bendCap, BRAKING * 0.34 * dt);
    }
  }
  if (racer.boostT > 0) racer.boostT -= dt;

  advance(racer, dt);
  if (racer.onSand && racer.speed > MAX_SPEED * 0.3) hooks.onSandSpray?.();
  if (racer.offroad && !racer.onSand && racer.speed > MAX_SPEED * 0.35) {
    hooks.onGrassSpray?.();
  }
}

/** Shared forward motion, including the shortcut's corner-cut bonus. */
export function advance(racer, dt) {
  let step = racer.speed * dt;
  if (racer.onSand) step *= 1.42; // cutting the hairpin banks distance
  racer.totalDist += step;
}

/** Spin-out: exactly one full rotation over SPIN_DURATION. */
export function startSpin(racer) {
  if (racer.spinT > 0) return false;
  racer.spinT = SPIN_DURATION;
  racer.spinAngle = 0;
  racer.spinCount += 1;
  racer.drifting = false;
  racer.driftCharge = 0;
  racer.driftTier = 0;
  racer.drafting = false;
  racer.draftT = 0;
  racer.coinStreak = 0;
  racer.coins = Math.max(0, racer.coins - 3);
  return true;
}

export function updateSpin(racer, dt) {
  if (racer.spinT <= 0) { racer.spinAngle = 0; return; }
  racer.spinT = Math.max(0, racer.spinT - dt);
  const progress = 1 - racer.spinT / SPIN_DURATION;
  // Ease so the kart whips around and settles facing forward again.
  racer.spinAngle = progress * Math.PI * 2;
}

/**
 * Gentle kart-to-kart contact: overlapping karts push each other
 * sideways and the faster one scrubs a little speed. No spin-outs —
 * items own that job. Returns the pairs that made contact so the
 * director can play a bump sound when the player is involved.
 */
export function resolveKartContact(racers) {
  const contacts = [];
  for (let i = 0; i < racers.length; i++) {
    for (let j = i + 1; j < racers.length; j++) {
      const a = racers[i], b = racers[j];
      const dz = Math.abs(a.totalDist - b.totalDist);
      if (dz > 190) continue;
      const dx = b.offset - a.offset;
      if (Math.abs(dx) > 0.36) continue;
      const push = (0.36 - Math.abs(dx)) / 2 * (dx >= 0 ? 1 : -1);
      a.offset -= push;
      b.offset += push;
      const faster = a.speed > b.speed ? a : b;
      const slower = faster === a ? b : a;
      if (faster.speed - slower.speed > MAX_SPEED * 0.12) {
        faster.speed = Math.max(slower.speed, faster.speed * 0.94);
      }
      contacts.push([a, b]);
    }
  }
  return contacts;
}
