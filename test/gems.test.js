// Gems and the abilities they unlock.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { data } from '../src/data/index.js';
import { Battle, createParty, isHeal, isStrike, restParty } from '../src/engine/battle.js';
import { canCombine, combine, fitHero, giveGems, makeGem, missing, placeGem, pointsOf, statsWith, unlockedBy } from '../src/engine/gems.js';
import { dist, pointFree } from '../src/engine/geometry.js';
import { createRng } from '../src/engine/rng.js';
import { playRun } from './autoplay.js';
import { fingerprint } from './fingerprint.js';

const gemIds = Object.keys(data.abilities).filter((id) => data.abilities[id].needs);
const gem = (el, level, ...stats) => ({ id: `${el}${level}${Math.random()}`, el, level, greater: false, stats: stats.map(([stat, v, percent = false]) => ({ stat, v, percent })) });

function battleWith({ index = 0, seed = 1, change = () => {} } = {}) {
  const party = createParty(data);
  party.unlockAll = true;
  change(party);
  return new Battle(structuredClone(data), index, party, createRng(seed));
}
const unitOf = (battle, key) => battle.units.find((u) => u.key === key);
function giveTurn(battle, key) {
  const unit = unitOf(battle, key);
  for (const u of battle.units) u.counter = 50 + u.id;
  unit.counter = 0;
  battle.nextTurn();
  assert.equal(battle.active, unit);
  Object.assign(unit, { mp: 40, ult: 100 });
  battle.cp = 5;
  return unit;
}
const put = (unit, x, y) => Object.assign(unit, { x, y });
const ability = (unit, id) => unit.abilities.find((a) => a.id === id);
// Open ground in battle 1, with everyone else far away.
function duel(key, foes = 1) {
  const battle = battleWith();
  const unit = giveTurn(battle, key);
  battle.units.forEach((u, i) => put(u, 1 + i * 1.2, 11));
  put(unit, 11.5, 6);
  const enemies = battle.alive('enemy').slice(0, foes);
  enemies.forEach((e, i) => put(e, 12.7 + i * 0.2, 6 + (i ? 1.2 : 0)));
  return { battle, unit, enemies };
}

test('with empty slots and the enemies of v0.2.0, every run replays v0.2.0 exactly', { timeout: 300_000 }, () => {
  const old = JSON.parse(readFileSync(new URL('fixtures/v0.2.0.json', import.meta.url)));
  const rulebook = { ...data, battles: old.data.battles };
  for (const { policy, seed, code } of old.runs) {
    const print = fingerprint();
    playRun(seed, policy, { rulebook, watch: print.see });
    assert.equal(print.code(), code, `${policy}, seed ${seed}`);
  }
});

// ---- Gems ----

test('gems: every ability can be unlocked with three slots, and exactly by its points', () => {
  assert.equal(gemIds.length, 29);
  for (const key of data.rules.party) {
    assert.deepEqual(unlockedBy(data, key, [null, null, null]), [], 'nothing without gems');
    for (const id of data.units[key].gemAbilities) {
      const { needs } = data.abilities[id];
      const { core } = data.units[key];
      const slots = Object.entries(needs).map(([el, n]) => [el, n - (el === core ? 1 : 0)]).filter(([, n]) => n > 0).flatMap(([el, n]) => (n > data.gems.maxLevel ? [gem(el, data.gems.maxLevel), gem(el, n - data.gems.maxLevel)] : [gem(el, n)]));
      assert.ok(slots.length <= data.gems.slots && slots.every((g) => g.level <= data.gems.maxLevel), `${key} ${id} fits`);
      assert.ok(unlockedBy(data, key, slots).includes(id), `${key} ${id}`);
      if (slots.length) assert.ok(missing(pointsOf(data, key, slots.slice(1)), needs) > 0, `${key} ${id} needs all of them`);
    }
  }
  assert.ok(!data.units.shouta.gemAbilities.includes('mend'), 'Shouta has Heal already');
});

