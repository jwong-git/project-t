import assert from 'node:assert/strict';
import { test } from 'node:test';
import { data } from '../src/data/index.js';
import { planTurn, runPlan } from '../src/engine/ai.js';
import { Battle, baseDamage, createParty, restParty, speedFactor } from '../src/engine/battle.js';
import { createWorld, dist, insidePolygon, pointFree, sightOutline, viewOf } from '../src/engine/geometry.js';
import { reachField } from '../src/engine/pathing.js';
import { createRng } from '../src/engine/rng.js';
import { aimAt, touches } from '../src/engine/shapes.js';

const { rules } = data;
const near = (a, b, tolerance = 1e-6) => assert.ok(Math.abs(a - b) <= tolerance, `${a} is not close to ${b}`);
const newBattle = (index = 0, seed = 1) => new Battle(structuredClone(data), index, createParty(data), createRng(seed));

// Gives the turn to one unit, without waiting for the queue.
function giveTurn(battle, key) {
  const unit = battle.units.find((u) => u.key === key);
  for (const u of battle.units) u.counter = 50;
  unit.counter = 0;
  battle.nextTurn();
  assert.equal(battle.active, unit);
  return unit;
}
const kindOf = (unit, kind) => unit.abilities.find((a) => a.kind === kind);
const place = (unit, x, y) => Object.assign(unit, { x, y });

test('data: heroes cover every action, all four shapes, and the delay rules', () => {
  const used = rules.party.flatMap((key) => data.units[key].abilities.map((id) => data.abilities[id]));
  for (const key of rules.party) {
    const kinds = data.units[key].abilities.map((id) => data.abilities[id].kind);
    assert.deepEqual(kinds, ['attack', 'magic', 'skill', 'ult']);
  }
  assert.deepEqual([...new Set(used.map((a) => a.shape))].sort(), ['circle', 'fan', 'line', 'single']);
  const enemyOnly = new Set(Object.values(data.units).filter((u) => u.side === 'enemy').flatMap((u) => u.abilities));
  for (const [id, a] of Object.entries(data.abilities)) {
    if (a.kind === 'attack') assert.equal(a.delay, 100);
    if (a.kind === 'ult') assert.equal(a.delay, 160);
    if (a.kind === 'magic' && !enemyOnly.has(id)) assert.ok(a.mp > 0); // enemies pay nothing
    if (a.kind === 'skill' && a.cp !== undefined) assert.ok(a.cp >= 1 && a.cp <= 5);
    if (a.shape === 'fan') assert.ok(a.angle >= 60 && a.angle <= 90);
  }
});

test('data: every unit starts on free ground', () => {
  for (const [index] of data.battles.entries()) {
    const b = newBattle(index);
    for (const u of b.units) assert.ok(pointFree(b.world, b.blockersFor(u), u.x, u.y, u.r), `${b.def.name}: ${u.name}`);
  }
});

test('damage: formula B', () => {
  near(baseDamage(100, 100, 100), 50);
  near(baseDamage(100, 300, 300), 150);
  near(baseDamage(200, 120, 60), 160);
});

test('delay: speed factor and its limits', () => {
  near(speedFactor(100, 100, rules), 1);
  near(speedFactor(120, 100, rules), 0.8);
  near(speedFactor(70, 100, rules), 1.3);
  near(speedFactor(200, 100, rules), 0.6);
  near(speedFactor(10, 100, rules), 1.4);
});

test('delay: the average covers everyone and stays fixed when a unit falls', () => {
  const b = newBattle();
  const average = b.units.reduce((s, u) => s + u.stats.SPD, 0) / b.units.length;
  near(b.averageSpeed, average);
  b.units.at(-1).hp = 0;
  b.nextTurn();
  near(b.averageSpeed, average);
});

test('delay: wait 60%, move and wait 80%, and the forecast matches what happens', () => {
  const b = newBattle();
  b.nextTurn();
  assert.equal(b.waitPercent(), 60);
  const forecast = b.forecast(60, 1)[0];
  b.wait();
  near(b.active.counter, b.delayFor(b.active, 60));
  b.nextTurn();
  assert.equal(b.activeId, forecast.id);
  const u = giveTurn(b, 'melee');
  b.move(b.reach().pathTo({ x: u.x + 1, y: u.y }));
  assert.equal(b.waitPercent(), 80);
  assert.equal(b.forecast().length, 8);
});

