// Plays battles with no screen. Shared by the tests and tools/sim.mjs.
import { data } from '../src/data/index.js';
import { planRandomTurn, planTurn, runPlan } from '../src/engine/ai.js';
import { Battle, createParty, restParty } from '../src/engine/battle.js';
import { createRng } from '../src/engine/rng.js';

export const TURN_LIMIT = 300;

export function playBattle(index, party, seed, policy) {
  const rng = createRng(seed);
  const battle = new Battle(data, index, party, rng);
  while (!battle.result && battle.turns < TURN_LIMIT) {
    battle.nextTurn();
    const random = policy === 'random' || (policy === 'randomHeroes' && battle.active.side === 'hero');
    runPlan(battle, random ? planRandomTurn(battle, rng) : planTurn(battle));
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