test('gems: values follow the level, 1 in 5 is Greater, and Limit gives double, or triple when Greater', () => {
  const rng = createRng(5);
  const { gems } = data;
  const seen = { greater: 0, total: 0 };
  for (const el of Object.keys(gems.elements)) {
    for (let level = 1; level <= 3; level++) {
      const [low, high] = gems.percentByLevel[level - 1];
      for (let i = 0; i < 400; i++) {
        const { greater, stats } = makeGem(data, el, level, rng);
        seen.total++;
        seen.greater += greater;
        assert.equal(stats.length, greater ? 2 : 1);
        const times = el === 'L' ? (greater ? 3 : 2) : greater ? 2 : 1;
        if (stats[0].percent && stats[0].stat !== 'SPD') assert.ok(stats[0].v >= low * times && stats[0].v <= high * times, `${el}${level} ${stats[0].v}`);
        assert.ok(stats[0].v > 0);
        if (!greater) continue;
        assert.ok(stats[1].v < 0 && stats[1].stat !== stats[0].stat);
        if (stats[1].percent && stats[1].stat !== 'SPD') assert.ok(-stats[1].v <= high, 'the loss is never enlarged');
      }
    }
  }
  assert.ok(Math.abs(seen.greater / seen.total - 0.2) < 0.02);
});

test('gems: 6 of level I at the start, then 6 with two of level II, and a pair makes the next level', () => {
  const party = createParty(data);
  const rng = createRng(3);
  assert.deepEqual(giveGems(data, party, 0, rng).map((g) => g.level), [1, 1, 1, 1, 1, 1]);
  for (const index of [1, 2]) assert.equal(giveGems(data, party, index, rng).filter((g) => g.level === 2).length, 2);
  assert.equal(party.bag.length, 18);
  assert.equal(new Set(party.bag.map((g) => g.id)).size, 18);
  const pair = party.bag.flatMap((a) => party.bag.filter((b) => canCombine(data, a, b)).map((b) => [a, b]))[0];
  const made = combine(data, party, pair[0].id, pair[1].id);
  assert.deepEqual([made.el, made.level, party.bag.length], [pair[0].el, pair[0].level + 1, 17]);
  const [three, other] = [{ ...gem('P', 3), id: 90 }, { ...gem('P', 3), id: 91 }];
  assert.ok(!canCombine(data, three, other) && !canCombine(data, gem('P', 1), gem('S', 1)) && !canCombine(data, three, three));
});

test('gems: a combined gem keeps the stats of both, in at most 6 lines, and never gives less than the two did', () => {
  const party = createParty(data);
  party.bag = [{ ...gem('P', 1, ['ATK', 4], ['HP', 3, true]), id: 1 }, { ...gem('P', 1, ['ATK', 5], ['HP', 12]), id: 2 }];
  assert.deepEqual(combine(data, party, 1, 2).stats, [{ stat: 'ATK', v: 9, percent: false }, { stat: 'HP', v: 3, percent: true }, { stat: 'HP', v: 12, percent: false }]);
  const rng = createRng(8);
  let most = 0;
  for (let i = 0; i < 3000; i++) {
    const el = rng.pick(['P', 'L']);
    const four = [1, 2, 3, 4].map((id) => ({ ...makeGem(data, el, 1, rng), id }));
    const bag = { bag: [...four], nextGem: 10 };
    const two = [combine(data, bag, 1, 2), combine(data, bag, 3, 4)];
    const top = combine(data, bag, two[0].id, two[1].id);
    most = Math.max(most, top.stats.length);
    assert.ok(top.level === 3 && top.stats.length <= 6);
    for (const stat of data.gems.stats) {
      for (const percent of [true, false]) {
        const sum = (list) => list.flatMap((g) => g.stats).filter((l) => l.stat === stat && l.percent === percent).reduce((s, l) => s + l.v, 0);
        assert.ok(sum([top]) >= sum(four) - 1e-9, 'no stat is lower than in the four gems together');
      }
    }
  }
  assert.equal(most, 6);
});

test('gems: placing swaps with the bag and loses nothing', () => {
  const party = createParty(data);
  giveGems(data, party, 0, createRng(1));
  const [a, b] = party.bag;
  placeGem(party, 'nana', 1, a.id);
  assert.equal(party.bag.length, 5);
  placeGem(party, 'nana', 1, b.id);
  assert.equal(party.heroes[3].slots[1], b);
  assert.ok(party.bag.includes(a));
  placeGem(party, 'nana', 1);
  assert.equal(party.bag.length, 6);
});

