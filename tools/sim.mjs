// Balance check: the AI plays full three-battle runs for both sides.
// Usage: node tools/sim.mjs [runs]
import { data } from '../src/data/index.js';
import { playRun } from '../test/autoplay.js';

const runs = Number(process.argv[2]) || 40;
const rows = data.battles.map((b) => ({ battle: b.name, played: 0, won: 0, turns: 0, 'party HP left %': 0 }));
for (let seed = 1; seed <= runs; seed++) {
  for (const b of playRun(seed, 'smart')) {
    const row = rows[b.index];
    const heroes = b.units.filter((u) => u.side === 'hero');
    row.played++;
    row.won += b.result === 'win' ? 1 : 0;
    row.turns += b.turns;
    row['party HP left %'] += (100 * heroes.reduce((s, u) => s + u.hp, 0)) / heroes.reduce((s, u) => s + u.stats.HP, 0);
  }
}
for (const row of rows) for (const key of ['turns', 'party HP left %']) row[key] = Math.round(row[key] / Math.max(1, row.played));
console.table(rows);
console.log(`Full runs cleared: ${rows.at(-1).won} of ${runs}`);
