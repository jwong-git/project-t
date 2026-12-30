// Balance check: the AI plays full three-battle runs for both sides.
// Usage: node tools/sim.mjs [runs] [player]
// `player`: smart (perfect play), beginner (sensible, but often not the best choice), or careless play as a number: the chance, from 0 to 1, that a character's turn is played at random. Perfect play alone hides how costly mistakes are.
import { data } from '../src/data/index.js';
import { playRun } from '../test/autoplay.js';

const runs = Number(process.argv[2]) || 40;
const policy = Number(process.argv[3]) || process.argv[3] || 'smart';
if (!(policy > 0) && !['smart', 'beginner'].includes(policy)) throw new Error(`Unknown player: ${policy}`);
const fallen = {}; // how often each character is down at the end of the boss fight
const rows = data.battles.map((b) => ({ battle: b.name, played: 0, won: 0, turns: 0, 'party HP left %': 0 }));
for (let seed = 1; seed <= runs; seed++) {
  for (const b of playRun(seed, policy)) {
    const row = rows[b.index];
    const heroes = b.units.filter((u) => u.side === 'hero');
    row.played++;
    if (b.index === rows.length - 1) for (const u of heroes) fallen[u.name] = (fallen[u.name] ?? 0) + (u.hp > 0 ? 0 : 1);
    row.won += b.result === 'win' ? 1 : 0;
    row.turns += b.turns;
    row['party HP left %'] += (100 * heroes.reduce((s, u) => s + u.hp, 0)) / heroes.reduce((s, u) => s + u.stats.HP, 0);
  }
}
for (const row of rows) for (const key of ['turns', 'party HP left %']) row[key] = Math.round(row[key] / Math.max(1, row.played));
console.table(rows);
console.log(`Down at the end of the boss fight, of ${rows.at(-1).played}:`, fallen);
console.log(`Full runs cleared: ${rows.at(-1).won} of ${runs}`);
