// main.js — Sunset Kart GP entry point and race director.
//
// Owns the game state machine (menu → countdown → racing → finished,
// plus pause), the fixed-step simulation loop, particle and sound
// cues, the race-story narration (overtakes, fastest laps, coin
// streaks), and the window.__kartGP debug interface used by scripted
// playtests. The systems themselves live in their own modules:
// track, physics, ai-drivers, items, race-state, render-*, hud,
// input and audio.

import { buildTrack, makeRng, MAX_SPEED, TOTAL_LAPS } from "./track.js";
import {
  createRacers, computeStandings, updateLapProgress,
  updatePositionTracking, fastestLapHolder, formatTime, ordinal,
} from "./race-state.js";
import { updatePlayerKart, resolveKartContact } from "./physics.js";
import { updateAiKart, autopilotInput } from "./ai-drivers.js";
import { updateItems, useItem, ITEM_DEFS } from "./items.js";
import { renderWorld } from "./render-road.js";
import { createParticles } from "./render-karts.js";
import { createHud, showResults, hideResults } from "./hud.js";
import { createInput } from "./input.js";
import { createAudio } from "./audio.js";

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const WIDTH = canvas.width;
const HEIGHT = canvas.height;
const STEP = 1 / 60;

const urlSeed = Number(new URLSearchParams(location.search).get("seed"));
let seedCounter = Number.isFinite(urlSeed) && urlSeed > 0 ? urlSeed : 20261223;

const hud = createHud();
const audio = createAudio();
const particles = createParticles();

const freshStats = () => ({
  itemsUsed: 0, oilDrops: 0, spins: 0, coins: 0, driftBoosts: 0,
  overtakes: 0, drafts: 0, topSpeedKmh: 0,
});

const game = {
  state: "menu",          // menu | countdown | racing | paused | finished
  time: 0,                // wall-clock animation time
  raceTime: 0,            // seconds since GO
  countdownT: 0,
  countdownLights: 0,     // gantry lights: 0 off, 1-3 red, 4 green
  cameraBlend: 0,         // 0 = wide grid shot, 1 = chase camera
  skyOffset: 0,
  hillOffset: 0,
  autopilot: false,
  timeScale: 1,
  oilSlicks: [],
  stats: freshStats(),
  track: null,
  racers: [],
  player: null,
  standings: [],
  fastestLap: null,       // racer holding the race's fastest lap
  rng: makeRng(seedCounter),
  lastKartScreens: new Map(),
  finishShownAt: null,
  lastOvertakeMsgAt: -99,
  lastBumpAt: -99,
};

function resetRace(seed) {
  game.rng = makeRng(seed);
  game.track = buildTrack(game.rng);
  game.racers = createRacers(game.rng);
  game.player = game.racers.find((racer) => racer.isPlayer);
  game.standings = computeStandings(game.racers);
  game.fastestLap = null;
  game.oilSlicks = [];
  game.raceTime = 0;
  game.countdownT = 0;
  game.countdownLights = 0;
  game.cameraBlend = 0;
  game.finishShownAt = null;
  game.lastOvertakeMsgAt = -99;
  game.stats = freshStats();
}

function startRace() {
  audio.unlock();
  resetRace(seedCounter);
  game.state = "countdown";
  document.getElementById("menu").classList.add("hidden");
  document.getElementById("pause").classList.add("hidden");
  hideResults();
  hud.setCountdown("");
  hud.showMessage("", "3 laps · 8 karts · watch for the sand cut", 2.6, game.time);
}

function restartRace() {
  seedCounter += 1;
  startRace();
}

function togglePause() {
  if (game.state === "racing" || game.state === "countdown") {
    game.stateBeforePause = game.state;
    game.state = "paused";
    document.getElementById("pause").classList.remove("hidden");
  } else if (game.state === "paused") {
    resumeRace();
  }
}

function resumeRace() {
  if (game.state !== "paused") return;
  game.state = game.stateBeforePause ?? "racing";
  document.getElementById("pause").classList.add("hidden");
}