test('gems: stats count in the battle, and a new maximum never heals, kills or overfills', () => {
  const slots = [gem('P', 1, ['HP', 10, true]), gem('S', 1, ['ATK', 8]), gem('L', 1, ['HP', -30])];
  assert.deepEqual([statsWith(data, 'melee', slots).HP, statsWith(data, 'melee', slots).ATK], [Math.round(520 * 1.1 - 30), 128]);
  const more = [gem('P', 3, ['HP', 22, true], ['MP', 14])];
  for (const [hp, maxHp] of [[520, 520], [1, 520], [519, 520], [260, 520], [0, 520]]) {
    const up = fitHero(data, { key: 'melee', hp, mp: 40, maxHp, maxMp: 40, slots: more });
    assert.ok(up.hp / up.maxHp <= hp / maxHp + 1e-9 || hp === 1, `${hp} did not heal`);
    assert.ok(hp ? up.hp >= 1 : up.hp === 0);
    const down = fitHero(data, { ...up, slots: [] });
    assert.ok(down.hp <= hp && (hp ? down.hp >= 1 : down.hp === 0), `there and back again: ${hp} gave ${down.hp}`);
    assert.equal(down.maxHp, 520);
  }
  const battle = battleWith({ change: (p) => (p.heroes[0].slots = more) });
  assert.equal(battle.units[0].hp, battle.units[0].stats.HP);
  assert.equal(data.units.melee.HP, 520, 'the data itself never changes');
});

test('gems: they carry over between battles, and the battle leaves the party it got as it was (Retry)', () => {
  const party = createParty(data);
  giveGems(data, party, 0, createRng(2));
  placeGem(party, 'tank', 0, party.bag[0].id);
  const before = structuredClone(party);
  const battle = new Battle(data, 0, party, createRng(1));
  giveTurn(battle, 'tank');
  battle.wait();
  assert.deepEqual(party, before);
  const next = restParty(battle.exportParty(), data);
  assert.deepEqual(next.bag, before.bag);
  assert.deepEqual(next.heroes[1].slots, before.heroes[1].slots);
});

// ---- Abilities ----

test('abilities: each has a name, a text, a cost for its kind, and the four of v0.2.0 come first', () => {
  for (const id of gemIds) {
    const a = data.abilities[id];
    assert.ok(a.name && a.text);
    assert.ok(a.kind === 'magic' ? a.mp > 0 : a.kind === 'skill' ? a.cp > 0 : a.kind === 'ult' && a.delay === 160, id);
  }
  const battle = battleWith();
  for (const key of data.rules.party) assert.deepEqual(unitOf(battle, key).abilities.slice(0, 4).map((a) => a.id), data.units[key].abilities);
});

test('Bolt and Arc bolt hit one enemy; only Arc bolt flies over cover', () => {
  const { battle, unit, enemies: [foe] } = duel('nana');
  assert.equal(battle.act('bolt', foe).filter((e) => e.type === 'hit').length, 1);
  assert.equal(unit.mp, 40 - data.abilities.bolt.mp);
  const other = duel('nana');
  put(other.unit, 7.4, 3);
  put(other.enemies[0], 11.4, 3); // the box lies between them
  assert.equal(other.battle.act('bolt', other.enemies[0]), null);
  assert.equal(other.battle.inCover(other.unit, ability(other.unit, 'bolt')).length, 1);
  assert.equal(other.battle.inCover(other.unit, ability(other.unit, 'arc_bolt')).length, 0);
  assert.ok(other.battle.act('arc_bolt', other.enemies[0]).some((e) => e.type === 'hit'));
});

test('Shelter: takes the next damage first, does not stack, and is gone when used up', () => {
  const battle = battleWith();
  const tank = giveTurn(battle, 'tank');
  const nana = put(unitOf(battle, 'nana'), tank.x + 1, tank.y);
  battle.act('shelter', nana);
  const amount = battle.healPower(tank, ability(tank, 'shelter'));
  assert.equal(nana.shield, amount);
  assert.ok(!battle.candidates(tank, ability(tank, 'shelter')).includes(nana), 'a second one of the same size adds nothing');
  const grunt = giveTurn(battle, 'grunt');
  put(grunt, nana.x + 1, nana.y);
  let taken = 0;
  for (let i = 0; i < 6 && nana.hp > 0; i++) {
    giveTurn(battle, 'grunt');
    const hp = nana.hp;
    const hit = battle.act('grunt_attack', nana).find((e) => e.type === 'hit');
    taken += hit.absorbed;
    assert.equal(hp - nana.hp, Math.min(hp, hit.damage));
  }
  assert.equal(taken, amount);
  assert.equal(nana.shield, 0);
});

