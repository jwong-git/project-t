// The rules of a run, the skill tree and saving.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { data } from '../src/data/index.js';
import { planTurn } from '../src/engine/ai.js';
import { replay, stamp, step } from '../src/engine/replay.js';
import { fitHero, makeGem, reforgeLine } from '../src/engine/gems.js';
import { createRng } from '../src/engine/rng.js';
import { makeMap } from '../src/run/map.js';
import { Run } from '../src/run/run.js';
import { Save } from '../src/run/save.js';
import { addExp, buy, expOf, milestones, newProgress, tiersOf, whyNot, withTree } from '../src/run/tree.js';
import { autoRun, treeWith } from './autorun.js';

const fresh = (seed = 1, tree = []) => new Run(data, { ...newProgress(), tree }, { seed });
// A run standing at a stop of this kind.
function at(kind, { seed = 1, coins = 0, tree = [], stage = 1 } = {}) {
  for (let s = seed; s < seed + 400; s++) {
    const run = fresh(s, tree);
    run.jump(stage);
    for (let c = 0; c < run.state.map.cols.length; c++) {
      const options = run.choices();
      const i = options.find((o) => run.state.map.cols[c][o] === kind);
      run.state.coins = coins;
      if (i !== undefined && run.enter(i)) return run;
      run.enter(options[0]);
      run.state.stop = null;
    }
  }
  throw new Error(`no ${kind}`);
}
const win = (run, change = () => {}) => {
  const battle = run.battle();
  change(battle);
  battle.result = 'win';
  return run.finish(battle);
};

test('1,000 maps of each stage: no dead end, every road can be left, and has a place to recover or to spend', () => {
  for (const stage of [1, 2, 3]) for (let seed = 1; seed <= 1000; seed++) {
    const { cols, edges } = makeMap(stage, createRng(seed * 7 + stage).next);
    assert.equal(cols.length, stage === 1 ? 6 : 8);
    assert.deepEqual(cols.at(-1), ['boss']);
    assert.ok(cols[0].every((k) => k === (stage === 1 ? 'battle' : 'camp')));
    const next = (c, i) => edges.filter(([a, f]) => a === c && f === i).map(([, , t]) => t);
    const walk = (c, i, seen, split) => {
      const now = [...seen, cols[c][i]];
      if (c === cols.length - 1) {
        assert.ok(now.slice(1).some((k) => k === 'shop' || k === 'camp'), `stage ${stage}, map ${seed}: ${now}`);
        assert.ok(split, `stage ${stage}, map ${seed}: this road cannot be left`);
        return;
      }
      const to = next(c, i);
      assert.ok(to.length, 'a dead end');
      for (const t of to) walk(c + 1, t, now, split || (c > 0 && to.length > 1));
    };
    cols[0].forEach((_, i) => walk(0, i, [], false));
    cols.forEach((col, c) => c && col.forEach((_, i) => assert.ok(edges.some(([a, , t]) => a === c - 1 && t === i), 'nobody gets there')));
  }
});

test('nothing recovers after a battle, and whoever fell stands up with a little HP', () => {
  const run = at('battle');
  win(run, (battle) => {
    const [a, b, c] = battle.units;
    a.hp = 123;
    a.mp = 7;
    b.hp = 0;
    c.ult = 60;
  });
  const [a, b, c] = run.state.party.heroes;
  assert.deepEqual([a.hp, a.mp, c.ult], [123, 7, 60]);
  assert.equal(b.hp, Math.round(b.maxHp * data.run.standUp / 100));
});

test('a won battle gives gems and coins by kind and stage, and a lost one ends the run', () => {
  for (const kind of ['battle', 'elite', 'boss']) {
    const run = at(kind);
    const bag = run.state.party.bag.length;
    const { gems, coins, stageDone } = win(run);
    assert.deepEqual(gems.map((g) => g.level), data.run.gems[kind]);
    assert.equal(run.state.party.bag.length, bag + gems.length);
    assert.equal(coins, data.run.coins[kind][0]);
    assert.equal(run.state.coins, coins);
    assert.equal(stageDone, kind === 'boss');
    assert.equal(run.state.stage, kind === 'boss' ? 2 : 1);
  }
  const last = at('boss', { stage: 3 });
  win(last);
  assert.equal(last.state.over, 'won');
  const run = at('battle');
  const battle = run.battle();
  battle.result = 'lose';
  assert.equal(run.finish(battle).won, false);
  assert.equal(run.state.over, 'lost');
  assert.deepEqual(run.choices(), []);
});