test('movement: path length counts against MOV, over several steps', () => {
  const b = newBattle();
  const u = giveTurn(b, 'melee');
  b.move(b.reach().pathTo({ x: u.x + 2, y: u.y }));
  near(u.moveLeft, 3);
  const reach = b.reach();
  for (const cell of reach.cells) assert.ok(cell.cost <= 3 + 1e-6);
  b.move(reach.pathTo({ x: u.x, y: u.y + 1 }));
  near(u.moveLeft, 2);
  const before = { x: u.x, y: u.y };
  assert.deepEqual(b.move({ points: [before, { x: u.x, y: u.y + 2.5 }] }), []);
  near(u.y, before.y);
});

test('movement: goes around obstacles, and the detour costs more', () => {
  const world = createWorld({ polygon: [[0, 0], [10, 0], [10, 10], [0, 10]], obstacles: [{ type: 'box', x: 4.5, y: 2, w: 1, h: 6 }] });
  const start = { x: 3, y: 5 };
  const goal = { x: 7, y: 5 };
  const path = reachField(world, [], start, 0.45, 50).pathTo(goal);
  near(dist(path.points.at(-1), goal), 0);
  // The exact shortest way, keeping 0.45 m clear of both box corners, is about 8.64 m.
  assert.ok(path.length > 8.6 && path.length < 9, `length ${path.length}`);
  const short = reachField(world, [], start, 0.45, 5).pathTo(goal);
  assert.ok(short.length <= 5 && short.points.at(-1).x < 4.5);
});

test('movement: a boxed-in unit cannot move but can still end its turn (AT4)', () => {
  const b = newBattle();
  const u = giveTurn(b, 'tank');
  place(u, 0.46, 0.46);
  const others = b.units.filter((x) => x !== u);
  place(others[0], 1.38, 0.46);
  place(others[1], 0.46, 1.38);
  place(others[2], 1.2, 1.2);
  for (const cell of b.reach().cells) assert.ok(cell.cost < 0.4);
  assert.ok(b.wait().length);
  b.nextTurn();
  assert.notEqual(b.active, u);
});

test('MP: +5 at the start of each own turn, up to the maximum', () => {
  const b = newBattle();
  const u = b.units[0];
  u.mp = 10;
  giveTurn(b, 'melee');
  assert.equal(u.mp, 15);
  u.mp = u.stats.MP - 2;
  giveTurn(b, 'melee');
  assert.equal(u.mp, u.stats.MP);
});

test('CP and gauge: costs, gains and limits', () => {
  const b = newBattle();
  const foe = b.units.find((u) => u.side === 'enemy');
  foe.hp = 99999;
  let u = giveTurn(b, 'melee');
  place(foe, u.x + 1.2, u.y);
  for (const e of b.alive('enemy').filter((e) => e !== foe)) place(e, 18, 1 + e.id);
  assert.equal(b.act(kindOf(u, 'skill').id, foe), null, 'skill needs CP');
  assert.equal(b.act(kindOf(u, 'ult').id, foe), null, 'ultimate needs a full gauge');
  assert.ok(b.act(kindOf(u, 'attack').id, foe));
  assert.equal(b.cp, 1);
  assert.equal(u.ult, 8);
  u = giveTurn(b, 'melee');
  const mp = u.mp;
  assert.ok(b.act(kindOf(u, 'magic').id, foe));
  assert.equal(b.cp, 2);
  assert.equal(u.mp, mp - kindOf(u, 'magic').mp);
  u = giveTurn(b, 'melee');
  assert.ok(b.act(kindOf(u, 'skill').id, foe));
  assert.equal(b.cp, 0, 'a skill costs CP and gives none back');
  b.cp = 5;
  u = giveTurn(b, 'melee');
  u.ult = 100;
  assert.ok(b.act(kindOf(u, 'ult').id, foe));
  assert.equal(b.cp, 5, 'CP stays at its maximum');
  assert.equal(u.ult, 8, 'emptied, then +8 for the one hit');
  near(u.counter, b.delayFor(u, 160));
});

