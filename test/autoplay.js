// Plays battles with no screen. Shared by the tests and tools/sim.mjs.
import { data } from '../src/data/index.js';
import { planRandomTurn, planTurn, runPlan } from '../src/engine/ai.js';
import { Battle, createParty, restParty } from '../src/engine/battle.js';
import { createRng } from '../src/engine/rng.js';

export const TURN_LIMIT = 300;

// `policy`: 'smart', 'random' (both sides), 'randomHeroes', 'beginner', or a chance from 0 to 1 that a character's turn is careless.
// A beginner looks at a few spots only, takes a sensible action but often not the best one, and heals only below half HP.
function planBeginnerTurn(battle, rng) {
  const unit = battle.active;
  const reach = battle.reach();
  const spots = [null, ...Array.from({ length: reach.cells.length ? 6 : 0 }, () => rng.pick(reach.cells))];
  let best = null;
  for (const spot of spots) {
    const there = spot ? { ...unit, x: spot.x, y: spot.y } : unit;
    for (const ability of unit.abilities) {
      if (battle.blockedReason(unit, ability)) continue;
      const heal = ability.target === 'ally';
      for (const target of battle.candidates(there, ability)) {
        if (heal && target.hp / target.stats.HP > 0.5) continue;
        const point = battle.aimPoint(there, ability, target);
        if (!point) continue;
        const value = (heal ? 160 : battle.expectedDamage(unit, ability, target)) * (0.4 + 0.6 * rng.next());
        if (!best || value > best.value) best = { value, spot, ability, point };
      }
    }
  }
  if (!best) return planTurn(battle);
  return { path: best.spot && reach.pathTo(best.spot), abilityId: best.ability.id, point: best.point };
}

export function playBattle(index, party, seed, policy) {
  const rng = createRng(seed);
  const slip = createRng(seed + 977);
  const battle = new Battle(data, index, party, rng);
  while (!battle.result && battle.turns < TURN_LIMIT) {
    battle.nextTurn();
    const mine = battle.active.side === 'hero';
    const random = policy === 'random' || (mine && (policy === 'randomHeroes' || (policy > 0 && slip.next() < policy)));
    if (mine && policy === 'beginner') runPlan(battle, planBeginnerTurn(battle, slip));
    else runPlan(battle, random ? planRandomTurn(battle, rng) : planTurn(battle));
  }
  return battle;
}

export function playRun(seed, policy) {
  let party = createParty(data);
  const battles = [];
  for (let i = 0; i < data.battles.length; i++) {
    const battle = playBattle(i, party, seed * 31 + i, policy);
    battles.push(battle);
    if (battle.result !== 'win') break;
    party = restParty(battle.exportParty(), data);
  }
  return battles;
}

// Acceptance test AT3: AI plays both sides, starting each battle with a fresh party.
export function autoBattles(from, count, policy) {
  const out = { played: 0, win: 0, lose: 0, unfinished: 0, longest: 0 };
  for (let i = from; i < from + count; i++) {
    const battle = playBattle(i % data.battles.length, createParty(data), 7919 * i + 1, policy);
    out.played++;
    out[battle.result || 'unfinished']++;
    out.longest = Math.max(out.longest, battle.turns);
  }
  return out;
}