// Sound, message and particle cues from the simulation systems.
const hooks = {
  onDriftTier(tier) { audio.driftTier(tier); },
  onBoost(tier, chained) {
    audio.boost();
    game.stats.driftBoosts += 1;
    hud.showMessage(chained ? "CHAINED BOOST!" :
      tier >= 2 ? "ORANGE BOOST!" : "BOOST!", "", 0.9, game.time);
  },
  onDraft(racer) {
    if (racer.isPlayer) {
      game.stats.drafts += 1;
      hud.showMessage("SLIPSTREAM!", "Pull out and slingshot past", 1.0, game.time);
    }
  },
  onAiMistake(racer) {
    if (Math.abs(racer.totalDist - game.player.totalDist) < 9000) {
      hud.showMessage(`${racer.name} RUNS WIDE!`, "", 1.2, game.time);
    }
  },
  onItemBox(racer) { if (racer.isPlayer) audio.itemBox(); },
  onItemReady(racer) {
    if (racer.isPlayer) {
      audio.itemReady();
      hud.showMessage(ITEM_DEFS[racer.item].label, "Shift or click to use", 1.1, game.time);
    }
  },
  onCoin(racer, coin, magnetised) {
    if (racer.isPlayer) {
      audio.coin(racer.coinStreak);
      game.stats.coins += 1;
      spawnAtPlayer({ count: magnetised ? 10 : 5, color: "rgba(255,201,60,0.95)",
        speed: 90, size: 6, life: 0.55, gravity: -140 });
    }
  },
  onCoinStreak(racer, streak) {
    if (racer.isPlayer) {
      audio.coinStreak();
      hud.showMessage(`COIN STREAK ×${streak}!`, "Streak boost banked", 1.2, game.time);
    }
  },
  onTurbo(racer) {
    if (racer.isPlayer) { audio.boost(); }
    game.stats.itemsUsed += 1;
  },
  onOilDrop(racer) {
    game.stats.itemsUsed += 1;
    game.stats.oilDrops += 1;
    if (racer.isPlayer) audio.oilDrop();
  },
  onShield(racer) {
    game.stats.itemsUsed += 1;
    if (racer.isPlayer) audio.shield();
  },
  onMagnet(racer) {
    game.stats.itemsUsed += 1;
    if (racer.isPlayer) audio.shield();
  },
  onShieldBlock(racer) {
    if (racer.isPlayer) {
      audio.shieldBlock();
      hud.showMessage("SHIELD BLOCKED IT!", "Save converted to boost", 1.4, game.time);
    }
  },
  onSpin(racer) {
    game.stats.spins += 1;
    if (racer.isPlayer) {
      audio.spin();
      hud.showMessage("SPUN OUT!", "One full turn — shake it off", 1.6, game.time);
    } else if (Math.abs(racer.totalDist - game.player.totalDist) < 9000) {
      hud.showMessage(`${racer.name} SPUN OUT!`, "", 1.3, game.time);
    }
    const screen = game.lastKartScreens.get(racer.id);
    if (screen) {
      particles.spawn(screen.x, screen.y - screen.w * 0.3, {
        count: 16, color: "rgba(200,190,230,0.85)", speed: 150,
        size: screen.w * 0.07, life: 0.8, gravity: -40,
      });
    }
  },
  onSandSpray() {
    spawnAtPlayer({ count: 2, color: "rgba(232,201,138,0.9)",
      speed: 170, size: 8, life: 0.5, gravity: 260, angle: Math.PI / 2,
      spread: 1.6 });
  },
  onGrassSpray() {
    spawnAtPlayer({ count: 2, color: "rgba(140,190,110,0.85)",
      speed: 150, size: 7, life: 0.45, gravity: 300, angle: Math.PI / 2,
      spread: 1.8 });
  },
};

function spawnAtPlayer(options) {
  const screen = game.lastKartScreens.get(game.player.id);
  if (!screen) return;
  particles.spawn(screen.x, screen.y - screen.w * 0.18, options);
}

const input = createInput(canvas, {
  onFirstGesture: () => audio.unlock(),
  onUseItem: () => {
    if (game.state === "racing") useItem(game.player, game, hooks);
  },
  onPause: togglePause,
  onRestart: () => { if (game.state !== "menu") restartRace(); },
  onMute: () => {
    const muted = audio.toggleMute();
    hud.showMessage(muted ? "SOUND OFF" : "SOUND ON", "", 0.9, game.time);
  },
  onConfirm: () => {
    if (game.state === "menu" || game.state === "finished") startRace();
    else if (game.state === "paused") resumeRace();
  },
});

document.getElementById("menu-start").addEventListener("click", startRace);
document.getElementById("results-again").addEventListener("click", restartRace);
document.getElementById("pause-resume").addEventListener("click", resumeRace);
document.getElementById("pause-restart").addEventListener("click", restartRace);

