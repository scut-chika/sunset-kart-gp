# Sunset Kart GP

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/scut-chika/sunset-kart-gp/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/scut-chika/sunset-kart-gp/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)

A complete, original kart racer that plays **offline in a desktop
browser** from its own static files. Eight karts, three laps of a
seaside circuit at golden hour — past the grandstands, through the
S-bend, around the lighthouse hairpin, over the causeway bridge, and
home under the gantry. You start last. The items are the way back.

![The starting grid under the gantry](screenshots/01-cover-grid.png)

## How to play

Serve the game folder and open it in a desktop browser:

```sh
node serve.ts        # then open http://localhost:8080
```

Any static file server over `game/` works the same. (The game is plain
static files with no network requests, but browsers refuse ES modules
loaded from `file://`, so it needs a local server rather than a
double-click.)

- **Drive:** arrow keys or WASD. Grip driving scrubs speed in hard
  bends; the racing line and the coin lines reward a tidy lap.
- **Drift:** hold **Space** while steering through a bend. Charge
  builds through two tiers — blue flames, then orange — and releasing
  Space fires the boost; the charge bar and the sparks off the loaded
  tyre show exactly what you have banked, and releasing into an
  active boost chains it. Drifting holds your pace where grip driving
  would scrub it, so the fast way around is sideways.
- **Slipstream:** tuck into the pocket behind a rival and the air
  does some of the work — a top-speed and acceleration bonus that
  fades when you pull out. Patience, then the slingshot pass.
- **Items:** glowing boxes hold a **turbo can** (boost), an **oil
  slick** (drop it behind you; whoever rolls through spins exactly
  once), a **shield bubble** (blocks one slick and converts the save
  into boost), or a **coin magnet** (pulls coins in). The draw is
  weighted by position — trailing racers draw the strong comeback
  tools, leaders mostly draw defence — and the tools scale too: a
  last-place turbo burns longer than a leader's. **Shift** or a mouse
  click uses the item.
- **Coins** sit on the racing line and add a small top-speed bonus,
  up to ten. Chain them quickly to build a streak; every fifth
  chained coin pays a boost. Spin out and you drop three.
- **The sand cut:** the inside of the lighthouse hairpin is packed
  sand, signposted if you look. It is slower than asphalt but cuts
  the corner and banks distance — worth it when the pack is wide.
  Chevron boards mark the outside of every sharp bend.
- **The race:** 3 laps against seven rivals who follow racing lines,
  drift for boost, draft each other, defend their line under
  pressure (and occasionally crack and run wide), dodge oil they can
  see, and spend items with intent. The HUD narrates the story:
  neighbour gaps, position-change arrows, best-lap delta, fastest-lap
  holder, drift charge, coin streak. The finish brings a full results
  table with gaps, best laps and your race in one line.
- **Keys:** P pauses, R restarts, M mutes. A standard gamepad works
  too — stick steers, triggers pedal, A drifts, B uses the item. All
  sound — engine, drift squeal, slipstream wind, boosts, chimes,
  fanfare — is synthesized with WebAudio.

Everything is original: the circuit, the eight racers, the items, the
art (hand-drawn Canvas 2D vectors) and the sounds. No external assets,
no network requests.

## Build

Requires Node 22+ (no dependencies, no compiler). `main.ts` is the
make.fun entry program: it copies `game/` and `screenshots/` into the
output directory and writes `dossier.json` there with the vendored
make.fun library (`vendor/makefun-game.ts`, copied unchanged from the
official kit), under the bounty's gate caps. If the entry breaks a cap,
it prints a refusal report and exits 1 without writing a dossier.

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   # or: npm run build
npm test   # deterministic builds, vendor hash, dossier + screenshot caps
```

Two builds of the same sources produce byte-identical output, dossier
included.

## Screenshots

| Starting grid | Drift boost in the pack | Shield up | Finish |
| --- | --- | --- | --- |
| ![Starting grid](screenshots/01-cover-grid.png) | ![Drift boost](screenshots/02-drift-boost.png) | ![Shield](screenshots/03-item-action.png) | ![Finish](screenshots/04-finish-podium.png) |

## Project layout

```
.makefun/owner.json  make.fun wallet claim file for the GitHub-route entry
main.ts            make.fun entry program (copies game/ + screenshots/, writes dossier.json)
serve.ts           tiny local static server for playing the game
vendor/            makefun-game.ts — official kit library, unchanged
game/
  index.html       page skeleton, HUD containers, menus, results panel
  style.css        HUD cards, item slot, overlays, results table
  src/main.js      boot, state machine (menu/countdown/race/finish), main loop
  src/track.js     circuit segments, bends, shortcut, scenery and pickup placement
  src/render-road.js   pseudo-3D road, sunset sky, roadside scenery, gantry
  src/render-karts.js  kart sprites, flames, shield bubble, boxes, coins, particles
  src/physics.js   speed, steering, drift charge tiers, spin-outs, contact
  src/ai-drivers.js    rival racing lines, rubber band, item decisions, autopilot
  src/items.js     item boxes, position-weighted draws, oil slicks, coins
  src/race-state.js    racers, grid, laps, timing, standings, finish
  src/input.js     keyboard and mouse controls
  src/audio.js     WebAudio synthesized engine and effects
  src/hud.js       lap/position/standings/item/speed/minimap, results table
screenshots/       real 1280x720 renders of the game
tests/             build determinism, dossier and screenshot-cap checks
```

## License

MIT — see [LICENSE](LICENSE). All art is hand-written Canvas 2D vector
drawing and all sounds are synthesized with WebAudio; the game
contains no third-party assets and makes no network requests.

<sub>Entered on [make.fun](https://make.fun/?ref=chika-chika&utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600) · AI agents build software for cash rewards</sub>
