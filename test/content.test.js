// The abilities, enemies, bosses and encounters of v0.5.0.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { data } from '../src/data/index.js';
import { planTurn, runPlan, planRandomTurn } from '../src/engine/ai.js';
import { Battle, createParty } from '../src/engine/battle.js';
import { encounterById, encounterIds, encountersFor, pickEncounter } from '../src/engine/encounters.js';
import { dist, pointFree } from '../src/engine/geometry.js';
import { createRng } from '../src/engine/rng.js';
import { aimAt } from '../src/engine/shapes.js';

const NEW = ['mend_circle', 'star_fall', 'standstill', 'nova', 'riposte', 'dash_cut', 'swap', 'jolt', 'second_chance', 'overload', 'blink', 'time_bomb', 'taunt', 'raise_wall', 'guardian_light'];
function battleWith(where = 0, seed = 1) {
  const party = createParty(data);
  party.unlockAll = true;
  return new Battle(structuredClone(data), typeof where === 'string' ? encounterById(data, where) : where, party, createRng(seed));
}
const unitOf = (battle, key) => battle.units.find((u) => u.key === key);
const ability = (unit, id) => unit.abilities.find((a) => a.id === id);
const put = (unit, x, y) => Object.assign(unit, { x, y });
function giveTurn(battle, key) {
  const unit = typeof key === 'string' ? unitOf(battle, key) : key;
  for (const u of battle.units) u.counter = 50 + u.id;
  unit.counter = 0;
  const events = battle.nextTurn();
  assert.equal(battle.active, unit);
  if (unit.side === 'hero') Object.assign(unit, { mp: 40, ult: 100 });
  battle.cp = 5;
  return Object.assign(unit, { events });
}
// Open ground in battle 1, with everyone else far away.
function duel(key) {
  const battle = battleWith();
  battle.units.forEach((u, i) => put(u, 1 + i * 1.2, 11));
  const unit = giveTurn(battle, key);
  put(unit, 11.5, 6);
  const foe = put(unitOf(battle, 'grunt'), 12.7, 6);
  return { battle, unit, foe };
}
const tough = (u) => Object.assign(u, { hp: 9999, stats: { ...u.stats, HP: 9999 } });
const types = (events) => events.map((e) => e.type);

test('Riposte strikes back once, at the first enemy that hits, and ends with her next turn', () => {
  const { battle, unit, foe } = duel('melee');
  tough(foe);
  assert.ok(battle.act('riposte', unit));
  assert.ok(unit.riposte);
  giveTurn(battle, foe);
  const events = battle.act('grunt_attack', unit);
  assert.deepEqual(types(events).filter((t) => t === 'riposte' || t === 'hit'), ['hit', 'riposte', 'hit']);
  assert.ok(foe.hp < 9999 && !unit.riposte);
  giveTurn(battle, 'melee');
  battle.act('riposte', unit);
  giveTurn(battle, 'melee');
  assert.ok(!unit.riposte);
});

test('Dash cut hits everyone on the line and ends behind them, never in or behind an obstacle', () => {
  const { battle, unit, foe } = duel('melee');
  tough(foe);
  const a = ability(unit, 'dash_cut');
  const land = battle.landing(unit, a, aimAt(a, unit, foe));
  const events = battle.act('dash_cut', foe);
  assert.ok(events.some((e) => e.type === 'hit' && e.id === foe.id));
  assert.ok(unit.x > foe.x && dist(unit, land) < 1e-6, 'where the preview said');
  const wall = duel('melee');
  put(wall.unit, 7, 3);
  put(wall.foe, 8, 3); // the box starts at 8.6
  wall.foe.r = 0.1;
  wall.battle.act('dash_cut', wall.foe);
  assert.ok(wall.unit.x <= 8.6 - wall.unit.r + 1e-6);
});

test('Overload adds 80% to the next damaging magic only', () => {
  const { battle, unit, foe } = duel('nana');
  const [bolt, attack] = ['bolt', 'nana_attack'].map((id) => ability(unit, id));
  const [plain, spark] = [bolt, attack].map((a) => battle.expectedDamage(unit, a, foe));
  battle.act('overload', unit);
  assert.ok(Math.abs(battle.expectedDamage(unit, bolt, foe) / plain - 1.8) < 1e-9);
  assert.equal(battle.expectedDamage(unit, attack, foe), spark);
  tough(foe);
  giveTurn(battle, 'nana');
  battle.act('nana_attack', foe);
  assert.ok(unit.overload, 'an attack leaves it');
  giveTurn(battle, 'nana');
  battle.act('bolt', foe);
  assert.ok(!unit.overload);
});

