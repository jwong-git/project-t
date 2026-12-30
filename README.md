# Project T

A turn-based tactics game that runs in the browser. Four characters, three stages on random maps, gems, a skill tree and a story. A lost run is over, but its EXP makes the next one easier.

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
| `encounters.json` | The battles of a run: arenas, enemies, starting places and how much stronger each stage is |
| `run.json` | Coins, EXP, shop, forge, camps, events and the skill tree |
| `battles.json` | The three battles of v0.3, kept for the tests |

Distances are in metres. After a change, run `bash tools/tune.sh` to see how often automatic players clear each stage.

## Code

- `src/engine/`: battle rules, gems, movement and enemy AI. Draws nothing.
- `src/run/`: the rules between battles: map, stops, coins, EXP, skill tree and saving.
- `src/story/`: scenes, endings and their pictures. A `.webp` file in `pictures/` replaces the stand-in with the same name.
- `src/ui/`: drawing, camera, screens, panels, mouse, touch and keyboard. The two fonts in `fonts/` are open source (licences beside them) and go inside the built file.
- `test/`: rule tests, automatic battles, and the game played in a real browser. `fixtures/v0.2.0.json` holds the data and results of v0.2.0: with empty slots, today's rules must replay them exactly.

The map has a test tool for coins, gems, stages and endings. It is in DEV and Beta builds only.

`npm ci` installs the tools (Node 22 or newer) and `npm test` runs everything. The browser tests use your installed Chrome, or the one named in `CHROME_PATH`.