/** Narrate confirmed position changes involving the player. */
function narratePositionChanges(events) {
  for (const { racer, from, to } of events) {
    if (!racer.isPlayer || game.state !== "racing") continue;
    if (game.raceTime - game.lastOvertakeMsgAt < 2.2) continue;
    game.lastOvertakeMsgAt = game.raceTime;
    if (to < from) {
      game.stats.overtakes += from - to;
      audio.overtake(true);
      hud.showMessage(
        to === 1 ? "INTO THE LEAD!" : `UP TO ${ordinal(to).toUpperCase()}!`,
        to === 1 ? "Defend the sunset crown" : "", 1.3, game.time);
    } else if (game.raceTime > 6) {
      audio.overtake(false);
      hud.showMessage(`DOWN TO ${ordinal(to).toUpperCase()}`,
        "The slipstream is your friend", 1.2, game.time);
    }
  }
}

/** One fixed simulation step. */
function simulate(dt) {
  game.time += dt;

  if (game.state === "countdown") {
    game.countdownT += dt;
    const stage = Math.floor(game.countdownT / 0.85); // 0,1,2 reds, 3 = GO
    const lights = Math.min(3, stage + 1);
    if (game.countdownT < 2.55 && lights !== game.countdownLights) {
      game.countdownLights = lights;
      hud.setCountdown(String(4 - lights));
      audio.countdownBeep(false);
    }
    // Camera sweeps from the grid shot down behind the player.
    game.cameraBlend = Math.min(1, Math.max(0, (game.countdownT - 1.5) / 1.05));
    if (game.countdownT >= 2.55) {
      game.state = "racing";
      game.countdownLights = 4;
      game.cameraBlend = 1;
      hud.setCountdown("GO!", true);
      audio.countdownBeep(true);
      setTimeout(() => hud.setCountdown(""), 750);
      setTimeout(() => { game.countdownLights = 0; }, 1600);
    }
    return;
  }

  if (game.state !== "racing" && game.state !== "finished") return;
  game.raceTime += dt;

  // Player: keyboard/gamepad, or the autopilot for scripted
  // playtests. After finishing, the autopilot cruises the kart home
  // behind the panel.
  let playerInput = input;
  if (game.autopilot || game.state === "finished") {
    playerInput = autopilotInput(game.player, game);
    if (playerInput.useItem && game.state === "racing") {
      useItem(game.player, game, hooks);
    }
  }
  updatePlayerKart(game.player, playerInput, game.track, dt, hooks, game.racers);
  game.stats.topSpeedKmh = Math.max(game.stats.topSpeedKmh,
    game.player.speed / MAX_SPEED * 184);

  for (const racer of game.racers) {
    if (!racer.isPlayer) updateAiKart(racer, game, dt, hooks);
  }
  const contacts = resolveKartContact(game.racers);
  if (contacts.some(([a, b]) => a.isPlayer || b.isPlayer) &&
      game.time - game.lastBumpAt > 0.5) {
    game.lastBumpAt = game.time;
    audio.bump();
  }
  updateItems(game, dt, hooks);
  game.standings = computeStandings(game.racers);
  narratePositionChanges(updatePositionTracking(game.racers, dt));

  for (const racer of game.racers) {
    const event = updateLapProgress(racer, game.track, game.raceTime);
    // Fastest-lap bookkeeping for the whole field.
    if (racer.justSetBestLap) {
      const holder = fastestLapHolder(game.racers);
      if (holder === racer && game.fastestLap !== racer &&
          racer.lap >= 2 && game.state === "racing") {
        game.fastestLap = racer;
        if (racer.isPlayer) {
          audio.fastestLap();
          hud.showMessage("FASTEST LAP!", formatTime(racer.bestLapTime), 1.8, game.time);
        } else if (Math.abs(racer.totalDist - game.player.totalDist) < 14000) {
          hud.showMessage(`${racer.name} FASTEST LAP`,
            formatTime(racer.bestLapTime), 1.4, game.time);
        }
      } else if (holder) {
        game.fastestLap = holder;
      }
    }
    if (!event || !racer.isPlayer) continue;
    if (event === "lap") {
      audio.lap(false);
      hud.showMessage(`LAP ${racer.lap}`,
        racer.lastLapTime ? "Last lap " + formatTime(racer.lastLapTime) : "",
        1.8, game.time);
    } else if (event === "final-lap") {
      audio.lap(true);
      hud.showMessage("FINAL LAP!",
        racer.lastLapTime ? "Last lap " + formatTime(racer.lastLapTime) : "",
        2.2, game.time);
    } else if (event === "finish") {
      game.state = "finished";
      game.finishShownAt = game.time + 1.1;
      audio.finishFanfare();
      hud.showMessage("FINISH!", `You crossed ${ordinal(racer.position)}`, 2.4, game.time);
      spawnConfetti();
    }
  }

  if (game.state === "finished" && game.finishShownAt !== null &&
      game.time >= game.finishShownAt) {
    game.finishShownAt = null;
    game.standings = computeStandings(game.racers);
    showResults(game);
  }

  // Ambient particles: drift smoke and boost sparks.
  const player = game.player;
  if (player.drifting && player.speed > MAX_SPEED * 0.3) {
    spawnAtPlayer({ count: 3, color: "rgba(240,235,245,0.75)",
      speed: 90, size: 13, life: 0.75, gravity: -70, grow: 26 });
  }
  if (player.boostT > 0) {
    spawnAtPlayer({ count: 3,
      color: player.boostTier >= 2 ? "rgba(255,150,60,0.95)" : "rgba(110,200,255,0.95)",
      speed: 260, size: 7, life: 0.4, gravity: 0, angle: Math.PI / 2, spread: 0.7 });
  }
}