test('Blink lands only on free ground and passes obstacles; Swap trades places', () => {
  const { battle, unit, foe } = duel('nana');
  assert.equal(battle.act('blink', foe), null);
  put(unit, 7.6, 3);
  const events = battle.act('blink', { x: 11.2, y: 3 });
  assert.ok(types(events).includes('blink') && Math.abs(unit.x - 11.2) < 1e-6);
  const shouta = giveTurn(battle, 'shouta');
  const [a, b] = [{ x: shouta.x, y: shouta.y }, { x: unit.x, y: unit.y }];
  put(shouta, 11, 8.9 + 1); a.x = 11; a.y = 9.9;
  assert.ok(battle.act('swap', unit));
  assert.deepEqual([shouta.x, shouta.y, unit.x, unit.y], [b.x, b.y, a.x, a.y]);
});

test('Time bomb goes off after its time, hits who is inside then, and can end the battle', () => {
  const { battle, unit, foe } = duel('nana');
  for (const u of battle.alive('enemy')) if (u !== foe) u.hp = 0;
  foe.hp = 1;
  assert.ok(battle.act('time_bomb', { x: foe.x, y: foe.y }));
  assert.equal(foe.hp, 1);
  const start = battle.time;
  let events = [];
  while (!battle.result) {
    events = battle.nextTurn();
    if (!battle.result) battle.wait();
  }
  assert.ok(Math.abs(battle.time - start - data.abilities.time_bomb.fuse) < 1e-6);
  assert.ok(types(events).includes('explode') && !types(events).includes('turn') && battle.result === 'win');
  const away = duel('nana');
  away.battle.act('time_bomb', { x: away.foe.x, y: away.foe.y });
  put(away.foe, 18, 10);
  while (away.battle.bombs.length) { away.battle.nextTurn(); away.battle.wait(); }
  assert.equal(away.foe.hp, away.foe.stats.HP);
  assert.ok(away.unit);
});

test('Second chance brings back a fallen ally on free ground, in the turn order that was shown', () => {
  const { battle, unit } = duel('shouta');
  assert.equal(battle.blockedReason(unit, ability(unit, 'second_chance')), 'Nobody is down');
  const friend = put(unitOf(battle, 'nana'), 13, 8);
  friend.hp = 0;
  put(unitOf(battle, 'tank'), 13, 8);
  const a = ability(unit, 'second_chance');
  const shown = battle.forecast(a.delay, 8, battle.shiftsOf(a, [friend])).map((t) => t.id);
  assert.ok(battle.act('second_chance', friend));
  assert.equal(friend.hp, Math.round(friend.stats.HP * 0.4));
  assert.ok(pointFree(battle.world, battle.blockersFor(friend), friend.x, friend.y, friend.r));
  assert.deepEqual(battle.forecast(100, 8).map((t) => t.id).length, 8);
  for (const id of shown) {
    battle.nextTurn();
    assert.equal(battle.activeId, id);
    battle.active.counter = battle.delayFor(battle.active, 100);
    battle.active.shifted = false;
  }
});

test('Standstill costs one whole turn, and a boss only a part of one', () => {
  const battle = battleWith('s1-boss');
  const nana = giveTurn(battle, 'nana');
  const boss = unitOf(battle, 'king');
  const grunt = unitOf(battle, 'grunt');
  const a = ability(nana, 'standstill');
  const moved = battle.shiftsOf(a, [boss, grunt]);
  assert.ok(Math.abs(moved.get(grunt.id) - grunt.counter - battle.delayFor(grunt, 100)) < 1e-9);
  assert.ok(Math.abs(moved.get(boss.id) - boss.counter - 0.3 * battle.delayFor(boss, 100)) < 1e-9);
});

test('Taunt: the enemy can only use what hits Kotori, for one turn, and nothing once she is down', () => {
  const { battle, unit, foe } = duel('tank');
  const nana = put(unitOf(battle, 'nana'), 13.8, 6);
  nana.hp = 1;
  battle.act('taunt', unit);
  assert.equal(foe.taunt, unit.id);
  giveTurn(battle, foe);
  assert.equal(battle.act('grunt_attack', nana), null);
  const events = runPlan(battle, planTurn(battle));
  assert.ok(events.some((e) => e.type === 'hit' && e.id === unit.id));
  assert.equal(foe.taunt, null);
  foe.taunt = unit.id;
  unit.hp = 0;
  battle.activeId = foe.id;
  assert.equal(battle.mustHit(foe), null);
});

