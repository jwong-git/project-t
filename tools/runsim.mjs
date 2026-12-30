// Balance check: automatic players play whole runs. Usage: node tools/runsim.mjs [runs] [beginner|smart] [milestones 0 to 3] [first seed]
// Prints the chance to clear each stage once it is entered, and what the battles cost.
import { newProgress } from '../src/run/tree.js';
import { autoRun, treeWith } from '../test/autorun.js';

const [runs = 100, policy = 'beginner', steps = 0, first = 1] = process.argv.slice(2).map((v) => (Number.isNaN(Number(v)) ? v : Number(v)));

const table = [1, 2, 3].map(() => ({ entered: 0, cleared: 0 }));
const kinds = {};
let turns = 0;
let fights = 0;
for (let seed = first; seed < first + runs; seed++) {
  const { stages, battles } = autoRun({ ...newProgress(), tree: treeWith(steps, seed) }, seed, policy);
  stages.forEach((s) => {
    table[s.stage - 1].entered++;
    table[s.stage - 1].cleared += s.won ? 1 : 0;
  });
  for (const b of battles) {
    const k = (kinds[`${b.stage} ${b.kind}`] ??= { n: 0, lost: 0, turns: 0, cost: 0, from: 0 });
    k.n++;
    k.lost += b.result === 'win' ? 0 : 1;
    k.turns += b.turns;
    k.cost += b.before - b.after;
    k.from += b.before;
    if (stages[2]?.won) turns += b.turns, fights++;
  }
}
const wins = table[2].cleared;
console.log(`${policy} ${steps}: ` + table.map((t, i) => `stage ${i + 1} ${t.entered ? Math.round((100 * t.cleared) / t.entered) : '-'}% (${t.cleared}/${t.entered})`).join(', ') + (wins ? `, won runs: ${Math.round(turns / wins)} turns, ${(fights / wins).toFixed(1)} battles` : ''));
if (process.env.DETAIL) console.table(Object.fromEntries(Object.entries(kinds).sort().map(([k, v]) => [k, { n: v.n, 'lost %': Math.round((100 * v.lost) / v.n), turns: Math.round(v.turns / v.n), 'HP before %': Math.round((100 * v.from) / v.n), 'HP cost %': Math.round((100 * v.cost) / v.n) }])));