test('shop: Rest once for the whole party, gems for their price, and nothing without the coins', () => {
  const run = at('shop', { coins: 500 });
  for (const h of run.state.party.heroes) Object.assign(h, fitHero(data, h), { hp: 100, mp: 0 });
  const price = run.restPrice;
  assert.ok(run.buyRest());
  assert.equal(run.state.coins, 500 - price);
  for (const h of run.state.party.heroes) assert.deepEqual([h.hp, h.mp], [100 + Math.round(h.maxHp * 0.25), Math.round(h.maxMp * 0.25)]);
  assert.equal(run.buyRest(), false);
  const { shelf } = run.state.stop;
  assert.equal(shelf.length, 3);
  const bag = run.state.party.bag.length;
  assert.ok(run.buyGem(0));
  assert.equal(run.buyGem(0), null, 'sold');
  assert.equal(run.state.party.bag.length, bag + 1);
  run.state.coins = 0;
  assert.equal(run.buyGem(1), null);
  assert.equal(run.state.coins, 0);
  assert.equal(run.reroll(), false, 'only with the first milestone');
});

const twins = (run) => {
  const rng = createRng(5);
  run.state.party.bag = [1, 2, 3, 4].map((id) => ({ ...makeGem(data, 'P', 1, rng), id }));
  run.state.party.nextGem = 5;
};

test('combining costs more each time in a shop, and nothing at a forge, where it can break', () => {
  const shop = at('shop', { coins: 500 });
  twins(shop);
  const first = shop.combinePrice;
  assert.ok(shop.combine(1, 2).gem);
  assert.equal(shop.state.coins, 500 - first);
  assert.ok(shop.combinePrice > first);

  let broke = 0;
  let used = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const forge = at('forge', { seed: seed * 3 });
    twins(forge);
    assert.equal(forge.risk, 0);
    assert.ok(forge.combine(1, 2).gem, 'the first use never breaks');
    assert.equal(forge.risk, 10);
    forge.state.stop.uses = 5;
    used++;
    const out = forge.combine(3, 4);
    const ids = forge.state.party.bag.map((g) => g.id);
    if (out.broke) {
      broke++;
      assert.ok(ids.includes(3) && !ids.includes(4), 'only the second gem is lost');
      assert.ok(forge.state.stop.closed);
      assert.equal(forge.reforge(3, 0), null, 'closed');
    } else assert.equal(out.gem.level, 2);
  }
  assert.ok(Math.abs(broke / used - 0.5) < 0.1, `${broke} of ${used} broke at 50%`);
});

test('reforging draws one line again; a break keeps the gem', () => {
  const run = at('forge');
  twins(run);
  const before = structuredClone(run.state.party.bag[0]);
  const { gem } = run.reforge(1, 0);
  assert.equal(gem.id, before.id);
  assert.ok(gem.stats.length <= data.gems.maxLines);
  for (let uses = 9; !run.state.stop.closed; uses++) {
    run.state.stop.uses = uses;
    const was = structuredClone(run.state.party.bag);
    if (run.reforge(2, 0).broke) assert.deepEqual(run.state.party.bag, was);
  }
});