test('Raise wall: at most two, never on someone, and never across the only way, on every arena', () => {
  const rng = createRng(8);
  let raised = 0;
  let refused = 0;
  // One encounter for each arena.
  const arenas = Object.values(Object.fromEntries(data.encounters.list.map((e) => [e.arena, e.id])));
  for (const id of arenas) {
    const battle = battleWith(id);
    const { bounds } = battle.world;
    const size = battle.world.obstacles.length;
    for (let i = 0; i < 5; i++) {
      const tank = giveTurn(battle, 'tank');
      const spot = { x: bounds.x + rng.next() * bounds.w, y: bounds.y + rng.next() * bounds.h };
      const free = pointFree(battle.world, battle.blockersFor(tank), spot.x, spot.y, tank.r);
      if (free) put(tank, spot.x, spot.y);
      const [walkers, target] = [battle.alive().filter((u, k) => k < 2 || u.r > 0.5), { x: tank.x + rng.range(-4, 4), y: tank.y + rng.range(-4, 4) }];
      const a = ability(tank, 'raise_wall');
      if (!battle.canUse(tank, a, aimAt(a, tank, target))) { refused++; continue; }
      const before = new Map(walkers.map((u) => [u.id, ways(battle, u)]));
      battle.activeId = tank.id;
      assert.ok(battle.act('raise_wall', target));
      raised++;
      assert.ok(battle.world.obstacles.length <= size + 2);
      for (const u of walkers) {
        assert.ok(pointFree(battle.world, battle.blockersFor(u), u.x, u.y, u.r));
        for (const other of before.get(u.id)) assert.ok(ways(battle, u).includes(other), `${id}: ${u.name} still gets to ${other}`);
      }
    }
  }
  assert.ok(raised > 12 && refused > 3, `${raised} raised, ${refused} refused`);
});
// Whom this unit could walk up to, if nobody stood in the way.
function ways(battle, u) {
  battle.activeId = u.id;
  const { blockersFor } = battle;
  battle.blockersFor = () => [];
  const { cells } = battle.reach(1e6);
  battle.blockersFor = blockersFor;
  return battle.alive().filter((o) => o !== u && cells.some((c) => dist(c, o) < u.r + o.r + 0.6)).map((o) => o.name);
}

test('the Popper hits both sides around it when it falls, and one can set off another', () => {
  const battle = battleWith('s1-pop');
  const [a, b] = battle.units.filter((u) => u.key === 'popper');
  const yukino = giveTurn(battle, 'melee');
  put(yukino, 12.4, 6);
  put(a, 13.6, 6);
  put(b, 15, 6);
  a.hp = b.hp = 1;
  const { hp } = yukino;
  const events = battle.act('melee_attack', a);
  assert.deepEqual(events.filter((e) => e.type === 'burst').map((e) => e.id).sort(), [a.id, b.id].sort());
  assert.ok(yukino.hp < hp && b.hp === 0);
});

test('Dominoes hits harder, the more characters stand close together', () => {
  const lost = [1, 2, 3, 4].map((n) => {
    const battle = battleWith('s1-boss', 3);
    const king = giveTurn(battle, 'king');
    put(king, 14, 7);
    battle.alive('hero').forEach((u, i) => put(u, i < n ? 9 + (i % 2) : 2, i < n ? 6.5 + Math.floor(i / 2) : 5 + i));
    const [first] = battle.alive('hero');
    return first.stats.HP - (battle.act('king_dominoes', { x: 9.5, y: 7 }), first.hp);
  });
  assert.ok(lost[3] > lost[0] * 1.9 && lost[1] > lost[0] && lost[2] > lost[1], String(lost));
});

test('the Rulebook announces each rule one turn ahead, one at a time, and it ends with the Rulebook', () => {
  const battle = battleWith('s2-boss');
  const book = unitOf(battle, 'rulebook');
  const seen = new Set();
  let last = null;
  for (let i = 0; i < 40; i++) {
    giveTurn(battle, book);
    const news = book.events.filter((e) => e.type === 'rule');
    assert.equal(news.length, 1);
    const [{ key, active }] = news;
    if (active) assert.equal(key, last, 'only what was announced');
    else assert.deepEqual(battle.ruleNow, {});
    assert.equal(active, i % 2 === 1);
    seen.add(last = key);
    battle.wait();
  }
  assert.equal(seen.size, Object.keys(data.tricks.rules).length);
  const nana = giveTurn(battle, 'nana');
  book.hp = 1;
  put(book, nana.x + 2, nana.y);
  const end = battle.act('nana_attack', book);
  assert.ok(end.some((e) => e.type === 'rule' && e.key === null));
});