test('Mend, Field kit and Rewind keep the healing rules', () => {
  for (const [key, id] of [['nana', 'mend'], ['shouta', 'field_kit'], ['shouta', 'rewind']]) {
    const battle = battleWith();
    const unit = giveTurn(battle, key);
    const friend = put(unitOf(battle, 'melee'), unit.x + 1, unit.y);
    if (id !== 'rewind') assert.equal(battle.act(id, friend), null, `${id} is refused when nobody is hurt`);
    friend.hp = 100;
    unitOf(battle, 'tank').hp = 0;
    const heals = battle.act(id, friend).filter((e) => e.type === 'heal');
    assert.equal(friend.hp, 100 + battle.healPower(unit, ability(unit, id)));
    assert.deepEqual(heals.map((e) => e.id), [friend.id]);
    assert.equal(unitOf(battle, 'tank').hp, 0, 'no revival');
  }
});

test('Blast wave pushes away and Drag in pulls closer, the boss half as far', () => {
  for (const [key, id] of [['nana', 'blast_wave'], ['tank', 'drag_in']]) {
    const { push } = data.abilities[id];
    for (const steady of [undefined, 0.5]) {
      const { battle, unit, enemies: [foe] } = duel(key);
      put(unit, 11.5, 6);
      put(foe, id === 'drag_in' ? 16 : 12.6, 6);
      foe.stats = { ...foe.stats, HP: 9999, steady };
      foe.hp = 9999;
      const before = dist(unit, foe);
      battle.act(id, foe);
      assert.ok(Math.abs(dist(unit, foe) - before - push * (steady ?? 1)) < 0.06, `${id}: ${before} to ${dist(unit, foe)}`);
    }
  }
});

test('push and pull never leave anyone inside a wall, an obstacle or another unit, on every arena', () => {
  const rng = createRng(11);
  for (const index of data.battles.keys()) {
    for (let i = 0; i < 250; i++) {
      const battle = battleWith({ index, seed: i });
      const key = i % 2 ? 'nana' : 'tank';
      const unit = giveTurn(battle, key);
      const { bounds } = battle.world;
      for (const u of battle.units) put(u, -99, -99 - u.id * 3);
      for (const u of battle.units) {
        for (let tries = 0; tries < 400; tries++) {
          const close = u !== unit && tries < 300;
          const [x, y] = close ? [unit.x + rng.range(-3, 3), unit.y + rng.range(-3, 3)] : [bounds.x + rng.next() * bounds.w, bounds.y + rng.next() * bounds.h];
          if (!pointFree(battle.world, battle.units.filter((o) => o !== u), x, y, u.r)) continue;
          put(u, x, y);
          break;
        }
      }
      for (const u of battle.units) assert.ok(u.x > -50, 'everyone has a place');
      battle.act(i % 2 ? 'blast_wave' : 'drag_in', unit);
      for (const u of battle.alive()) {
        assert.ok(pointFree(battle.world, battle.blockersFor(u), u.x, u.y, u.r), `battle ${index + 1}, ${i}: ${u.name} at ${u.x}, ${u.y}`);
      }
    }
  }
});

test('turns are moved once until that unit has acted, the boss half as far', () => {
  const battle = battleWith({ index: 2 });
  const nana = giveTurn(battle, 'nana');
  const boss = unitOf(battle, 'boss');
  const grunt = unitOf(battle, 'grunt');
  put(nana, 11, 7);
  put(boss, 14, 7);
  put(grunt, 14, 8.6);
  const [b, g] = [boss.counter, grunt.counter];
  const { shift } = data.abilities.slow_field;
  battle.act('slow_field', { x: 14, y: 7.8 });
  assert.deepEqual([boss.counter - b, grunt.counter - g], [shift / 2, shift]);
  battle.activeId = nana.id;
  assert.ok(!battle.candidates(nana, ability(nana, 'slow_field')).includes(grunt));
  assert.equal(battle.shiftsOf(ability(nana, 'slow_field'), [grunt, boss]).size, 0);
  battle.activeId = grunt.id;
  battle.wait();
  battle.activeId = nana.id;
  assert.ok(battle.canShift(grunt), 'after its own turn it can be moved again');
});