test('every event has two choices that do what they say, and hurting never fells anyone', () => {
  for (const [id, plan] of Object.entries(data.run.events)) for (const n of ['1', '2']) for (let seed = 1; seed < 12; seed++) {
    const run = at('event', { coins: 100, seed: seed * 5 });
    run.state.stop.event = id;
    run.state.party.heroes.forEach((h) => (h.hp = 3));
    const bag = run.state.party.bag.length;
    assert.equal(run.leave(), false, 'a choice must be made');
    const out = run.choose(n);
    assert.equal(run.state.coins, 100 + out.coins);
    assert.equal(run.state.party.bag.length, bag + out.gems.length);
    if (plan[n].greater) assert.ok(out.gems[0].greater && out.gems[0].level === plan[n].greater);
    assert.ok(run.state.party.heroes.every((h) => h.hp > 0));
    assert.equal(run.choose(n), null, 'only once');
    const { stronger, late, boost } = run.state.next;
    assert.ok(run.leave());
    run.state.stop = { kind: 'battle', encounter: 's1-toys', seed: 5 };
    const now = run.battle();
    run.state.next = {};
    const plain = run.battle();
    const foe = (b) => b.units.find((u) => u.side === 'enemy').stats.HP;
    assert.equal(foe(now) > foe(plain), Boolean(stronger));
    if (late) assert.ok(now.units[0].counter > plain.units[0].counter);
    if (boost) assert.notDeepEqual(now.units[0].stats, plain.units[0].stats);
  }
  const poor = at('event');
  poor.state.stop.event = 'teapot';
  assert.ok(!poor.canChoose(1) && poor.canChoose(2));
});

test('a saved run opens again exactly as it was, at every stop, and closing it changes nothing that comes', { timeout: 120_000 }, () => {
  const kinds = new Set();
  const play = (reopen) => autoRun({ ...newProgress(), tree: treeWith(3, 4) }, 11, 'beginner', {
    watch: !reopen ? undefined : (run) => {
      kinds.add(run.state.stop.kind);
      const again = new Run(data, { ...newProgress(), tree: treeWith(3, 4) }, { state: JSON.parse(JSON.stringify(run.save())) });
      assert.deepEqual(again.state, run.state);
      return again;
    },
  });
  const plain = play(false);
  assert.deepEqual(play(true).run.state, plain.run.state);
  assert.ok(kinds.size >= 5, [...kinds].join());
});

test('every lost run gives a skill point, left-over EXP is kept, and a won run gives more', () => {
  assert.ok(expOf(data, {}, false) >= data.run.exp.perPoint);
  const won = expOf(data, { battle: 6, elite: 3, boss: 3 }, true);
  const after = addExp(data, { ...newProgress(), exp: 7 }, won);
  assert.equal(after.points * data.run.exp.perPoint + after.exp, won + 7);
});

test('the skill tree: ten upgrades and three points for a milestone, which opens the next tier', () => {
  const { tiers } = data.run.tree;
  let p = { ...newProgress(), points: 100 };
  assert.ok(tiers.every((t) => t.upgrades.length === 12));
  assert.ok(whyNot(data, p, tiers[1].upgrades[0].id));
  for (let i = 0; i < 10; i++) {
    assert.ok(whyNot(data, p, tiers[0].milestone.id));
    p = buy(data, p, tiers[0].upgrades[i].id);
  }
  assert.equal(buy(data, p, tiers[0].upgrades[0].id), null, 'not twice');
  p = buy(data, p, tiers[0].milestone.id);
  assert.equal(p.points, 87);
  assert.equal(milestones(data, p), 1);
  assert.ok(tiersOf(data, p)[1].open && !tiersOf(data, p)[2].open);
  assert.ok(buy(data, p, tiers[1].upgrades[0].id));
});

test('every upgrade changes something in a run, and the game data itself stays as it is', () => {
  const was = JSON.stringify(data);
  for (const tier of data.run.tree.tiers) for (const u of [...tier.upgrades, tier.milestone]) {
    const plain = fresh(3);
    const run = fresh(3, [u.id]);
    const look = (r) => {
      const battle = (r.state.stop = { kind: 'battle', encounter: 's1-toys', seed: 1 }, r.battle());
      return JSON.stringify([withTree(data, { tree: r.state.tree }).units, r.data.abilities, r.data.gems, r.state.party.bag.length, battle.units.map((x) => x.ult)]);
    };
    if (u.shelf || u.rerolls) assert.equal(at('shop', { tree: [u.id] }).state.stop.shelf.length, 4);
    else if (u.safe) {
      const forge = at('forge', { tree: [u.id] });
      forge.state.stop.uses = 1;
      assert.equal(forge.risk, 0);
    } else assert.notEqual(look(run), look(plain), u.text);
  }
  assert.equal(JSON.stringify(data), was);
});

