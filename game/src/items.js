// items.js — item boxes, the four items, oil slicks and coins.
//
// Items are drawn from glowing boxes on the road. The draw is weighted
// by race position: leaders mostly get defence, trailing racers draw
// the strong comeback tools — and the tools themselves scale a little
// with position, so a last-place turbo burns longer than a leader's.
// Every item reads clearly before it lands: a turbo can, a glossy oil
// slick, a shield bubble, a coin magnet. Coins chain into a streak:
// collect quickly and each one is worth a longer top-speed nudge.

import { loopDelta } from "./track.js";
import { startSpin } from "./physics.js";

export const ITEM_DEFS = {
  turbo: { label: "TURBO CAN", color: "#ff6b35" },
  oil: { label: "OIL SLICK", color: "#8e6cc8" },
  shield: { label: "SHIELD", color: "#4fc3f7" },
  magnet: { label: "MAGNET", color: "#ffd166" },
};

// Weight tables by position band: [turbo, oil, shield, magnet].
const WEIGHTS_LEADER = [0.16, 0.34, 0.36, 0.14];
const WEIGHTS_MIDFIELD = [0.34, 0.26, 0.2, 0.2];
const WEIGHTS_TRAILING = [0.52, 0.1, 0.12, 0.26];
const ITEM_KEYS = ["turbo", "oil", "shield", "magnet"];

/** Position-weighted item roll — the comeback mechanism. */
export function rollItem(position, rng) {
  const weights = position <= 2 ? WEIGHTS_LEADER
    : position >= 6 ? WEIGHTS_TRAILING : WEIGHTS_MIDFIELD;
  let roll = rng();
  for (let i = 0; i < ITEM_KEYS.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return ITEM_KEYS[i];
  }
  return "turbo";
}

/**
 * How long a turbo burn lasts from this position: leaders get a
 * nudge, the back of the field gets a real slingshot. The roulette
 * also settles faster the further back you are — waiting is a tax
 * the trailing racer should not pay twice.
 */
export function turboDuration(position) {
  return 1.15 + Math.max(0, position - 1) * 0.14; // 1.15 s … 2.13 s
}
export function rouletteDuration(position) {
  return position >= 6 ? 0.55 : position <= 2 ? 0.95 : 0.8;
}

/** Inline SVG icons for the HUD item slot (no external assets). */
export function itemIconSvg(item) {
  switch (item) {
    case "turbo": return `<svg viewBox="0 0 64 64"><rect x="20" y="14" width="24" height="38" rx="6" fill="#ff6b35"/><rect x="20" y="14" width="24" height="10" rx="5" fill="#ffd166"/><path d="M35 26 L27 40 h6 L30 50 L42 35 h-6.5 L38 26 Z" fill="#fff7ea"/></svg>`;
    case "oil": return `<svg viewBox="0 0 64 64"><ellipse cx="32" cy="42" rx="24" ry="12" fill="#3b2d5c"/><ellipse cx="25" cy="38" rx="10" ry="5" fill="#8e6cc8" opacity="0.85"/><path d="M32 8 C38 18 42 23 42 29 a10 10 0 1 1 -20 0 C22 23 26 18 32 8Z" fill="#5b4396"/><circle cx="28" cy="28" r="3" fill="#cdbcf2"/></svg>`;
    case "shield": return `<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="24" fill="rgba(79,195,247,0.28)" stroke="#4fc3f7" stroke-width="4"/><path d="M18 24 a17 17 0 0 1 12-9" fill="none" stroke="#e1f5fe" stroke-width="5" stroke-linecap="round"/><path d="M32 22 l10 4 v8 c0 7-4.5 11-10 13 c-5.5-2-10-6-10-13 v-8 Z" fill="#4fc3f7"/></svg>`;
    case "magnet": return `<svg viewBox="0 0 64 64"><path d="M18 10 v22 a14 14 0 0 0 28 0 V10 H34 v22 a2 2 0 0 1 -4 0 V10 Z" fill="#e63946"/><rect x="18" y="10" width="12" height="10" fill="#f1fa8c"/><rect x="34" y="10" width="12" height="10" fill="#f1fa8c"/><circle cx="14" cy="48" r="6" fill="#ffc93c" stroke="#d98a00" stroke-width="2"/><circle cx="50" cy="48" r="6" fill="#ffc93c" stroke="#d98a00" stroke-width="2"/></svg>`;
    default: return `<svg viewBox="0 0 64 64"><rect x="14" y="14" width="36" height="36" rx="9" fill="none" stroke="rgba(255,247,234,0.35)" stroke-width="4" stroke-dasharray="7 6"/><text x="32" y="43" text-anchor="middle" font-size="26" font-weight="900" fill="rgba(255,247,234,0.45)">?</text></svg>`;
  }
}