test('the turn order shown before Quicken, Slow field, Stagger and Rewind is the order that follows', () => {
  const uses = { quicken: 'tank', slow_field: 'nana', stagger: 'melee', rewind: 'shouta' };
  const rng = createRng(4);
  for (const [id, key] of Object.entries(uses)) {
    for (let i = 0; i < 60; i++) {
      const battle = battleWith({ index: i % 3, seed: i });
      const unit = giveTurn(battle, key);
      for (const u of battle.units) if (u !== unit) u.counter = rng.range(0, 160);
      const a = ability(unit, id);
      const foe = battle.alive('enemy')[i % battle.alive('enemy').length];
      const target = a.target === 'ally' ? battle.units[(unit.id + 1) % 4] : foe;
      const spot = [[1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2], [1.6, 0], [-1.6, 0]].map(([x, y]) => ({ x: target.x + x, y: target.y + y })).find((p) => pointFree(battle.world, battle.blockersFor(unit), p.x, p.y, unit.r));
      put(unit, spot.x, spot.y);
      if (a.target !== 'ally') foe.hp = 9999;
      const point = battle.aimPoint(unit, a, target);
      const targets = battle.targets(unit, a, point);
      const shifts = battle.shiftsOf(a, targets);
      assert.ok(shifts.size > 0, `${id} moves a turn`);
      const shown = battle.forecast(a.delay, 10, shifts);
      assert.ok(battle.act(id, point), id);
      let ticks = 0;
      for (const next of shown) {
        const before = battle.time;
        battle.nextTurn();
        ticks += battle.time - before;
        assert.equal(battle.activeId, next.id, `${id}, ${i}`);
        assert.ok(Math.abs(ticks - next.ticks) < 1e-6);
        // Everyone attacks after that, as the preview assumes.
        battle.active.moved = false;
        battle.active.counter = battle.delayFor(battle.active, 100);
        battle.active.shifted = false;
      }
    }
  }
});

test('Thousand cuts hits one enemy many times, stops when it falls, and fills the gauge once', () => {
  const { battle, unit, enemies: [foe] } = duel('melee');
  foe.stats = { ...foe.stats, HP: 9999 };
  foe.hp = 9999;
  assert.equal(battle.act('thousand_cuts', foe).filter((e) => e.type === 'hit').length, data.abilities.thousand_cuts.hits);
  assert.equal(unit.ult, data.rules.ult.perHitDealt);
  const weak = duel('melee');
  weak.enemies[0].hp = 1;
  assert.equal(weak.battle.act('thousand_cuts', weak.enemies[0]).filter((e) => e.type === 'hit').length, 1);
});

test('Falling sky hits everyone in a very large circle', () => {
  const { battle, enemies } = duel('nana', 3);
  assert.equal(battle.act('falling_sky', enemies[0]).filter((e) => e.type === 'hit').length, 3);
});

test("Fortress: nobody in the party can fall until Kotori's next turn, and then they can again", () => {
  const battle = battleWith();
  const tank = giveTurn(battle, 'tank');
  battle.act('fortress', tank);
  const nana = unitOf(battle, 'nana');
  nana.hp = 5;
  const grunt = giveTurn(battle, 'grunt');
  put(grunt, nana.x + 1, nana.y);
  battle.act('grunt_attack', nana);
  assert.equal(nana.hp, 1);
  giveTurn(battle, 'tank');
  assert.equal(battle.guard, null);
  battle.wait();
  giveTurn(battle, 'grunt');
  battle.act('grunt_attack', nana);
  assert.equal(nana.hp, 0);
});

test('automatic runs with gems keep every limit, and all abilities get used', { timeout: 300_000 }, () => {
  const used = new Set();
  for (let seed = 1; seed <= 8; seed++) {
    for (const [policy, unlockAll] of [['smart', true], ['beginner', true], [0.5, true]]) {
      playRun(seed, policy, {
        gems: true, unlockAll,
        watch(battle) {
          if (battle.lastAbility) used.add(battle.lastAbility);
          for (const u of battle.units) {
            assert.ok(u.hp >= 0 && u.hp <= u.stats.HP && u.mp >= 0 && u.mp <= u.stats.MP && u.shield >= 0 && u.ult <= 100 && u.counter >= -1e-9, `${u.name} ${JSON.stringify([u.hp, u.mp, u.shield, u.counter])}`);
            if (u.hp > 0) assert.ok(pointFree(battle.world, battle.blockersFor(u), u.x, u.y, u.r - 1e-6));
          }
          assert.ok(battle.cp >= 0 && battle.cp <= 5);
        },
      });
    }
  }
  // Second chance needs a fallen ally, which is rare here; content.test.js makes sure that it is used.
  assert.deepEqual(gemIds.filter((id) => !used.has(id) && id !== 'second_chance'), []);
  assert.ok(isHeal(data.abilities.mend) && !isHeal(data.abilities.shelter) && !isStrike(data.abilities.slow_field));
});