test('saving: kept between visits, a damaged or missing save is no problem, and an old run ends without losing progress', () => {
  const box = new Map();
  const storage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v), removeItem: (k) => box.delete(k) };
  const save = new Save({ storage });
  assert.ok(save.works && !save.run);
  save.write({ run: fresh().save(), progress: { ...newProgress(), points: 4 } });
  const again = new Save({ storage });
  assert.equal(again.progress.points, 4);
  assert.deepEqual(again.run, save.run);
  box.set('project-t', JSON.stringify({ ...JSON.parse(box.get('project-t')), v: 0 }));
  assert.equal(new Save({ storage }).run, null);
  assert.equal(new Save({ storage }).progress.points, 4);
  box.set('project-t', '{oops');
  assert.equal(new Save({ storage }).progress.points, 0);
  const none = new Save({ storage: { setItem() { throw new Error('no'); } } });
  assert.equal(none.works, false);
  assert.equal(none.write({ run: null }), false);
});

test('a battle opened again from its list of actions goes on exactly the same, in every encounter', { timeout: 200_000 }, () => {
  const stops = data.encounters.list;
  assert.ok(stops.length > 10);
  const turn = (battle) => {
    const plan = planTurn(battle);
    if (plan.path) step(battle, 'move', plan.path);
    if (battle.result) return;
    if (!(plan.abilityId && step(battle, 'act', plan.abilityId, plan.point))) step(battle, 'wait');
  };
  for (const [i, { id }] of stops.entries()) {
    const run = fresh(i + 1);
    run.gift(9);
    run.state.party.unlockAll = i % 2 === 0;
    run.state.stop = { ...at('battle', { seed: i + 1 }).state.stop, encounter: id, seed: i + 7 };
    let battle = run.battle();
    for (let n = 0; n < 24 && !battle.result; n++) {
      step(battle, 'nextTurn');
      if (battle.result) break;
      turn(battle);
      if (n % 6 !== 5) continue;
      // Through the save, as text. The copy plays on from here, against the original.
      const kept = JSON.parse(JSON.stringify({ log: battle.log, stamp: stamp(battle) }));
      const copy = run.battle();
      assert.ok(replay(copy, kept), `${id}, turn ${n}`);
      for (const b of [battle, copy]) for (let k = 0; k < 3 && !b.result; k++) {
        step(b, 'nextTurn');
        if (!b.result) turn(b);
      }
      assert.equal(JSON.stringify([copy.units, copy.cp, copy.time, copy.bubbles, copy.bombs, copy.result]), JSON.stringify([battle.units, battle.cp, battle.time, battle.bubbles, battle.bombs, battle.result]), id);
      battle = copy;
    }
  }
  const run = at('battle');
  const battle = run.battle();
  assert.equal(replay(battle, { log: [['nextTurn'], ['act', 'none', { x: 1, y: 1 }]], stamp: '' }), false);
  assert.equal(replay(run.battle(), { log: [['constructor']], stamp: '' }), false);
});

test('reforging a found gem is a fair draw: on average it is worth what it was', () => {
  const rng = createRng(3);
  const { gems } = data;
  const worth = ({ stat, v, percent }) => (stat === 'MOV' ? v / gems.movePerPercent : stat === 'SPD' ? v / gems.speedShare : percent ? v : v / gems.flatPerPercent[stat]);
  for (const level of [1, 2, 3]) for (const el of ['P', 'L']) {
    let [was, is] = [0, 0];
    for (let i = 0; i < 4000; i++) {
      const gem = makeGem(data, el, level, rng);
      was += worth(gem.stats[0]);
      assert.equal(reforgeLine(data, gem, 0, rng).stats.length, gem.stats.length);
      is += worth(reforgeLine(data, gem, 0, rng).stats[0]);
    }
    assert.ok(is / was > 0.93 && is / was < 1.07, `${el}${level}: ${(is / was).toFixed(2)}`);
  }
});