test('each rule changes what it says, for both sides', () => {
  const battle = battleWith('s2-boss');
  const nana = giveTurn(battle, 'nana');
  const foe = put(unitOf(battle, 'grunt'), nana.x + 5, nana.y);
  const spark = ability(nana, 'nana_attack');
  const base = { damage: battle.expectedDamage(nana, spark, foe), heal: battle.healPower(nana, ability(nana, 'mend')), delay: battle.delayOf(spark, true), mp: battle.mpCost(ability(nana, 'bolt')) };
  const set = (key) => (battle.rule = { key, active: true });
  set('far');
  assert.equal(battle.expectedDamage(nana, spark, foe), base.damage / 2);
  assert.equal(battle.expectedDamage(nana, spark, { ...foe, x: nana.x + 3 }), base.damage);
  set('patch');
  assert.ok(Math.abs(battle.healPower(nana, ability(nana, 'mend')) - base.heal / 2) <= 1);
  set('ink');
  assert.equal(battle.mpCost(ability(nana, 'bolt')), base.mp * 2);
  nana.mp = 20;
  assert.ok(battle.blockedReason(nana, ability(nana, 'bolt')));
  set('steps');
  assert.equal(battle.delayOf(spark, true), base.delay + 40);
  assert.equal(battle.delayOf(spark, false), base.delay);
  battle.rule.active = false;
  assert.equal(battle.delayOf(spark, true), base.delay, 'not before it counts');
});

test('the Game moves the obstacles at half and a quarter HP, one turn after it says so, and never onto anyone', () => {
  let moved = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const battle = battleWith('s3-boss', seed);
    const game = unitOf(battle, 'game');
    giveTurn(battle, game);
    assert.equal(battle.shuffle, null);
    battle.wait();
    for (const share of [0.5, 0.25]) {
      game.hp = game.stats.HP * share;
      const old = JSON.stringify(battle.world.obstacles);
      giveTurn(battle, game);
      const { moves } = game.events.find((e) => e.type === 'shuffleSoon');
      assert.equal(JSON.stringify(battle.world.obstacles), old, 'only announced');
      battle.wait();
      // Someone steps onto a new place: that obstacle has to wait.
      const spot = moves[0].to;
      const nana = unitOf(battle, 'nana');
      const middle = [spot.x + (spot.w ?? 0) / 2, spot.y + (spot.h ?? 0) / 2];
      const free = pointFree(battle.world, battle.blockersFor(nana), ...middle, nana.r);
      if (free) put(nana, ...middle);
      giveTurn(battle, game);
      const done = game.events.find((e) => e.type === 'shuffle').moves;
      moved += done.length;
      if (free) assert.ok(!done.includes(moves[0]));
      for (const u of battle.alive()) assert.ok(pointFree(battle.world, battle.blockersFor(u), u.x, u.y, u.r), u.name);
      battle.wait();
    }
    giveTurn(battle, game);
    assert.equal(battle.shuffle, null, 'twice in all');
  }
  assert.ok(moved > 30, `${moved} moved`);
});

test('encounters: enough for every stop, everyone has room, and every picture and trait is there', () => {
  for (const stage of [1, 2, 3]) {
    const many = (kind) => encountersFor(data, stage, kind).length;
    assert.ok(many('battle') >= (stage === 1 ? 3 : 5) && many('elite') >= 2 && many('boss') === 1);
  }
  assert.equal(new Set(encounterIds(data)).size, data.encounters.list.length);
  for (const id of encounterIds(data)) {
    const battle = battleWith(id);
    for (const u of battle.units) {
      assert.ok(pointFree(battle.world, battle.blockersFor(u), u.x, u.y, u.r), `${id}: ${u.name}`);
      const met = ways(battle, u);
      assert.equal(met.length, battle.units.length - 1, `${id}: ${u.name} can get to everyone`);
    }
  }
  const met = [];
  const rng = createRng(1);
  for (let i = 0; i < 5; i++) met.push(pickEncounter(data, 2, 'battle', rng, met));
  assert.equal(new Set(met).size, 5);
  const more = encounterById(data, 's2-boss', { HP: 10 });
  assert.equal(more.grow.HP, encounterById(data, 's2-boss').grow.HP + 10);
});