test('gauge: being hit adds half of the HP percentage lost', () => {
  const b = newBattle();
  const hero = b.units[0];
  const u = giveTurn(b, 'grunt');
  place(u, hero.x + 1.2, hero.y);
  const hit = b.act('grunt_attack', hero).find((e) => e.type === 'hit');
  near(hero.ult, (hit.damage / hero.stats.HP) * 50);
  assert.equal(b.cp, 0, 'enemies give no CP');
});

test('an attack on empty ground is refused, costs nothing, and the turn goes on (AT4)', () => {
  const b = newBattle();
  const u = giveTurn(b, 'nana');
  const before = { mp: u.mp, cp: b.cp };
  assert.equal(b.act('nana_magic', { x: 1, y: 1 }), null);
  assert.deepEqual({ mp: u.mp, cp: b.cp }, before);
  u.mp = 0;
  assert.equal(b.blockedReason(u, kindOf(u, 'magic')), 'Needs 18 MP');
  assert.ok(b.wait().length);
});

test('shapes: what each one touches', () => {
  const me = { x: 0, y: 0, r: 0.45 };
  const at = (x, y) => ({ x, y, r: 0.45 });
  const single = { shape: 'single', range: 2 };
  assert.ok(touches(single, me, {}, at(2.8, 0)));
  assert.ok(!touches(single, me, {}, at(3, 0)));
  const circle = { shape: 'circle', range: 4, radius: 1 };
  const aim = aimAt(circle, me, { x: 10, y: 0 });
  near(aim.x, 4);
  assert.ok(touches(circle, me, aim, at(5.4, 0)));
  assert.ok(!touches(circle, me, aim, at(5.5, 0)));
  const line = { shape: 'line', length: 5, width: 1 };
  const right = aimAt(line, me, { x: 1, y: 0 });
  assert.ok(touches(line, me, right, at(5.4, 0.6)));
  assert.ok(!touches(line, me, right, at(5.4, 0.9)), 'just past the corner');
  assert.ok(!touches(line, me, right, at(3, 1)));
  assert.ok(!touches(line, me, right, at(-1, 0)));
  const fan = { shape: 'fan', radius: 3, angle: 90 };
  const face = aimAt(fan, me, { x: 1, y: 0 });
  assert.ok(touches(fan, me, face, at(2, 2)));
  assert.ok(!touches(fan, me, face, at(0, 2)));
  assert.ok(!touches(fan, me, face, at(3.5, 0)));
});

test('area attacks hit every enemy inside and no ally', () => {
  const b = newBattle();
  const u = giveTurn(b, 'nana');
  const [a, c, d] = b.alive('enemy');
  place(a, 6, 6);
  place(c, 7, 6);
  place(d, 18, 1);
  place(b.units[0], 6.5, 7);
  const hits = b.act('nana_magic', { x: 6.5, y: 6 }).filter((e) => e.type === 'hit').map((e) => e.id);
  assert.deepEqual(hits.sort(), [a.id, c.id].sort());
  assert.equal(b.units[0].hp, b.units[0].stats.HP);
  assert.equal(u.ult, 16);
});

test('obstacles block every kind of attack, for both sides', () => {
  const b = newBattle();
  // The box at x 8.6 to 10.2, y 1.8 to 4.4 stands between these two.
  const heroes = rules.party.map((key) => b.units.find((u) => u.key === key));
  const foe = b.units.find((u) => u.key === 'grunt');
  for (const other of b.alive('enemy').filter((e) => e !== foe)) other.hp = 0;
  place(foe, 10.75, 3);
  for (const hero of heroes) {
    heroes.forEach((h, i) => place(h, 1, 1 + i * 2));
    giveTurn(b, hero.key);
    place(hero, 8.05, 3);
    hero.ult = 100;
    b.cp = 5;
    for (const a of hero.abilities.filter((a) => a.target !== 'ally')) {
      const reaches = { ...a, range: 9, radius: 9, length: 9 };
      assert.equal(b.targets(hero, reaches, aimAt(reaches, hero, foe)).length, 0, a.name);
      assert.deepEqual(b.shielded(hero, reaches, aimAt(reaches, hero, foe)), [foe], a.name);
      assert.equal(b.act(a.id, foe), null, a.name);
    }
    assert.equal(b.lockable(hero, hero.abilities[0]).length, 0);
    assert.ok(b.wait().length);
  }
  giveTurn(b, 'grunt');
  heroes.forEach((h, i) => place(h, 8.05, 1 + i * 1.2));
  for (const a of foe.abilities) assert.equal(b.act(a.id, heroes[0]), null, a.name);
});

