// hud.js — the heads-up display: lap counter with best-lap delta,
// race clock, position with neighbour gaps, live standings with
// position-change arrows, item slot, speedometer, coin count and
// streak, drift-charge bar, minimap, centre messages and the results
// table. DOM for crisp text; the minimap is a small canvas tracing
// the circuit outline.

import { MAX_SPEED, SEGMENT_LENGTH, TOTAL_LAPS } from "./track.js";
import { formatDelta, formatTime, gapToLeader, neighbourGaps, ordinal } from "./race-state.js";
import { driftChargeFraction } from "./physics.js";
import { ITEM_DEFS, itemIconSvg } from "./items.js";

const $ = (id) => document.getElementById(id);
const ROULETTE_ICONS = ["turbo", "oil", "shield", "magnet"];

export function createHud() {
  const els = {
    lapValue: $("hud-lap-value"),
    clock: $("hud-clock"),
    bestLap: $("hud-best-lap"),
    positionValue: $("hud-position-value"),
    gaps: $("hud-gaps"),
    standings: $("hud-standings"),
    itemCard: $("hud-item"),
    itemIcon: $("hud-item-icon"),
    itemLabel: $("hud-item-label"),
    speedValue: $("hud-speed-value"),
    coinCount: $("hud-coin-count"),
    coinStreak: $("hud-coin-streak"),
    driftBar: $("hud-drift"),
    driftFill: $("hud-drift-fill"),
    minimap: $("hud-minimap"),
    message: $("hud-message"),
    submessage: $("hud-submessage"),
    countdown: $("hud-countdown"),
    status: $("status"),
  };
  let messageUntil = 0;
  let lastStandingsKey = "";
  let lastItemKey = "";

  function showMessage(text, sub = "", seconds = 2.2, now = 0) {
    els.message.textContent = text;
    els.submessage.textContent = sub;
    messageUntil = now + seconds;
    els.status.textContent = text + (sub ? " " + sub : "");
  }

  function setCountdown(text, isGo = false) {
    els.countdown.textContent = text;
    els.countdown.classList.toggle("go", isGo);
  }

  function update(game) {
    const { player, standings } = game;
    els.lapValue.innerHTML =
      `${Math.min(player.lap, TOTAL_LAPS)}<span class="hud-dim">/${TOTAL_LAPS}</span>`;
    els.clock.textContent = formatTime(player.finished ? player.finishTime : game.raceTime);
    // Best lap, with the last lap's delta against it when both exist:
    // green means the last lap was the personal best.
    if (player.bestLapTime) {
      const delta = player.lastLapDelta !== null && player.lastLapTime !== player.bestLapTime
        ? ` <span class="lap-delta ${player.lastLapDelta < 0 ? "good" : "bad"}">${formatDelta(player.lastLapDelta)}</span>`
        : player.lastLapTime === player.bestLapTime
          ? ` <span class="lap-delta good">PB</span>` : "";
      els.bestLap.innerHTML = "BEST " + formatTime(player.bestLapTime) + delta;
    } else {
      els.bestLap.textContent = player.lastLapTime
        ? "LAST " + formatTime(player.lastLapTime) : "";
    }
    const pos = player.position;
    const suffix = ordinal(pos).replace(String(pos), "");
    els.positionValue.innerHTML =
      `${pos}<span class="hud-suffix">${suffix}</span><span class="hud-dim">/8</span>`;

    // Neighbour gaps: who is catchable, who is coming.
    const gaps = neighbourGaps(player, standings);
    const aheadText = gaps.ahead === null ? "LEADING"
      : `▲ ${gaps.aheadName} +${gaps.ahead.toFixed(1)}`;
    const behindText = gaps.behind === null ? ""
      : `▼ ${gaps.behindName} -${gaps.behind.toFixed(1)}`;
    els.gaps.textContent = behindText ? `${aheadText} · ${behindText}` : aheadText;

    els.speedValue.textContent =
      String(Math.round(player.speed / MAX_SPEED * 184));
    els.coinCount.textContent = String(player.coins);
    els.coinStreak.textContent = player.coinStreak >= 3
      ? `×${player.coinStreak} STREAK` : "";

    // Drift charge bar: fills to the blue tier at half, orange at
    // full, and changes colour with the banked tier.
    const fraction = driftChargeFraction(player);
    els.driftBar.classList.toggle("active", player.drifting || player.boostT > 0);
    els.driftFill.style.width = (player.boostT > 0 ? 100 : fraction * 100) + "%";
    els.driftFill.className = player.boostT > 0
      ? (player.boostTier >= 2 ? "tier-2" : "tier-1")
      : player.driftTier >= 2 ? "tier-2"
      : player.driftTier >= 1 ? "tier-1" : "charging";

    // Standings rebuild only when the order (or gaps) visibly change.
    // A fresh position change shows an arrow for a few seconds.
    const leader = standings[0];
    const key = standings.map((r) => r.id).join(",") +
      Math.floor(game.raceTime * 2) +
      standings.map((r) => r.positionDeltaT < 4 ? r.positionDelta : 0).join(",");
    if (key !== lastStandingsKey) {
      lastStandingsKey = key;
      els.standings.innerHTML = standings.map((racer, i) => {
        const gap = i === 0 ? "—"
          : "+" + gapToLeader(racer, leader, game.track).toFixed(1);
        const arrow = racer.positionDeltaT < 4 && racer.positionDelta !== 0
          ? `<span class="pos-arrow ${racer.positionDelta > 0 ? "up" : "down"}">` +
            `${racer.positionDelta > 0 ? "▲" : "▼"}${Math.abs(racer.positionDelta)}</span>`
          : "";
        const fast = game.fastestLap === racer ? `<span class="fast-lap">FL</span>` : "";
        return `<li class="${racer.isPlayer ? "me" : ""}">` +
          `<span>${i + 1}</span><span class="dot" style="background:${racer.body}"></span>` +
          `<span>${racer.name}</span>${arrow}${fast}<span class="gap">${gap}</span></li>`;
      }).join("");
    }

    // Item slot: roulette cycles icons, then settles on the draw.
    let itemKey, iconItem, label;
    if (player.itemRouletteT > 0) {
      iconItem = ROULETTE_ICONS[
        Math.floor(game.time * 11) % ROULETTE_ICONS.length];
      label = "DRAWING…";
      itemKey = "rolling:" + iconItem;
    } else if (player.item) {
      iconItem = player.item;
      label = ITEM_DEFS[player.item].label;
      itemKey = player.item;
    } else if (player.shieldT > 0) {
      iconItem = "shield";
      label = "SHIELD UP";
      itemKey = "shield-up";
    } else if (player.magnetT > 0) {
      iconItem = "magnet";
      label = "MAGNET ON";
      itemKey = "magnet-on";
    } else {
      iconItem = null;
      label = "NO ITEM";
      itemKey = "none";
    }
    if (itemKey !== lastItemKey) {
      lastItemKey = itemKey;
      els.itemIcon.innerHTML = itemIconSvg(iconItem);
      els.itemLabel.textContent = label;
      els.itemCard.classList.toggle("rolling", player.itemRouletteT > 0);
    }

    if (game.time > messageUntil) {
      if (els.message.textContent) {
        els.message.textContent = "";
        els.submessage.textContent = "";
      }
    }
    drawMinimap(els.minimap, game);
  }

  return { update, showMessage, setCountdown };
}