function spawnConfetti() {
  const colors = ["#ffd166", "#ff5d9e", "#4fc3f7", "#2fbf71", "#ff6b35"];
  for (let i = 0; i < 5; i++) {
    particles.spawn(WIDTH * (0.2 + i * 0.15), HEIGHT * 0.3, {
      count: 26, color: colors[i], speed: 330, size: 7,
      life: 1.6, gravity: 380, spread: Math.PI * 2, grow: -2,
    });
  }
}

// Main loop: fixed-step simulation, render every animation frame.
let lastTimestamp = performance.now();
let accumulator = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const realDt = Math.min(0.1, (now - lastTimestamp) / 1000);
  lastTimestamp = now;
  input.poll();
  if (game.state !== "paused") {
    accumulator += realDt * game.timeScale;
    let steps = 0;
    while (accumulator >= STEP && steps < 24) {
      simulate(STEP);
      accumulator -= STEP;
      steps++;
    }
    if (steps >= 24) accumulator = 0;
    particles.update(realDt * Math.min(game.timeScale, 2));
  }
  const { kartScreens } = renderWorld(ctx, game, WIDTH, HEIGHT,
    game.state === "paused" ? 0 : realDt);
  game.lastKartScreens = kartScreens;
  particles.draw(ctx);
  hud.update(game);
  audio.setEngine(
    game.player.speed / MAX_SPEED,
    game.player.drifting,
    game.state === "racing" || game.state === "finished",
    game.player.drafting);
}

// Boot onto the grid behind the title menu.
resetRace(seedCounter);
requestAnimationFrame(frame);

// Debug / playtest interface: real race state, scripted driving.
window.__kartGP = {
  version: "1.1.0",
  startRace,
  restartRace,
  setAutopilot(enabled) { game.autopilot = Boolean(enabled); },
  setTimeScale(scale) { game.timeScale = Math.max(0.1, Math.min(12, scale)); },
  useItem() { return useItem(game.player, game, hooks); },
  getState() {
    const player = game.player;
    return {
      state: game.state,
      raceTime: game.raceTime,
      countdownLights: game.countdownLights,
      cameraBlend: game.cameraBlend,
      totalLaps: TOTAL_LAPS,
      fastestLap: game.fastestLap ? game.fastestLap.name : null,
      player: {
        position: player.position,
        bestPosition: player.bestPosition,
        placesGained: player.placesGained,
        lap: player.lap,
        speed: player.speed,
        speedPercent: player.speed / MAX_SPEED,
        offset: player.offset,
        totalDist: player.totalDist,
        item: player.item,
        itemRoulette: player.itemRouletteT > 0,
        coins: player.coins,
        coinStreak: player.coinStreak,
        drifting: player.drifting,
        driftTier: player.driftTier,
        boostTier: player.boostT > 0 ? player.boostTier : 0,
        drafting: player.drafting,
        shield: player.shieldT > 0,
        magnet: player.magnetT > 0,
        spinning: player.spinT > 0,
        spinCount: player.spinCount,
        onSand: player.onSand,
        offroad: player.offroad,
        finished: player.finished,
        finishTime: player.finishTime,
        bestLapTime: player.bestLapTime,
        lastLapTime: player.lastLapTime,
      },
      standings: game.standings.map((racer) => ({
        name: racer.name,
        position: racer.position,
        lap: racer.lap,
        totalDist: racer.totalDist,
        item: racer.item,
        drafting: racer.drafting,
        spinning: racer.spinT > 0,
        spinCount: racer.spinCount,
        finished: racer.finished,
        finishTime: racer.finishTime,
        bestLapTime: racer.bestLapTime,
      })),
      oilSlicks: game.oilSlicks.length,
      oilSlicksAhead: game.oilSlicks.filter((slick) =>
        slick.totalDist > player.totalDist &&
        slick.totalDist - player.totalDist < 12000).length,
      stats: { ...game.stats },
    };
  },
};