const sees = (world, from, to) => {
  const view = viewOf(world, { ...from, r: 0.45 }, { ...to, r: 0.45 });
  return touches({ shape: 'single', range: 99 }, { ...from, r: 0.45 }, {}, { ...to, r: 0.45 }, view);
};

test('cover: only a fully hidden unit is safe, units do not block, and walls do', () => {
  const { world } = newBattle();
  assert.ok(!sees(world, { x: 8, y: 3 }, { x: 11, y: 3 }));
  assert.ok(sees(world, { x: 8, y: 1.2 }, { x: 11, y: 1.2 }));
  assert.ok(!sees(world, { x: 12.8, y: 4.6 }, { x: 16, y: 4.6 }), 'round posts block too');
  assert.ok(sees(world, { x: 8, y: 1.2 }, { x: 11, y: 2 }), 'its middle is hidden, its edge is not');
  const b = newBattle();
  const u = giveTurn(b, 'nana');
  const [front, back] = b.alive('enemy');
  place(u, 2, 6);
  place(front, 5, 6);
  place(back, 7, 6);
  assert.deepEqual(b.lockable(u, u.abilities[0]), [front, back]);
  // Battle 2 has a notch in its top wall: no shooting across it.
  assert.ok(!sees(newBattle(1).world, { x: 12, y: 1 }, { x: 18, y: 1 }));
});

// A unit past the edge of a round obstacle: its middle is hidden, part of its body is not.
const SHAPES = {
  single: { shape: 'single', range: 7, stat: 'ATK', power: 100, delay: 100 },
  circle: { shape: 'circle', range: 7, radius: 1.8, stat: 'ATK', power: 100, delay: 100 },
  line: { shape: 'line', length: 9, width: 1.2, stat: 'ATK', power: 100, delay: 100 },
  fan: { shape: 'fan', radius: 7, angle: 60, stat: 'ATK', power: 100, delay: 100 },
};
for (const attacker of ['nana', 'shooter']) {
  test(`cover: a ${attacker} hits a unit partly behind an obstacle with every shape, but not a hidden one`, () => {
    for (const [name, shape] of Object.entries(SHAPES)) {
      const b = newBattle();
      const u = giveTurn(b, attacker);
      const target = b.foesOf(u)[0];
      for (const other of b.foesOf(u).slice(1)) other.hp = 0;
      u.abilities = [{ ...shape, id: 'x', name }];
      const [post] = b.world.posts;
      place(u, post.x - post.r - 2, post.y);
      // The edge of the obstacle's shadow, 3 m behind the attacker's side of it.
      const edge = Math.asin(post.r / (post.r + 2));
      const at = (angle) => place(target, u.x + Math.cos(angle) * 5, u.y + Math.sin(angle) * 5);
      at(edge - 0.02);
      assert.ok(!viewOf(b.world, u, target).clear);
      assert.deepEqual(b.lockable(u, u.abilities[0]), [target], name);
      assert.equal(b.inCover(u, u.abilities[0]).length, 0, name);
      const point = b.aimPoint(u, u.abilities[0], target);
      const hp = target.hp;
      assert.ok(b.act('x', point), `${name}: the lock-on aim is a real attack`);
      assert.ok(target.hp < hp, name);
      giveTurn(b, attacker);
      at(edge - 0.12);
      assert.deepEqual(b.inCover(u, u.abilities[0]), [target], `${name}: hidden`);
      assert.equal(b.act('x', target), null, name);
    }
  });
}

test('cover: a narrow line misses a visible part that lies outside it', () => {
  const b = newBattle();
  const u = giveTurn(b, 'nana');
  const target = b.foesOf(u)[0];
  const [post] = b.world.posts;
  place(u, post.x - post.r - 2, post.y);
  const angle = Math.asin(post.r / (post.r + 2)) - 0.02;
  place(target, u.x + Math.cos(angle) * 5, u.y + Math.sin(angle) * 5);
  const line = { shape: 'line', length: 9, width: 0.2 };
  const straight = aimAt(line, u, { x: u.x + Math.cos(angle - 0.06), y: u.y + Math.sin(angle - 0.06) });
  assert.equal(b.targets(u, line, straight).length, 0);
  assert.ok(b.shielded(u, line, straight).includes(target));
  assert.ok(b.targets(u, line, aimAt(line, u, b.aimPoint(u, line, target))).includes(target));
});