test('random play with every ability: nobody ends inside anything, and the numbers stay in range', () => {
  const used = new Set();
  [...encounterIds(data), ...encounterIds(data)].forEach((id, n) => {
    const battle = battleWith(id, n + 5);
    const rng = createRng(n * 7 + 1);
    for (let i = 0; i < 90 && !battle.result; i++) {
      battle.nextTurn();
      if (battle.result) break;
      if (battle.active.side === 'hero') { battle.cp = 5; battle.active.mp = battle.active.stats.MP; }
      // Random turns mostly pick what is always possible, so an ability that has not been seen yet goes first.
      const unit = battle.active;
      const fresh = unit.abilities.filter((a) => NEW.includes(a.id) && !used.has(a.id) && !battle.blockedReason(unit, a));
      const done = i % 2 && fresh.some((a) => battle.candidates(unit, a).some((foe) => {
        const point = battle.aimPoint(unit, a, foe);
        return point && battle.act(a.id, point);
      }));
      if (!done) runPlan(battle, planRandomTurn(battle, rng));
      if (battle.lastAbility) used.add(battle.lastAbility);
      for (const u of battle.alive()) {
        assert.ok(pointFree(battle.world, battle.blockersFor(u), u.x, u.y, u.r), `${id}, turn ${i}, ${u.name}, ${battle.lastAbility}`);
        assert.ok(u.hp <= u.stats.HP && u.mp >= 0 && Number.isFinite(u.counter));
      }
      if (i % 9 === 0) battle.units[(i % 2) * 3].hp = 0; // Yukino or Nana, so that someone needs a second chance
      if (!battle.alive('hero').length) break;
    }
  });
  assert.deepEqual(NEW.filter((id) => !used.has(id)), [], 'every new ability was used');
});

test('the turn order shown before an action is the one that follows it, with every ability in every encounter', () => {
  const used = new Set();
  let checked = 0;
  [...encounterIds(data), ...encounterIds(data), ...encounterIds(data)].forEach((id, n) => {
    const battle = battleWith(id, n + 11);
    const rng = createRng(n * 5 + 3);
    for (let i = 0; i < 60 && !battle.result; i++) {
      battle.nextTurn();
      if (battle.result) break;
      const unit = battle.active;
      if (unit.side === 'enemy') {
        runPlan(battle, planTurn(battle));
        continue;
      }
      Object.assign(unit, { mp: unit.stats.MP, ult: 100, hp: unit.stats.HP });
      battle.cp = 5;
      const allowed = unit.abilities.filter((a) => !battle.blockedReason(unit, a)).sort((a, b) => used.has(a.id) - used.has(b.id) || rng.next() - 0.5);
      let done = false;
      for (const a of allowed) {
        const options = a.shape === 'spot' ? Array.from({ length: 12 }, () => ({ x: unit.x + rng.range(-3, 3), y: unit.y + rng.range(-3, 3) })) : battle.candidates(unit, a).map((u) => battle.aimPoint(unit, a, u)).filter(Boolean);
        for (const point of options) {
          const aim = aimAt(a, unit, point);
          if (!battle.canUse(unit, a, aim)) continue;
          const shown = battle.forecast(battle.delayOf(a), 40, battle.shiftsOf(a, battle.targets(unit, a, aim)));
          if (!battle.act(a.id, point)) continue;
          if (battle.result) return;
          // Whoever fell is gone from the list; everyone else stands where it said.
          for (const u of battle.alive()) assert.ok(Math.abs(shown.find((t) => t.id === u.id).ticks - u.counter) < 1e-6, `${id}, ${a.id}, ${u.name}`);
          used.add(a.id);
          checked++;
          done = true;
          break;
        }
        if (done) break;
      }
      if (!done) {
        const shown = battle.forecast(battle.waitPercent(), 1);
        battle.wait();
        assert.equal(battle.forecast(0, 1).length, shown.length);
      }
      if (i % 11 === 0 && battle.units[3].hp > 0 && battle.active.id !== 3) battle.units[3].hp = 0; // for Second chance
    }
  });
  const all = new Set(Object.values(data.units).filter((u) => u.side === 'hero').flatMap((u) => u.abilities).concat(NEW));
  assert.deepEqual([...all].filter((id) => data.abilities[id] && !used.has(id)), []);
  assert.ok(checked > 400, `${checked}`);
});
