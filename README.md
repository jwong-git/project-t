# Project T

Cycle 1: a boss-rush battle demo that runs in the browser. Four characters, three battles, one boss.

## Builds

| Build | Where | Tests | Command |
|---|---|---|---|
| DEV | Local only, never pushed | No | `npm run build:dev` |
| Beta | `beta` branch | GitHub Actions | `npm run build` |
| Release | `main` branch, with a release package | GitHub Actions | `npm run build:release` |

Each command writes one HTML file to `dist/`. Open it in a browser to play. The version number comes from `package.json`.

## Change the numbers

All rules and numbers are in `src/data/`, apart from the code:

| File | Holds |
|---|---|
| `units.json` | HP, MP, ATK, MAG, DEF, RES, SPD, MOV and base delay of each unit |
| `abilities.json` | Power %, delay %, cost, shape and range of each action, and the gems it needs |
| `gems.json` | Elements, slots, stat values, Greater gems and how many gems each battle gives |
| `rules.json` | Turn delay, CP, Ultimate gauge, bubbles, healing between battles |
| `battles.json` | Arena shape, obstacles, enemies, how much stronger they get and starting places |

Distances are in metres. After a change, run `npm run sim` to see how hard the battles are when the AI plays both sides. `npm run sim -- 100 beginner` plays like a beginner instead of perfectly; check both. Both use random gems; add `none` for a run without gems, or `all` to unlock every ability.

## Code

- `src/engine/`: battle rules, gems, movement and enemy AI. Draws nothing.
- `src/ui/`: drawing, camera, gem screen, panels, mouse, touch and keyboard. The two fonts in `fonts/` are open source (licences beside them) and go inside the built file.
- `test/`: rule tests, automatic battles, and the game played in a real browser. `fixtures/v0.2.0.json` holds the data and results of v0.2.0: with empty slots, today's rules must replay them exactly.

The gem screen has a test tool that unlocks every ability. It is in DEV and Beta builds only.

`npm ci` installs the tools (Node 22 or newer) and `npm test` runs everything. The browser tests use your installed Chrome, or the one named in `CHROME_PATH`.