/** Fire the racer's held item. Returns the item key used, or null. */
export function useItem(racer, game, hooks = {}) {
  if (!racer.item || racer.spinT > 0 || racer.finished) return null;
  const item = racer.item;
  racer.item = null;
  racer.itemHeldT = 0;
  racer.itemCooldownT = 3.5;
  if (item === "turbo") {
    racer.boostTier = 2;
    racer.boostT = Math.max(racer.boostT, turboDuration(racer.position));
    hooks.onTurbo?.(racer);
  } else if (item === "oil") {
    game.oilSlicks.push({
      totalDist: racer.totalDist - 420,
      offset: racer.offset,
      ownerId: racer.id,
      age: 0, graceT: 1.6,
    });
    hooks.onOilDrop?.(racer);
  } else if (item === "shield") {
    racer.shieldT = 9;
    hooks.onShield?.(racer);
  } else if (item === "magnet") {
    racer.magnetT = 6;
    hooks.onMagnet?.(racer);
  }
  return item;
}

/**
 * Per-step item world update: box and coin pickups for every racer,
 * roulette timers, respawns, oil-slick hits and magnet collection.
 * `game` carries {track, racers, oilSlicks, rng}.
 */
export function updateItems(game, dt, hooks = {}) {
  const { track, racers } = game;

  for (const box of track.itemBoxes) {
    if (!box.active) {
      box.respawnT -= dt;
      if (box.respawnT <= 0) box.active = true;
    }
  }
  for (const coin of track.coins) {
    if (!coin.active) {
      coin.respawnT -= dt;
      if (coin.respawnT <= 0) coin.active = true;
    }
  }

  for (const racer of racers) {
    if (racer.itemCooldownT > 0) racer.itemCooldownT -= dt;
    if (racer.item) racer.itemHeldT = (racer.itemHeldT ?? 0) + dt;
    if (racer.shieldT > 0) racer.shieldT -= dt;
    if (racer.magnetT > 0) racer.magnetT -= dt;
    // Coin streak decays if the chain goes quiet.
    if (racer.coinStreakT > 0) {
      racer.coinStreakT -= dt;
      if (racer.coinStreakT <= 0) racer.coinStreak = 0;
    }

    // The roulette settles into the rolled item.
    if (racer.itemRouletteT > 0) {
      racer.itemRouletteT -= dt;
      if (racer.itemRouletteT <= 0 && racer.pendingItem) {
        racer.item = racer.pendingItem;
        racer.pendingItem = null;
        hooks.onItemReady?.(racer);
      }
    }
    if (racer.finished || racer.spinT > 0) continue;

    const lapZ = ((racer.totalDist % track.trackLength) + track.trackLength) %
      track.trackLength;

    // Item-box pickup.
    if (!racer.item && racer.itemRouletteT <= 0 && racer.itemCooldownT <= 0) {
      for (const box of track.itemBoxes) {
        if (!box.active) continue;
        if (Math.abs(loopDelta(track, lapZ, box.z)) < 190 &&
            Math.abs(racer.offset - box.offset) < 0.44) {
          box.active = false;
          box.respawnT = 7;
          racer.pendingItem = rollItem(racer.position, game.rng);
          racer.itemRouletteT = rouletteDuration(racer.position);
          hooks.onItemBox?.(racer);
          break;
        }
      }
    }

    // Coins: drive over them, or let the magnet pull them in. A quick
    // chain builds the streak; every fifth chained coin pays a small
    // boost, so the coin line is worth defending.
    for (const coin of track.coins) {
      if (!coin.active) continue;
      const dz = loopDelta(track, lapZ, coin.z);
      const dx = Math.abs(racer.offset - coin.offset);
      const drivenOver = Math.abs(dz) < 190 && dx < 0.4;
      const magnetised = racer.magnetT > 0 && dz > -200 && dz < 1900 && dx < 1.8;
      if (drivenOver || magnetised) {
        coin.active = false;
        coin.respawnT = 18;
        racer.coins = Math.min(20, racer.coins + 1);
        racer.coinStreak = (racer.coinStreak ?? 0) + 1;
        racer.coinStreakT = 2.4;
        if (racer.coinStreak % 5 === 0) {
          racer.boostTier = Math.max(racer.boostTier, 1);
          racer.boostT = Math.max(racer.boostT, 0.55);
          hooks.onCoinStreak?.(racer, racer.coinStreak);
        }
        hooks.onCoin?.(racer, coin, magnetised && !drivenOver);
      }
    }
  }

  // Oil slicks: age them, then check every racer rolling through.
  game.oilSlicks = game.oilSlicks.filter((slick) => {
    slick.age += dt;
    if (slick.graceT > 0) slick.graceT -= dt;
    return slick.age < 26;
  });
  for (const slick of game.oilSlicks) {
    for (const racer of racers) {
      if (racer.finished || racer.spinT > 0) continue;
      if (racer.id === slick.ownerId && slick.graceT > 0) continue;
      if (Math.abs(racer.totalDist - slick.totalDist) < 200 &&
          Math.abs(racer.offset - slick.offset) < 0.36) {
        if (racer.shieldT > 0) {
          // The bubble pops the slick and converts the save into a
          // short boost — defence that still moves you forward.
          racer.shieldT = 0;
          racer.boostTier = Math.max(racer.boostTier, 1);
          racer.boostT = Math.max(racer.boostT, 0.6);
          slick.age = 999;
          hooks.onShieldBlock?.(racer);
        } else if (startSpin(racer)) {
          slick.age = 999;
          hooks.onSpin?.(racer, slick);
        }
      }
    }
  }
  game.oilSlicks = game.oilSlicks.filter((slick) => slick.age < 26);
}