// Compares the rule with a fine grid of points on the body, inside the coloured area: the shape, cut to what the attacker sees.
test('what the screen colours and what gets hit always agree, for all four shapes', () => {
  const r = 0.45;
  const inShape = (a, from, aim, p) => {
    const d = dist(from, p);
    if (a.shape === 'single') return true;
    if (a.shape === 'circle') return dist(aim, p) <= a.radius;
    const off = Math.atan2(p.y - from.y, p.x - from.x) - aim.angle;
    if (a.shape === 'line') return d * Math.cos(off) >= 0 && d * Math.cos(off) <= a.length && Math.abs(d * Math.sin(off)) <= a.width / 2;
    return d <= a.radius && Math.cos(off) >= Math.cos((a.angle * Math.PI) / 360);
  };
  let partly = 0;
  for (const index of data.battles.keys()) {
    const { world } = newBattle(index);
    const { bounds } = world;
    const rng = createRng(index + 9);
    const spot = () => {
      for (;;) {
        const p = { x: bounds.x + rng.next() * bounds.w, y: bounds.y + rng.next() * bounds.h, r };
        if (pointFree(world, [], p.x, p.y, r)) return p;
      }
    };
    for (let i = 0; i < 25; i++) {
      const from = spot();
      const outline = sightOutline(world, from).map((p) => [p.x, p.y]);
      for (let k = 0; k < 12; k++) {
        const to = spot();
        if (dist(from, to) < 2 * r) continue;
        const view = viewOf(world, from, to);
        for (const a of Object.values(SHAPES)) {
          if (a.shape === 'single' && dist(from, to) > a.range + 2 * r) continue;
          const aim = aimAt(a, from, { x: to.x + (rng.next() - 0.5) * 3, y: to.y + (rng.next() - 0.5) * 3 });
          let coloured = 0;
          let total = 0;
          for (let x = -r; x <= r; x += 0.03) {
            for (let y = -r; y <= r; y += 0.03) {
              if (Math.hypot(x, y) > r) continue;
              const p = { x: to.x + x, y: to.y + y };
              total++;
              if (inShape(a, from, aim, p) && insidePolygon(outline, p.x, p.y)) coloured++;
            }
          }
          const hit = touches(a, from, aim, to, view);
          const where = JSON.stringify({ index, shape: a.shape, from, to, aim, coloured, total });
          // One or two grid points can be rounding, and a sliver can fall between them.
          if (coloured > 2) assert.ok(hit, where);
          if (hit && !coloured) assert.ok(!touches(a, from, aim, { ...to, r: r - 0.06 }, viewOf(world, from, { ...to, r: r - 0.06 })), where);
          if (coloured && coloured < total) partly++;
        }
      }
    }
  }
  assert.ok(partly > 100, `${partly} partly covered bodies checked`);
});

// Shouta beside one hurt ally, with everyone else far away.
function healing() {
  const b = newBattle();
  const u = giveTurn(b, 'shouta');
  const [ally, tank, , nana] = b.units;
  place(u, 3, 6);
  place(ally, 6, 6);
  place(tank, 1, 1);
  place(nana, 1, 11);
  b.alive('enemy').forEach((e, i) => place(e, 18, 2 + i * 3));
  return { b, u, ally, tank, heal: kindOf(u, 'magic') };
}

test('heal: gives HP from MAG, costs MP and the turn, and gives no CP and no gauge', () => {
  const { b, u, ally, heal } = healing();
  ally.hp = 100;
  u.ult = 40;
  b.cp = 2;
  const { mp } = u;
  const events = b.act(heal.id, ally);
  const amount = Math.round((heal.power / 100) * u.stats.MAG);
  assert.deepEqual(events.map((e) => e.type), ['cast', 'heal']);
  assert.equal(events[1].amount, amount);
  assert.equal(ally.hp, 100 + amount);
  assert.equal(u.mp, mp - heal.mp);
  assert.equal(b.cp, 2);
  assert.equal(u.ult, 40);
  assert.equal(ally.ult, 0);
  near(u.counter, b.delayFor(u, heal.delay));
});