/** Circuit outline with a dot per kart; the player gets a white ring. */
function drawMinimap(canvas, game) {
  const ctx = canvas.getContext("2d");
  const { width, height } = canvas;
  const { track } = game;
  ctx.clearRect(0, 0, width, height);
  const px = (p) => [p.x * width, p.y * height];

  // Sandy shortcut arc, highlighted under the main outline.
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(232,201,138,0.95)";
  ctx.lineWidth = 7;
  ctx.beginPath();
  for (let i = track.shortcut.from; i <= track.shortcut.to; i++) {
    const [x, y] = px(track.outline[i]);
    if (i === track.shortcut.from) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();

  ctx.strokeStyle = "rgba(255,247,234,0.92)";
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  track.outline.forEach((point, i) => {
    const [x, y] = px(point);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.stroke();

  // Start/finish tick.
  const [sx, sy] = px(track.outline[0]);
  ctx.fillStyle = "#ffd166";
  ctx.fillRect(sx - 5, sy - 2, 10, 4);

  const totalSegments = track.segments.length;
  for (const racer of game.racers) {
    const index = ((Math.floor(racer.totalDist / SEGMENT_LENGTH) %
      totalSegments) + totalSegments) % totalSegments;
    const [x, y] = px(track.outline[index]);
    ctx.fillStyle = racer.body;
    ctx.beginPath();
    ctx.arc(x, y, racer.isPlayer ? 6 : 4.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = racer.isPlayer ? "#ffffff" : "rgba(255,255,255,0.75)";
    ctx.lineWidth = racer.isPlayer ? 2.6 : 1.6;
    ctx.stroke();
  }
}

const TROPHY_SVG = `<svg viewBox="0 0 100 100">
  <path d="M28 12 h44 v22 a22 22 0 0 1 -44 0 Z" fill="#ffc93c"/>
  <path d="M28 18 H14 a14 14 0 0 0 16 16 M72 18 h14 a14 14 0 0 1 -16 16"
    fill="none" stroke="#ffc93c" stroke-width="7"/>
  <rect x="44" y="54" width="12" height="14" fill="#d98a00"/>
  <rect x="32" y="68" width="36" height="9" rx="3" fill="#8a5a00"/>
  <path d="M50 22 l4.2 8.6 9.5 1.4 -6.9 6.7 1.6 9.4 -8.4-4.4 -8.4 4.4 1.6-9.4 -6.9-6.7 9.5-1.4 Z"
    fill="#fff3d6"/>
</svg>`;

/** Fill and show the finish panel from the final standings. */
export function showResults(game) {
  const { player, standings, track } = game;
  const winner = standings[0];
  $("results-trophy").innerHTML = TROPHY_SVG;
  $("results-title").textContent =
    player.position === 1 ? "YOU WIN!" : `FINISHED ${ordinal(player.position).toUpperCase()}`;
  $("results-subtitle").textContent = player.position === 1
    ? "Golden hour, golden trophy. The lighthouse salutes you."
    : `${winner.name} takes the sunset crown — run it back?`;
  $("results-body").innerHTML = standings.map((racer, i) => {
    const time = racer.finished
      ? (i === 0 ? formatTime(racer.finishTime)
        : "+" + (racer.finishTime - winner.finishTime).toFixed(2))
      : "+" + gapToLeader(racer, winner, track).toFixed(1) + " (est.)";
    const fl = game.fastestLap === racer ? ` <span class="fast-lap">FL</span>` : "";
    return `<tr class="${racer.isPlayer ? "me" : ""}">` +
      `<td>${i + 1}</td>` +
      `<td><span class="dot" style="background:${racer.body}"></span>${racer.name}${fl}</td>` +
      `<td>${time}</td>` +
      `<td>${racer.bestLapTime ? formatTime(racer.bestLapTime) : "--:--.--"}</td></tr>`;
  }).join("");
  // Your race in one line: places gained, drift boosts, top speed.
  const stats = game.stats;
  $("results-stats").textContent =
    `Places gained ${player.placesGained} · best ${ordinal(player.bestPosition)} · ` +
    `drift boosts ${stats.driftBoosts} · items ${stats.itemsUsed} · ` +
    `coins ${stats.coins} · top speed ${Math.round(stats.topSpeedKmh)} km/h`;
  $("results").classList.remove("hidden");
}

export function hideResults() {
  $("results").classList.add("hidden");
}
