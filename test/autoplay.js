// Plays battles with no screen. Options: `rulebook` (other data), `gems: true` (random gems, placed before each battle), `unlockAll`. Shared by the tests and tools/sim.mjs.
import { data } from '../src/data/index.js';
import { extraValue, planRandomTurn, planTurn, runPlan } from '../src/engine/ai.js';
import { Battle, createParty, isHeal, isStrike, restParty } from '../src/engine/battle.js';
import { dist } from '../src/engine/geometry.js';
import { giveGems } from '../src/engine/gems.js';
import { createRng } from '../src/engine/rng.js';
import { aimAt } from '../src/engine/shapes.js';
import { fillSlots } from './loadout.js';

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
      const heal = isHeal(ability);
      const support = !heal && !isStrike(ability);
      if (ability.shape === 'spot') continue; // a beginner forgets about the ground
      for (const target of battle.candidates(there, ability)) {
        if (heal && target.hp / target.stats.HP > 0.5) continue;
        if ((ability.guard || ability.shield) && target.hp / target.stats.HP > 0.6) continue;
        const point = battle.aimPoint(there, ability, target);
        if (!point) continue;
        if (!battle.canUse(there, ability, aimAt(ability, there, point))) continue;
        const value = (heal ? 160 : support ? extraValue(battle, unit, ability, battle.targets(there, ability, aimAt(ability, there, point))) : battle.expectedDamage(there, ability, target) * (ability.hits ?? 1)) * (0.4 + 0.6 * rng.next());
        if (!best || value > best.value) best = { value, spot, ability, point };
      }
    }
  }
  if (!best) return planTurn(battle);
  return { path: best.spot && reach.pathTo(best.spot), abilityId: best.ability.id, point: best.point };
}

export function playBattle(where, party, seed, policy, { rulebook = data, watch } = {}) {
  const rng = createRng(seed);
  return playOut(new Battle(rulebook, where, party, rng), seed, policy, rng, watch);
}

// A careful player spreads out against area attacks, keeps weak characters back, and heals before it is too late.
const CARE = { crowd: Number(process.env.CROWD ?? 14), near: Number(process.env.NEAR ?? 10), heal: Number(process.env.HEALW ?? 1.6) };
function planCarefulTurn(battle) {
  const unit = battle.active;
  const friends = battle.alive('hero').filter((u) => u !== unit);
  const foes = battle.foesOf(unit);
  const area = foes.some((f) => f.abilities.some((a) => a.shape !== 'single' && a.power));
  const big = foes.some((f) => f.stats.steady);
  const soft = Math.max(0, 1.2 - (unit.hp / 700));
  return planTurn(battle, {
    spotWorth: (spot) => -(area ? CARE.crowd * (big ? 1.5 : 1) * friends.filter((f) => dist(f, spot) < 3.4).length : 0) - CARE.near * soft * foes.filter((f) => dist(f, spot) < 3).length,
    healWorth: (lost) => CARE.heal * lost,
  });
}

// Plays a battle that is ready until it ends.
export function playOut(battle, seed, policy, rng = createRng(seed), watch) {
  const slip = createRng(seed + 977);
  while (!battle.result && battle.turns < TURN_LIMIT) {
    battle.nextTurn();
    if (battle.result) break; // a time bomb
    const mine = battle.active.side === 'hero';
    const random = policy === 'random' || (mine && (policy === 'randomHeroes' || (policy > 0 && slip.next() < policy)));
    if (mine && policy === 'beginner') runPlan(battle, planBeginnerTurn(battle, slip));
    else if (mine && policy === 'smart') runPlan(battle, planCarefulTurn(battle));
    else runPlan(battle, random ? planRandomTurn(battle, rng) : planTurn(battle));
    watch?.(battle);
  }
  return battle;
}

export function playRun(seed, policy, options = {}) {
  const { rulebook = data } = options;
  let party = createParty(rulebook);
  if (options.unlockAll) party.unlockAll = true;
  const stones = createRng(seed * 101 + 7);
  const battles = [];
  for (let i = 0; i < rulebook.battles.length; i++) {
    if (options.gems) {
      giveGems(rulebook, party, i, stones);
      fillSlots(rulebook, party, stones, policy === 'smart' ? 'smart' : 'plain');
    }
    const battle = playBattle(i, party, seed * 31 + i, policy, options);
    battles.push(battle);
    if (battle.result !== 'win') break;
    party = restParty(battle.exportParty(), rulebook);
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