test('heal: stops at full HP, works on the caster, and a damage boost raises it like MAG', () => {
  const { b, u, ally, heal } = healing();
  ally.hp = ally.stats.HP - 10;
  assert.equal(b.act(heal.id, ally)[1].amount, 10);
  giveTurn(b, 'shouta');
  u.hp = 50;
  u.mp = heal.mp;
  u.buff = 2;
  assert.deepEqual(b.lockable(u, heal), [u]);
  b.act(heal.id, u);
  assert.equal(u.hp, 50 + Math.round((heal.power / 100) * u.stats.MAG * 1.2));
});

test('heal: refused for full HP, the fallen, enemies and out of range, and it costs nothing', () => {
  const { b, u, ally, tank, heal } = healing();
  const foe = b.alive('enemy')[0];
  assert.equal(b.blockedReason(u, heal), 'Nobody is hurt');
  assert.equal(b.act(heal.id, ally), null, 'everyone has full HP');
  foe.hp = 10;
  place(foe, 3, 8);
  assert.equal(b.act(heal.id, foe), null, 'an enemy');
  ally.hp = 0;
  assert.equal(b.act(heal.id, ally), null, 'nobody comes back');
  ally.hp = ally.stats.HP;
  tank.hp = 10;
  place(tank, 18, 10);
  assert.equal(b.blockedReason(u, heal), null);
  assert.equal(b.act(heal.id, tank), null, 'too far');
  assert.equal(b.act(heal.id, ally), null, 'full HP');
  assert.equal(foe.hp, 10);
  assert.equal(u.mp, u.stats.MP);
  assert.equal(b.active, u);
  place(tank, 5, 7);
  u.mp = heal.mp - 1;
  assert.equal(b.act(heal.id, tank), null, 'too little MP');
});

test('heal: obstacles block it like an attack, and the ally who needs it most comes first', () => {
  const { b, u, ally, tank, heal } = healing();
  ally.hp = 300;
  tank.hp = 100;
  place(u, 8.05, 3);
  place(ally, 10.75, 3);
  place(tank, 6, 3);
  assert.deepEqual(b.inCover(u, heal), [ally]);
  assert.deepEqual(b.lockable(u, heal), [tank]);
  assert.equal(b.act(heal.id, ally), null);
  place(ally, 7, 1);
  assert.deepEqual(b.lockable(u, heal), [tank, ally]);
});

test('AI: heals an ally who is badly hurt, walks up to do it, and never heals the healthy', () => {
  const { b, u, ally, heal } = healing();
  ally.hp = 60;
  place(ally, 11, 6);
  const plan = planTurn(b);
  assert.equal(plan.abilityId, heal.id);
  assert.ok(plan.path, 'it has to walk first');
  runPlan(b, plan);
  assert.ok(ally.hp > 60);
  ally.hp = ally.stats.HP;
  giveTurn(b, 'shouta');
  u.mp = u.stats.MP;
  assert.notEqual(planTurn(b).abilityId, heal.id);
});

test('AI: walks around cover to attack instead of waiting behind it', () => {
  const b = newBattle();
  const g = b.units.find((u) => u.key === 'shooter');
  for (const u of b.units) if (u !== g && u.key !== 'tank') u.hp = 0;
  place(g, 10.75, 3);
  place(b.units[1], 8.05, 3);
  g.stats = { ...g.stats, MOV: 0.5 };
  const start = { x: g.x, y: g.y };
  giveTurn(b, 'shooter');
  runPlan(b, planTurn(b));
  assert.ok(dist(g, start) > 0.4, 'it moves');
  for (let i = 0; i < 12 && b.units[1].hp === b.units[1].stats.HP; i++) {
    giveTurn(b, 'shooter');
    runPlan(b, planTurn(b));
  }
  assert.ok(b.units[1].hp < b.units[1].stats.HP, 'and in the end it attacks');
});

