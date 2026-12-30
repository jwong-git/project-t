// Plays whole runs with no screen: road, shop, forge, camp, events and battles. shared by the tests and tools/tune.sh.
// 'beginner': picks roads at random and spends coins without a plan. 'smart': plans the road and saves coins for what helps.
import { data } from '../src/data/index.js';
import { fitHero } from '../src/engine/gems.js';
import { createRng } from '../src/engine/rng.js';
import { Run } from '../src/run/run.js';
import { playOut } from './autoplay.js';
import { fillSlots } from './loadout.js';

export const health = (run) => {
  const all = run.state.party.heroes.map((h) => fitHero(run.data, h));
  return all.reduce((s, h) => s + h.hp, 0) / all.reduce((s, h) => s + h.maxHp, 0);
};

// How good a stop is for a careful player, by the party's HP.
function stopWorth(kind, hp, coins) {
  if (kind === 'camp') return 1 + 6 * (1 - hp);
  if (kind === 'shop') return coins >= 20 ? 1.5 + 3 * (1 - hp) : 0.5;
  if (kind === 'forge') return 2;
  if (kind === 'event') return 1.2;
  if (kind === 'elite') return hp > 0.75 ? 2 : -2;
  if (kind === 'battle') return hp > 0.5 ? 1.6 : -0.5;
  return 0;
}

function pickRoad(run, policy, rng) {
  const options = run.choices();
  if (policy !== 'smart') return rng.pick(options);
  const { map, road } = run.state;
  const hp = health(run);
  const from = (c, i) => {
    const next = map.edges.filter(([a, f]) => a === c && f === i).map(([, , t]) => from(c + 1, t));
    return stopWorth(map.cols[c][i], hp, run.state.coins) + (next.length ? 0.7 * Math.max(...next) : 0);
  };
  return options.reduce((a, b) => (from(road.length, b) > from(road.length, a) ? b : a));
}

function pairOf(run) {
  const bag = [...run.state.party.bag].sort((a, b) => a.level - b.level);
  for (const a of bag) for (const b of bag) if (run.canCombine(a.id, b.id)) return [a, b];
  return null;
}

function emptySlots(run) {
  for (const h of run.state.party.heroes) h.slots.forEach((gem, i) => {
    if (!gem) return;
    run.state.party.bag.push(gem);
    h.slots[i] = null;
  });
}

function atStop(run, policy, rng, seen) {
  const { stop } = run.state;
  const smart = policy === 'smart';
  if (stop.kind === 'camp') run.rest();
  if (stop.kind === 'event') {
    let n = smart ? (health(run) > 0.5 ? 1 : 2) : rng.pick([1, 2]);
    if (!run.canChoose(n)) n = 2;
    seen(`event-${stop.event}-${n}`, run.choose(n));
  }
  if (stop.kind === 'shop') {
    if (health(run) < (smart ? 0.8 : 0.6)) run.buyRest();
    emptySlots(run);
    for (let two = pairOf(run); two && run.state.coins >= run.combinePrice; two = pairOf(run)) run.combine(two[0].id, two[1].id);
    for (const i of [...stop.shelf.keys()].sort((a, b) => stop.shelf[b].gem.level - stop.shelf[a].gem.level)) run.buyGem(i);
  }
  if (stop.kind === 'forge') {
    emptySlots(run);
    for (let two = pairOf(run); two && !stop.closed && run.risk <= (smart ? 20 : 30); two = pairOf(run)) run.combine(two[0].id, two[1].id);
  }
  run.leave();
}

// Returns { run, stages: [{ stage, won, hp, turns }], battles }. `watch(run)` is called at every stop.
export function autoRun(progress, seed, policy, { rulebook = data, watch, seen = () => {}, onBattle } = {}) {
  let run = new Run(rulebook, progress, { seed });
  const rng = createRng(seed * 13 + 5);
  const stages = [];
  const battles = [];
  while (!run.state.over) {
    const at = run.state.stage;
    const row = (stages[at - 1] ??= { stage: at, won: false, hp: 0, turns: 0 });
    run.enter(pickRoad(run, policy, rng));
    run = watch?.(run) ?? run;
    const { stop } = run.state;
    if (!stop.encounter) {
      atStop(run, policy, rng, seen);
      continue;
    }
    fillSlots(run.data, run.state.party, rng, policy === 'smart' ? 'smart' : 'plain', { merge: false });
    const before = health(run);
    const battle = playOut(run.battle(), stop.seed, policy === 'smart' ? 'careful' : policy, undefined, onBattle);
    battles.push({ stage: at, kind: stop.kind, id: stop.encounter, result: battle.result, turns: battle.turns, before });
    const done = run.finish(battle);
    battles.at(-1).after = done.won ? health(run) : 0;
    row.turns += battle.turns;
    row.hp = done.won ? health(run) : 0;
    if (done.stageDone) row.won = true;
  }
  return { run, stages, battles };
}

// A tree with this many milestones: 10 of the 12 upgrades of each tier, and with all three, everything.
export function treeWith(count, seed) {
  const rng = createRng(seed + 31);
  return data.run.tree.tiers.slice(0, count).flatMap((tier) => {
    const ids = tier.upgrades.map((u) => u.id);
    while (count < 3 && ids.length > data.run.tree.need) ids.splice(Math.floor(rng.next() * ids.length), 1);
    return [...ids, tier.milestone.id];
  });
}
