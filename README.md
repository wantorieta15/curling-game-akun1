# Granite Ghosts — Aurora Curling Club

[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![Node 22](https://img.shields.io/badge/node-22%2B-339933.svg)](https://nodejs.org/)
[![make.fun bounty](https://img.shields.io/badge/make.fun-best%20curling%20game-7c4dff.svg)](https://make.fun/)

A complete top-down curling game in plain canvas 2D — no libraries, no
assets, no network. You are the red skip at a little club under the aurora;
the yellow **Ghosts** have held the ice for a hundred winters. Take it back,
one end at a time.

![Granite Ghosts — title over the sheet](screenshots/1-start.jpg)
![Sweeping a draw home in end 2](screenshots/2-play.jpg)
![End 2 scored: red counts three](screenshots/3-end.jpg)

## How to play

Open `game/index.html` in any modern browser, or serve it:

```sh
node serve.ts        # http://localhost:8734/
```

- **Aim** with the mouse. The dotted line previews your stone's path,
  including its curl, and the dashed ring shows where it would stop.
- **A / D** (or ← / →) chooses the rotation: the stone bends left or right,
  more sharply as it slows — just like real granite on pebbled ice.
- **Hold** the mouse button or SPACE to charge the power meter, **release**
  to deliver. Gentle is a guard, medium is a draw to the house, full meter
  is a takeout.
- **Sweep!** While your stone slides, hold the mouse / SPACE or scrub the
  mouse fast. The brooms polish a shining brush trail ahead of the stone,
  carrying it farther and holding it straighter.
- Closest stone to the button scores, one point for each of your stones
  closer than the opponent's best. **8 stones each per end, 4 ends**, the
  hammer (last stone) passes to the team that didn't score, and a tied
  match goes to an extra end.
- Mind the rules of the sheet: a stone that stops short of the far hog line
  is hogged and removed, and stones over the back line leave play.
- **R** restarts, **M** mutes. Sound is procedural WebAudio — granite
  rumble, broom swish, the crack of a takeout, and a small crowd that
  appreciates a three-ender.

The Ghosts' skip reads the house and picks draws, guards and takeouts,
solving each shot against the same physics you play with — then adds a
human amount of error, so they are beatable but never silly.

## What's inside

| File | Role |
| --- | --- |
| `game/index.html` + `game/style.css` | The page: one canvas, dark clubhouse wall |
| `game/src/main.js` | Match flow and state machine, screenshot tableaux |
| `game/src/world.js` | Sheet geometry, stone physics (friction, curl, collisions), scoring |
| `game/src/render.js` | All painting: aurora, crowd, pebbled ice, house, stones, sweepers, wooden scoreboard |
| `game/src/ai.js` | The Ghosts' skip: draw / guard / takeout planner |
| `game/src/audio.js` | Procedural WebAudio: slide, sweep, clack, cheer |
| `game/src/input.js` | Mouse aim, charge-and-release, sweep-by-hold-or-scrub, keys |
| `game/src/util.js` | Seeded RNG, easing, geometry helpers |
| `main.ts` | Copies `game/` + `screenshots/` to the output dir and builds `dossier.json` |
| `serve.ts` | Tiny static server for local play |
| `shots.json` | The three dossier screenshots and what each one shows |
| `vendor/makefun-game.ts` | make.fun's dossier library (vendored, unmodified) |

Deterministic screenshot modes — `?shot=start`, `?shot=play`, `?shot=end`
(with an optional `&seed=`) — freeze a seeded tableau showing the sheet
from above, the house, both teams' stones, the brush trail, and the
END / HAMMER / SCORE HUD.

## Build the entry

```sh
node main.ts                              # writes to /output
MAKEFUN_OUTPUT_DIR=/tmp/curl-out node main.ts
```

This copies `game/` and `screenshots/` into the output directory and writes
`dossier.json` with the bounty's caps (text 163840 bytes, up to 4
screenshots of 256 KiB, 993 game entries, 48 MiB, 1000-byte paths).

## License

MIT — see [LICENSE](LICENSE).