test('bubbles: heal, MP and buff work when walked over; enemies cannot take them', () => {
  const b = newBattle();
  const u = giveTurn(b, 'melee');
  u.hp = 100;
  u.mp = 5;
  b.bubbles = [
    { id: 1, kind: 'heal', x: u.x + 1, y: u.y, until: 999 },
    { id: 2, kind: 'mp', x: u.x + 2, y: u.y, until: 999 },
    { id: 3, kind: 'buff', x: u.x + 3, y: u.y, until: 999 },
  ];
  const [move] = b.move(b.reach().pathTo({ x: u.x + 3, y: u.y }));
  assert.equal(move.pickups.length, 3);
  assert.equal(u.hp, 100 + 130);
  assert.equal(u.mp, 25);
  assert.equal(b.bubbles.length, 0);
  const foe = b.alive('enemy')[0];
  near(b.expectedDamage(u, kindOf(u, 'attack'), foe), baseDamage(100, 144, 60));
  b.wait();
  assert.equal(u.buff, 1);
  giveTurn(b, 'melee');
  b.wait();
  assert.equal(u.buff, 0);
  const g = giveTurn(b, 'grunt');
  b.bubbles = [{ id: 4, kind: 'heal', x: g.x - 1, y: g.y, until: 9999 }];
  b.move(b.reach().pathTo({ x: g.x - 2, y: g.y }));
  assert.equal(b.bubbles.length, 1);
});

test('bubbles: one every 3 rounds, gone after 3 rounds, never more than 3', () => {
  const b = newBattle(0, 5);
  let most = 0;
  for (let i = 0; i < 200; i++) {
    b.nextTurn();
    most = Math.max(most, b.bubbles.length);
    for (const bubble of b.bubbles) assert.ok(bubble.until > b.time && bubble.until <= b.time + 300);
    b.wait();
  }
  assert.ok(most >= 1 && most <= 3);
  assert.equal(b.nextBubbleId - 1, Math.floor(b.time / 300));
});

test('between battles: 30% HP back, no MP, fallen heroes return, CP carries over', () => {
  const party = createParty(data);
  party.cp = 3;
  Object.assign(party.heroes[0], { hp: 0, mp: 7 });
  party.heroes[1].hp = 700;
  const next = restParty(party, data);
  assert.equal(next.heroes[0].hp, 156);
  assert.equal(next.heroes[0].mp, 7);
  assert.equal(next.heroes[1].hp, 720);
  assert.equal(next.cp, 3);
});

test('win and lose are detected', () => {
  const b = newBattle();
  const u = giveTurn(b, 'melee');
  const [foe, ...rest] = b.alive('enemy');
  rest.forEach((e) => (e.hp = 0));
  foe.hp = 1;
  place(foe, u.x + 1.2, u.y);
  assert.equal(b.act('melee_attack', foe).at(-1).result, 'win');
  const c = newBattle();
  const g = giveTurn(c, 'grunt');
  const [hero, ...others] = c.alive('hero');
  others.forEach((h) => (h.hp = 0));
  hero.hp = 1;
  place(hero, g.x - 1.2, g.y);
  assert.equal(c.act('grunt_attack', hero).at(-1).result, 'lose');
});

test('whole battles keep every rule limit, and a seed replays the same battle', () => {
  const run = (index) => {
    const b = newBattle(index, 42);
    while (!b.result && b.turns < 300) {
      b.nextTurn();
      runPlan(b, planTurn(b));
      assert.ok(b.cp >= 0 && b.cp <= 5 && b.bubbles.length <= 3);
      for (const u of b.alive()) {
        assert.ok(u.hp <= u.stats.HP && u.mp >= 0 && u.mp <= u.stats.MP && u.ult <= 100);
        assert.ok(pointFree(b.world, b.blockersFor(u), u.x, u.y, u.r), `${u.name} stands inside something`);
      }
    }
    return [b.result, b.turns, b.units.map((u) => u.hp)];
  };
  for (const index of data.battles.keys()) {
    const first = run(index);
    assert.ok(first[0]);
    assert.deepEqual(run(index), first);
  }
});

test('walking range: in open ground its edge is a true circle', () => {
  const world = createWorld({ polygon: [[0, 0], [20, 0], [20, 20], [0, 20]], obstacles: [] });
  const start = { x: 10.07, y: 9.91 };
  const reach = reachField(world, [], start, 0.45, 5, 0.5);
  for (let row = 0; row < 80; row++) {
    for (let col = 0; col < 80; col++) {
      const away = 5 - Math.hypot((col + 0.5) * 0.25 - start.x, (row + 0.5) * 0.25 - start.y);
      if (Math.abs(away) < 0.2) near(reach.depth(row * reach.cols + col), away);
    }
  }
  assert.equal(reach.cells.length, reachField(world, [], start, 0.45, 5).cells.length, 'the margin adds no walking distance');
});
