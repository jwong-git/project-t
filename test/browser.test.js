// Runs in a real headless Chrome: acceptance test AT3, then the game itself with mouse and keyboard.
// Uses the installed Chrome, or the one in CHROME_PATH.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { buildGame } from '../tools/build.mjs';
import { data } from '../src/data/index.js';

let browser;
let gameUrl;
before(async () => {
  const path = process.env.CHROME_PATH;
  browser = await chromium.launch(path ? { executablePath: path } : { channel: 'chrome' });
  gameUrl = pathToFileURL(await buildGame('beta')).href;
});
after(() => browser?.close());

async function openPage(url = 'about:blank', options = {}) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 }, ...options });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.stack));
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  return { page, errors };
}

async function autoBattles(total, policy) {
  const { outputFiles } = await build({ entryPoints: ['test/autoplay.js'], bundle: true, write: false, format: 'iife', globalName: 'autoplay' });
  const pages = 4;
  const parts = await Promise.all(Array.from({ length: pages }, async (_, i) => {
    const { page, errors } = await openPage();
    await page.addScriptTag({ content: outputFiles[0].text });
    const part = await page.evaluate(([from, n, p]) => autoplay.autoBattles(from, n, p), [(i * total) / pages, total / pages, policy]);
    assert.deepEqual(errors, []);
    await page.close();
    return part;
  }));
  const sum = (key) => parts.reduce((s, p) => s + p[key], 0);
  return { played: sum('played'), win: sum('win'), lose: sum('lose'), unfinished: sum('unfinished'), longest: Math.max(...parts.map((p) => p.longest)) };
}

test('AT3: 200 AI-vs-AI battles all end within 300 turns', { timeout: 300_000 }, async (t) => {
  const result = await autoBattles(200, 'smart');
  t.diagnostic(JSON.stringify(result));
  assert.equal(result.played, 200);
  assert.equal(result.unfinished, 0);
});

test('60 more battles where the heroes act at random also end', { timeout: 300_000 }, async (t) => {
  const result = await autoBattles(60, 'randomHeroes');
  t.diagnostic(JSON.stringify(result));
  assert.equal(result.unfinished, 0);
});

// The camera glides at the start of a turn and after a choice, so places on the screen are only right once it is still.
const ready = (page) => page.waitForFunction(() => (projectT.mode === 'move' && !projectT.view.gliding && !projectT.waitedJustNow) || projectT.mode === 'panel', null, { timeout: 20_000 });
const still = (page) => page.waitForFunction(() => !projectT.view.gliding);
// Chooses Move, which shows the whole field and lets the ground be pressed.
async function startWalk(page) {
  await page.keyboard.press('m');
  await still(page);
}
async function wholeField(page) {
  await page.keyboard.press('6');
  await still(page);
}
// Start, Next and Retry lead to the gem screen. Without a gem placed, the battle is played as in v0.2.0.
async function enter(page, button) {
  await page.click(button);
  await page.click('#fight');
}
// On the gem screen: puts a gem into every slot that shows, as far as there are gems, and starts the battle.
async function fillGems(page, gems) {
  for (let i = 0; gems && i < 3 && (await page.locator('.board.one .slot:not(.full)').count()) && (await page.locator('.bag .gem').count()); i++) {
    await page.click('.bag .gem');
    await page.click('.board.one .slot:not(.full)');
  }
  await page.click('#fight');
}
const modeOf = (page) => page.evaluate(() => projectT.mode);
const visiblePanel = (page) => page.evaluate(() => document.querySelector('.panel:not([hidden])')?.dataset.panel ?? null);
async function clickAt(page, point) {
  await still(page);
  const p = await page.evaluate((w) => projectT.view.toClient(w), point);
  await page.mouse.move(p.x, p.y);
  await page.mouse.click(p.x, p.y);
}

// Picks an ability by key or by tap, through the second hand if its kind has several.
async function chooseAbility(page, id, touch) {
  const way = () => page.evaluate((wanted) => {
    const { battle, hud } = projectT;
    const ability = battle.active.abilities.find((a) => a.id === wanted);
    const { list, page: at, pages } = hud.deck ? hud.deckPage() : {};
    return { kind: ['attack', 'magic', 'skill', 'ult'].indexOf(ability.kind) + 1, deck: hud.deck, card: (list ?? []).findIndex((a) => a.id === wanted) + 1, last: at + 1 === pages };
  }, id);
  const press = (key, selector) => (touch ? page.tap(selector) : page.keyboard.press(key));
  let at = await way();
  await press(String(at.kind), `#actions button:nth-child(${at.kind})`);
  await still(page);
  at = await way();
  if (!at.deck) return;
  for (; !at.card; at = await way()) {
    assert.ok(!at.last, `${id} is in the hand`);
    await press('ArrowRight', '#actions .turn:last-child');
  }
  await press(String(at.card), `#actions button:nth-child(${at.card + 1})`);
}

// Plays one hero turn with the mouse and keyboard, or by touch only, following the AI's advice.
// Returns the walks and attacks that did not go through.
async function playTurn(page, touch) {
  const plan = await page.evaluate(() => {
    const plan = projectT.planTurn();
    // Clicks and taps come in whole pixels, and the AI likes the last centimetre of its range or of a gap: stand where a few centimetres do not matter, as a player would.
    const { battle } = projectT;
    const ability = battle.active.abilities.find((a) => a.id === plan.abilityId);
    const goal = ability && battle.candidates(battle.active, ability).find((u) => Math.hypot(u.x - plan.point.x, u.y - plan.point.y) <= u.r);
    plan.goal = goal?.id;
    // Already there, unless those last centimetres bring the target into range.
    if (plan.path?.length < 0.06 && (!goal || battle.aimPoint(battle.active, ability, goal))) plan.path = null;
    return plan;
  });
  const stuck = [];
  const miss = async (what) => stuck.push(await page.evaluate(([w, p]) => JSON.stringify({ what: w, plan: p, who: projectT.battle.active.key, hint: document.querySelector('#hint').textContent, at: projectT.battle.units.map((u) => [u.key, +u.x.toFixed(2), +u.y.toFixed(2), u.hp]) }), [what, plan]));
  const press = async (point, goal) => {
    await still(page);
    // On a unit, press where its figure shows and nobody stands in front of it, as a player would.
    const p = await page.evaluate(([w, id]) => {
      const { battle, view } = projectT;
      const unit = battle.units[id];
      if (unit) {
        const { x, y, r, h } = view.figureBox(unit);
        const others = battle.alive().filter((u) => u !== unit);
        if (view.units[id].hidden) return { x, y: y - 0.36 * h }; // almost covered: its head shows through and can be picked
        for (let i = 0; i < 189; i++) {
          const at = [Math.round(x + ((i % 9) / 4 - 1) * r), Math.round(y + (Math.floor(i / 9) / 10 - 1) * h)]; // a click reports whole pixels
          if (view.isDrawnAt(unit, ...at) && !others.some((u) => view.isDrawnAt(u, ...at)) && (view.peekAt(...at, unit.side) ?? id) === id) return { x: at[0], y: at[1] };
        }
      }
      return view.toClient(w);
    }, [point, goal]);
    if (!touch) {
      // With the mouse already resting on this very pixel, the first press would only switch the target. A hand always moves a little.
      await page.mouse.move(p.x + 3, p.y + 3);
      return page.mouse.click(p.x, p.y);
    }
    for (let i = 0; i < 2; i++) await page.touchscreen.tap(p.x, p.y);
  };
  const choose = (key, selector) => (touch ? page.tap(`#actions ${selector}`) : page.keyboard.press(key));
  if (plan.path) {
    await choose('m', '.move');
    await still(page);
    // Stand where a few centimetres do not matter and where no enemy's figure hides the floor.
    const spot = await page.evaluate((p) => {
      const { battle, view } = projectT;
      const unit = battle.active;
      const ability = unit.abilities.find((a) => a.id === p.abilityId);
      const goal = battle.units[p.goal];
      const reach = battle.reach();
      const end = p.path.points.at(-1);
      const works = ([dx, dy], at) => !goal || goal === unit || battle.aimPoint({ ...unit, x: at.x + dx, y: at.y + dy }, ability, goal);
      const open = (at) => {
        const { x, y } = view.toClient(at);
        return !battle.alive('enemy').some((u) => view.isDrawnAt(u, x, y) || view.distanceTo(u, x, y) <= 0.05) && view.peekAt(x, y) === undefined;
      };
      for (const step of [0, 0.1, 0.2, 0.3, 0.5, 0.8, 1.2]) {
        for (let k = 0; k < 12; k++) {
          const at = { x: end.x + step * Math.cos((k * Math.PI) / 6), y: end.y + step * Math.sin((k * Math.PI) / 6) };
          const last = reach.pathTo(at)?.points.at(-1);
          if (!last || Math.hypot(last.x - at.x, last.y - at.y) > 0.03 || Math.hypot(at.x - unit.x, at.y - unit.y) < 0.15 || !open(at)) continue; // shorter walks do not count
          if ([[0, 0], [0.04, 0.04], [-0.04, 0.04], [0.04, -0.04], [-0.04, -0.04]].every((d) => works(d, at))) return at;
        }
      }
      return null;
    }, plan);
    if (!spot) { // a player would pick something else here
      await page.click('#cancel');
      await still(page);
      await choose('5', '.wait');
      await ready(page);
      return [];
    }
    await press(spot);
    await ready(page);
    if (await page.evaluate(() => projectT.walking)) {
      await miss('walk');
      await page.click('#cancel');
      await ready(page);
    }
  }
  if (plan.abilityId) {
    await chooseAbility(page, plan.abilityId, touch);
    await still(page);
    // On a phone the aim starts on a target, so the Use button is enough.
    if (touch && (await page.isEnabled('#confirm'))) await page.tap('#confirm');
    else await press(plan.point, plan.goal);
    if ((await modeOf(page)) === 'aim') {
      await miss('attack');
      await page.keyboard.press('5');
    }
  } else await choose('5', '.wait');
  await ready(page);
  return stuck;
}

for (const gems of [false, true]) for (const touch of [false, true]) test(`a full run in the game ${gems ? 'with every ability' : 'without gems'}, with real ${touch ? 'taps on a phone' : 'clicks'}, reaches Victory or Defeat`, { timeout: 300_000 }, async (t) => {
  const { page, errors } = await openPage(gameUrl, touch ? { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true } : {});
  assert.equal(await visiblePanel(page), 'start');
  await page.evaluate(() => (projectT.view.speed = 20));
  await page.click('#start');
  if (gems) await page.click('#unlock');
  await fillGems(page, gems);
  await ready(page);
  let turns = 0;
  const stuck = [];
  let panel = null;
  while (turns < 400) {
    if ((await modeOf(page)) === 'panel') {
      panel = await visiblePanel(page);
      if (panel !== 'between') break;
      await page.click('#next');
      await fillGems(page, gems);
      await ready(page);
      continue;
    }
    stuck.push(...(await playTurn(page, touch)));
    turns++;
  }
  t.diagnostic(`${turns} hero turns, ended on: ${panel}, ${stuck.length} walks or attacks did not go through`);
  assert.deepEqual(stuck, []);
  assert.ok(['victory', 'defeat'].includes(panel), `ended on ${panel}`);
  assert.deepEqual(errors, []);
  await page.close();
});

test('a run with the keyboard alone, through a defeat and Retry', { timeout: 300_000 }, async (t) => {
  const { page, errors } = await openPage(gameUrl);
  await page.evaluate(() => (projectT.view.speed = 20));
  await enter(page, '#start');
  await ready(page);
  const seen = { attacks: 0, waits: 0, defeat: 0, between: 0, victory: 0 };
  for (let turns = 0; turns < 500 && !seen.victory; turns++) {
    if ((await modeOf(page)) === 'panel') {
      const panel = await visiblePanel(page);
      seen[panel]++;
      if (panel === 'victory') break;
      await page.focus(panel === 'between' ? '#next' : '#retry');
      await page.keyboard.press('Enter');
      await page.focus('#fight');
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => projectT.mode !== 'panel');
      await ready(page);
      // Walking needs a mouse or a finger. So after the first defeat, the enemies are weak and stand close.
      if (seen.defeat) await page.evaluate(() => projectT.battle.alive('enemy').forEach((u) => (u.hp = 40)));
      continue;
    }
    const { turn, cards } = await page.evaluate(() => ({ turn: projectT.battle.turns, cards: projectT.battle.active.abilities.map((a) => !projectT.battle.blockedReason(projectT.battle.active, a)) }));
    let used = false;
    for (const number of [4, 3, 1, 2]) {
      if (!cards[number - 1]) continue;
      await page.keyboard.press(String(number));
      await still(page);
      if (await page.isEnabled('#confirm')) {
        await page.keyboard.press('Enter');
        used = true;
        break;
      }
      await page.keyboard.press('Escape');
      await still(page);
    }
    if (!used) await page.keyboard.press('5');
    seen[used ? 'attacks' : 'waits']++;
    await page.waitForFunction((n) => projectT.battle.turns > n || projectT.mode === 'panel', turn);
    await ready(page);
  }
  t.diagnostic(JSON.stringify(seen));
  assert.ok(seen.attacks > 5 && seen.victory === 1, JSON.stringify(seen));
  assert.deepEqual(errors, []);
  await page.close();
});

test('AT2: Defeat shows, and Retry restarts the battle as it began', async () => {
  const { page, errors } = await openPage(gameUrl);
  await page.evaluate(() => (projectT.view.speed = 20));
  await enter(page, '#start');
  await ready(page);
  await page.evaluate(() => projectT.battle.units.filter((u) => u.side === 'hero').forEach((u) => (u.hp = 1)));
  for (let i = 0; i < 200 && (await modeOf(page)) !== 'panel'; i++) {
    await page.keyboard.press('5');
    await ready(page);
  }
  assert.equal(await visiblePanel(page), 'defeat');
  await enter(page, '#retry');
  await ready(page);
  assert.equal(await visiblePanel(page), null);
  assert.ok(await page.evaluate(() => projectT.battle.index === 0 && projectT.battle.units[0].hp > 100));
  assert.deepEqual(errors, []);
  await page.close();
});

test('AT4: no target in range, empty ground, no MP and no CP can all still end the turn', async () => {
  const { page, errors } = await openPage(gameUrl);
  await page.evaluate(() => (projectT.view.speed = 20));
  await enter(page, '#start');
  await ready(page);
  await page.evaluate(() => (projectT.battle.active.mp = 0));
  const turn = await page.evaluate(() => projectT.battle.turns);
  await page.keyboard.press('2');
  assert.equal(await modeOf(page), 'move', 'magic without MP does nothing');
  await page.keyboard.press('3');
  assert.equal(await modeOf(page), 'move', 'a skill without CP does nothing');
  await page.keyboard.press('1');
  assert.equal(await modeOf(page), 'aim');
  await clickAt(page, { x: 1, y: 1 });
  assert.equal(await modeOf(page), 'aim', 'nothing to hit, so the attack waits');
  await page.keyboard.press('Escape');
  assert.equal(await modeOf(page), 'move');
  await page.keyboard.press('5');
  await page.waitForFunction((n) => projectT.battle.turns > n, turn);
  assert.deepEqual(errors, []);
  await page.close();
});

test('fits a phone screen, and Move plus tapping twice moves a hero', async () => {
  const { page, errors } = await openPage(gameUrl, { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  await page.evaluate(() => (projectT.view.speed = 20));
  await enter(page, '#start');
  await ready(page);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.tap('#actions .move');
  await still(page);
  const spot = await page.evaluate(() => {
    const u = projectT.battle.active;
    return { ...projectT.view.toClient({ x: u.x + 1, y: u.y }), before: u.x };
  });
  await page.touchscreen.tap(spot.x, spot.y);
  assert.equal(await page.evaluate(() => projectT.battle.active.x), spot.before, 'the first tap only previews');
  await page.touchscreen.tap(spot.x, spot.y);
  await page.waitForFunction((x) => Math.abs(projectT.battle.active.x - x) > 0.3, spot.before);
  assert.deepEqual(errors, []);
  await page.close();
});

for (const key of ['h', 'Escape']) {
  test(`the result screen survives ${key} when Controls was open as the battle ended`, async () => {
    const { page, errors } = await openPage(gameUrl);
    await page.evaluate(() => (projectT.view.speed = 20));
    await enter(page, '#start');
    await ready(page);
    // One hero left at 1 HP, so the next enemy hits end the battle while Controls is open.
    await page.evaluate(() => projectT.battle.units.forEach((u) => {
      if (u.side === 'hero') u.hp = u === projectT.battle.active ? 1 : 0;
      else Object.assign(u, { x: projectT.battle.active.x + 1.2 + u.id, y: projectT.battle.active.y });
    }));
    await page.evaluate(() => (projectT.view.speed = 1));
    await page.keyboard.press('5');
    await page.keyboard.press('h');
    assert.equal(await visiblePanel(page), 'help');
    await page.evaluate(() => (projectT.view.speed = 20));
    await page.waitForFunction(() => projectT.mode === 'panel');
    assert.equal(await visiblePanel(page), 'defeat');
    await page.keyboard.press(key);
    assert.equal(await visiblePanel(page), 'defeat');
    await enter(page, '#retry');
    await ready(page);
    await page.keyboard.press('h');
    assert.equal(await visiblePanel(page), 'help', 'Controls still opens afterwards');
    await page.keyboard.press(key);
    assert.equal(await visiblePanel(page), null);
    assert.deepEqual(errors, []);
    await page.close();
  });
}

test('free aim: a single-target attack needs a click on the enemy, not on empty floor', async () => {
  const { page, errors } = await openPage(gameUrl);
  await page.evaluate(() => (projectT.view.speed = 20));
  await enter(page, '#start');
  await ready(page);
  const { foe, floor } = await page.evaluate(() => {
    const { battle, view } = projectT;
    const u = battle.active;
    const foe = battle.alive('enemy')[0];
    Object.assign(foe, { x: u.x + 2.5, y: u.y });
    Object.assign(view.units[foe.id], { x: foe.x, y: foe.y });
    return { foe: { x: foe.x, y: foe.y }, floor: { x: u.x + 1, y: u.y + 2 } };
  });
  await page.keyboard.press('1');
  await page.keyboard.press('q');
  await clickAt(page, floor);
  assert.equal(await modeOf(page), 'aim', 'empty floor does not use the turn');
  await clickAt(page, foe);
  assert.notEqual(await modeOf(page), 'aim', 'a click on the enemy does');
  assert.deepEqual(errors, []);
  await page.close();
});

const SIZES = [[1100, 580], [1000, 600], [901, 600], [1280, 620], [1280, 760], [1366, 700], [1501, 800], [1601, 900], [1920, 1080], [720, 800], [800, 600], [390, 780], [360, 640]];

test('while aiming or walking, no panel covers the arena, and the field never shifts', { timeout: 180_000 }, async () => {
  await Promise.all(SIZES.map(async ([width, height]) => {
    const { page, errors } = await openPage(gameUrl, { viewport: { width, height } });
    await page.evaluate(() => (projectT.view.speed = 20));
    await page.evaluate(() => document.fonts.ready);
    for (let index = 0; index < 3; index++) {
      await page.evaluate((i) => {
        const party = projectT.createParty();
        party.cp = 5;
        party.heroes.forEach((h) => (h.ult = 100));
        projectT.startBattle(i, party);
      }, index);
      await ready(page);
      let before = null;
      // With enemies far away, then with two in range: the longest hints of both kinds.
      for (const close of [false, true]) {
        if (close) await page.evaluate(() => {
          const { battle } = projectT;
          battle.alive('enemy').slice(0, 2).forEach((f, i) => Object.assign(f, { x: battle.active.x + 1.3, y: battle.active.y - 0.6 + i * 1.2 }));
        });
        for (const action of ['m', '6', '1', '2', '3', '4']) {
          await page.keyboard.press(action);
          await still(page);
          const { covered, shot } = await page.evaluate(() => {
            const { battle, view } = projectT;
            const spots = battle.world.polygon.map(([x, y]) => view.toClient({ x, y }));
            const covered = ['#bar', '#queue', '#cards', '#cp', '#top'].filter((id) => {
              const b = document.querySelector(id).getBoundingClientRect();
              return b.width && spots.some((p) => p.x > b.left && p.x < b.right && p.y > b.top && p.y < b.bottom);
            });
            const boxes = ['#bar', '#queue', '#cards', '#cp', '#top'].map((id) => [id, document.querySelector(id).getBoundingClientRect()]).filter(([, b]) => b.width);
            for (const [i, [a, p]] of boxes.entries()) {
              for (const [b, q] of boxes.slice(i + 1)) {
                if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1) covered.push(`${a} touches ${b}`);
              }
            }
            if (spots.some((p) => p.x < 0 || p.x > innerWidth)) covered.push('the edge of the screen');
            return { covered, shot: view.camera.shot };
          });
          assert.deepEqual(covered, [], `${width}x${height}, battle ${index + 1}, action ${action}`);
          before ??= shot;
          assert.deepEqual(shot, before, `${width}x${height}, battle ${index + 1}, action ${action}`);
          await page.keyboard.press('Escape');
          await still(page);
        }
      }
    }
    assert.deepEqual(errors, []);
    await page.close();
  }));
});

test('the cards stay on the screen, clear of the character and of every panel, wherever the character stands', { timeout: 180_000 }, async () => {
  await Promise.all(SIZES.map(async ([width, height]) => {
    const { page, errors } = await openPage(gameUrl, { viewport: { width, height } });
    await page.evaluate(() => (projectT.view.speed = 20));
    await page.evaluate(() => document.fonts.ready);
    await enter(page, '#start');
    await ready(page);
    for (const [fx, fy] of [[0.1, 0.1], [0.9, 0.1], [0.5, 0.5], [0.1, 0.9], [0.9, 0.9]]) {
      const wrong = await page.evaluate(async ([a, b]) => {
        const { battle, view } = projectT;
        const { bounds } = battle.world;
        const spot = { x: bounds.x + bounds.w * a, y: bounds.y + bounds.h * b };
        Object.assign(battle.active, spot);
        Object.assign(view.units[battle.activeId], spot);
        await new Promise((done) => setTimeout(done, 300));
        // The cards pass over each other while they are dealt.
        await Promise.all(document.querySelector('#actions').getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {})));
        const problems = [];
        const buttons = [...document.querySelectorAll('#actions button')];
        if (buttons.length < 6) problems.push(`${buttons.length} buttons`);
        const panels = ['#bar', '#queue', '#cards', '#cp', '#top'].map((id) => document.querySelector(id)).filter((e) => e.offsetWidth);
        const face = view.figureBox(battle.active);
        // The character stands in the middle of the screen: two cards on each side (or all below), and the three words below.
        const [one, two, three, four, ...words] = buttons.map((e) => e.getBoundingClientRect());
        const foot = view.toClient(battle.active);
        if (Math.abs(foot.x - innerWidth / 2) > 1) problems.push(`the character stands at ${foot.x}`);
        if (innerWidth >= 1000 && !(one.left < two.left && two.right < face.x - face.r && face.x + face.r < three.left && three.left < four.left)) problems.push('not two cards on each side');
        if (innerWidth < 700 && one.top < foot.y) problems.push('the cards are not below');
        if (words.some((r) => r.top < foot.y)) problems.push('Move, Wait and Whole field are not under the feet');
        for (const button of buttons) {
          const r = button.getBoundingClientRect();
          const name = button.innerText.replace(/\s+/g, ' ');
          if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) problems.push(`${name} leaves the screen`);
          const mid = [r.left + r.width / 2, r.top + r.height / 2];
          if (!button.contains(document.elementFromPoint(...mid))) problems.push(`${name} is covered`);
          for (const panel of panels) {
            const p = panel.getBoundingClientRect();
            if (Math.min(r.right, p.right) - Math.max(r.left, p.left) > 1 && Math.min(r.bottom, p.bottom) - Math.max(r.top, p.top) > 1) problems.push(`${name} touches #${panel.id}`);
          }
          if (face.x > r.left && face.x < r.right && face.y > r.top && face.y < r.bottom) problems.push(`${name} covers the character`);
        }
        return problems;
      }, [fx, fy]);
      assert.deepEqual(wrong, [], `${width}x${height}, character at ${fx}, ${fy}`);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }));
});

test('nobody walks until Move is chosen, and a walk leaves the turn open', async () => {
  const { page, errors } = await openPage(gameUrl);
  await page.evaluate(() => (projectT.view.speed = 20));
  await enter(page, '#start');
  await ready(page);
  const state = () => page.evaluate(() => ({ x: projectT.battle.active.x, id: projectT.battle.activeId, turns: projectT.battle.turns, reach: Boolean(projectT.view.reach) }));
  const start = await state();
  assert.equal(start.reach, false);
  const spot = { x: start.x + 1, y: await page.evaluate(() => projectT.battle.active.y) };
  await clickAt(page, spot);
  await wholeField(page);
  await clickAt(page, spot);
  assert.deepEqual(await state(), start, 'neither the close-up nor the whole field lets the ground be pressed');
  await page.keyboard.press('Escape');
  await ready(page);
  await page.click('#actions .move');
  await still(page);
  assert.equal((await state()).reach, true);
  await page.keyboard.press('Escape');
  await ready(page);
  assert.deepEqual(await state(), start, 'Back does not walk');
  await page.click('#actions .move');
  await clickAt(page, spot);
  await page.waitForFunction((x) => projectT.mode === 'move' && Math.abs(projectT.battle.active.x - x) > 0.5, start.x);
  const after = await state();
  assert.deepEqual([after.id, after.turns, after.reach], [start.id, start.turns, false], 'the same turn goes on, with the cards');
  await page.keyboard.press('1');
  assert.equal(await modeOf(page), 'aim', 'an action can follow');
  await page.keyboard.press('Escape');
  await page.evaluate(() => (projectT.battle.active.moveLeft = 0));
  await page.keyboard.press('m');
  assert.equal((await state()).reach, false);
  assert.match(await page.textContent('#hint'), /No walking left/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('the places Jerry approved: turn order left, party bottom right, Combat Points right above it, hint bottom left', async () => {
  const { page, errors } = await openPage(gameUrl);
  await enter(page, '#start');
  for (const [width, height] of [[1280, 760], [1100, 580], [390, 780]]) {
    await page.setViewportSize({ width, height });
    const gap = await page.evaluate(() => document.querySelector('#cards').getBoundingClientRect().top - document.querySelector('#cp').getBoundingClientRect().bottom);
    assert.ok(gap >= 0 && gap < 12, `${width}x${height}: ${gap}px`);
    if (width < 700) continue;
    const at = await page.evaluate(() => Object.fromEntries(['queue', 'cards', 'cp', 'bar', 'top'].map((id) => [id, document.getElementById(id).getBoundingClientRect().toJSON()])));
    assert.ok(at.queue.left < 20 && at.queue.top < 20 && at.queue.height > at.queue.width, 'the turn order is a column on the left');
    assert.ok(width - at.cards.right < 20 && height - at.cards.bottom < 20 && width - at.cp.right < 20, 'party and Combat Points at the bottom right');
    assert.ok(at.bar.left < 20 && at.top.left < 20 && at.bar.top > height / 2, 'hint, battle count and ? at the bottom left');
  }
  assert.deepEqual(errors, []);
  await page.close();
});

for (const [width, height, touch] of [[390, 780, true], [1280, 760, false]]) {
  test(`an enemy right behind the boss can be picked and hit, ${width}x${height}`, async () => {
    const { page, errors } = await openPage(gameUrl, { viewport: { width, height }, hasTouch: touch, isMobile: touch });
    await page.evaluate(() => (projectT.view.speed = 20));
    await enter(page, '#start');
    await ready(page);
    await page.evaluate(() => projectT.startBattle(2, projectT.createParty()));
    await ready(page);
    const small = await page.evaluate(() => {
      const { battle, view } = projectT;
      const boss = battle.units.find((u) => u.stats.icon === 'boss') ?? battle.units.filter((u) => u.side === 'enemy').sort((a, b) => b.r - a.r)[0];
      const other = battle.units.find((u) => u.side === 'enemy' && u !== boss);
      battle.world.boxes.length = battle.world.posts.length = 0;
      const { bounds } = battle.world;
      const middle = { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 };
      const gap = boss.r + other.r + 0.1;
      Object.assign(boss, middle);
      Object.assign(other, view.camera.turned ? { x: middle.x + gap, y: middle.y } : { x: middle.x, y: middle.y - gap });
      Object.assign(battle.active, view.camera.turned ? { x: other.x, y: other.y + 1.4 } : { x: other.x + 1.4, y: other.y });
      for (const u of battle.units) Object.assign(view.units[u.id], { x: u.x, y: u.y });
      return { id: other.id, name: other.name, hp: other.hp };
    });
    await page.keyboard.press('1');
    await still(page);
    await page.waitForTimeout(200);
    const spot = await page.evaluate((id) => {
      const { battle, view } = projectT;
      const { x, y, h } = view.figureBox(battle.units[id]);
      return { x, y: y - 0.36 * h, hidden: view.units[id].hidden };
    }, small.id);
    assert.equal(spot.hidden, true, 'the boss hides it');
    for (let i = 0; i < 3 && (await modeOf(page)) === 'aim'; i++) await (touch ? page.touchscreen.tap(spot.x, spot.y) : page.mouse.click(spot.x, spot.y));
    const hurt = await page.evaluate(() => projectT.battle.units.filter((u) => u.hp < u.stats.HP && u.side === 'enemy').map((u) => u.id));
    assert.deepEqual(hurt, [small.id]);
    assert.deepEqual(errors, []);
    await page.close();
  });
}

test('with the zoom off, the whole field stays in view and every action works from the round buttons', async () => {
  const { page, errors } = await openPage(gameUrl);
  await page.evaluate(() => (projectT.view.speed = 20));
  await enter(page, '#start');
  await ready(page);
  await page.keyboard.press('h');
  await page.click('#zoom');
  await page.keyboard.press('h');
  await ready(page);
  const shot = () => page.evaluate(() => projectT.view.focus);
  assert.equal(await shot(), null);
  assert.equal(await page.locator('#actions.dock button').count(), 6);
  await page.click('#actions .move');
  assert.equal(await page.evaluate(() => projectT.walking), true);
  await page.keyboard.press('Escape');
  const turn = await page.evaluate(() => projectT.battle.turns);
  await page.click('#actions .wait');
  await page.waitForFunction((n) => projectT.battle.turns > n && projectT.mode === 'move', turn);
  assert.equal(await shot(), null);
  assert.deepEqual(errors, []);
  await page.close();
});

test('an enemy behind an obstacle cannot be hit, and the turn can go on', async () => {
  const { page, errors } = await openPage(gameUrl);
  await page.evaluate(() => (projectT.view.speed = 20));
  await enter(page, '#start');
  await ready(page);
  await page.evaluate(() => {
    const { battle, view } = projectT;
    const put = (u, x, y) => {
      Object.assign(u, { x, y });
      Object.assign(view.units[u.id], { x, y });
    };
    put(battle.active, 7, 3);
    put(battle.alive('enemy')[0], 12, 3);
  });
  await page.keyboard.press('1');
  assert.match(await page.textContent('#hint'), /behind cover/);
  await clickAt(page, { x: 12, y: 3 });
  assert.equal(await modeOf(page), 'aim', 'the attack is not used');
  await page.keyboard.press('Escape');
  assert.equal(await modeOf(page), 'move');
  assert.deepEqual(errors, []);
  await page.close();
});

test('hero stats: hover peeks, a click keeps them open, Escape closes them before it cancels an action', async () => {
  const { page, errors } = await openPage(gameUrl);
  await page.evaluate(() => (projectT.view.speed = 20));
  await enter(page, '#start');
  await ready(page);
  const card = page.locator('#cards .hero').nth(1);
  const shown = () => page.evaluate(() => (document.querySelector('#statpop').hidden ? null : document.querySelector('#statpop h2').textContent));
  await card.hover();
  assert.equal(await shown(), 'Kotori');
  await page.mouse.move(500, 300);
  assert.equal(await shown(), null);
  await card.click();
  await page.mouse.move(500, 300);
  assert.equal(await shown(), 'Kotori', 'a click keeps it open');
  await page.keyboard.press('1');
  await page.keyboard.press('Escape');
  assert.equal(await shown(), null);
  assert.equal(await modeOf(page), 'aim');
  await page.keyboard.press('Escape');
  assert.equal(await modeOf(page), 'move');
  assert.deepEqual(errors, []);
  await page.close();
});

test('hero cards show no name, but screen readers and the stats popup still have it, and nothing overflows', async () => {
  const { page, errors } = await openPage(gameUrl);
  await page.evaluate(() => (projectT.view.speed = 20));
  await enter(page, '#start');
  await ready(page);
  for (const [width, height] of [[1280, 760], [1100, 580], [720, 800], [390, 780], [360, 640]]) {
    await page.setViewportSize({ width, height });
    const cards = await page.evaluate(() => [...document.querySelectorAll('#cards .hero')].map((card) => {
      const { name } = projectT.battle.units[card.dataset.id];
      const parts = [card, ...card.querySelectorAll('.num')];
      return {
        visible: card.innerText.includes(name),
        label: card.getAttribute('aria-label').startsWith(`${name}: `),
        fits: parts.every((e) => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight + 1),
      };
    }));
    assert.equal(cards.length, 4);
    for (const card of cards) assert.deepEqual(card, { visible: false, label: true, fits: true }, `${width}x${height}`);
  }
  assert.deepEqual(errors, []);
  await page.close();
});

test('a damage boost glows in the arena and shows its icon on the card and in the stats, until it runs out', async () => {
  const { page, errors } = await openPage(gameUrl);
  await page.evaluate(() => (projectT.view.speed = 20));
  await enter(page, '#start');
  await ready(page);
  const { id, spot } = await page.evaluate(() => {
    const { battle, view } = projectT;
    battle.units.forEach((u) => u.side === 'hero' && (u.hp = u.stats.HP = 1e6)); // nobody falls during the test
    const u = battle.active;
    const bubble = { id: 900, kind: 'buff', x: u.x + 1, y: u.y, until: 1e9 };
    battle.bubbles.push(bubble);
    view.bubbles.push({ ...bubble, grow: 1 });
    return { id: u.id, spot: { x: u.x + 1.2, y: u.y } };
  });
  const shown = () => page.evaluate((n) => ({
    left: projectT.battle.units[n].buff,
    arena: projectT.view.units[n].buff,
    card: Number(document.querySelector(`#cards [data-id="${n}"] .pins`).textContent),
  }), id);
  await startWalk(page);
  await clickAt(page, spot);
  await ready(page);
  await page.waitForFunction((n) => projectT.battle.units[n].buff === 2, id);
  assert.deepEqual(await shown(), { left: 2, arena: 2, card: 2 });
  await page.locator(`#cards .hero[data-id="${id}"]`).hover();
  assert.match(await page.textContent('#statpop .all'), /Damage boost2\+20% ATK and MAG/);
  for (let i = 0; i < 40 && (await shown()).left > 0; i++) {
    await page.keyboard.press('5');
    await ready(page);
    const now = await shown();
    assert.deepEqual(now, { left: now.left, arena: now.left, card: now.left });
  }
  assert.equal((await shown()).left, 0);
  assert.deepEqual(errors, []);
  await page.close();
});

for (const press of ['click', 'tap']) {
  test(`a ${press} on the open stats popup never reaches the arena behind it`, async () => {
    const { page, errors } = await openPage(gameUrl, { hasTouch: press === 'tap' });
    await page.evaluate(() => (projectT.view.speed = 20));
    await enter(page, '#start');
    await ready(page);
    await startWalk(page);
    await page.locator('#cards .hero').nth(1)[press]();
    const box = await page.locator('#statpop').boundingBox();
    const spot = { x: box.x + 100, y: box.y + 20 };
    // The active hero stands behind the popup, next to an enemy, so any click there would move or attack.
    await page.evaluate((s) => {
      const { battle, view } = projectT;
      const at = view.toWorld(s.x + 60, s.y);
      Object.assign(battle.active, at);
      Object.assign(battle.units.find((u) => u.side === 'enemy'), { x: at.x, y: at.y + 1.3 });
    }, spot);
    await page.keyboard.press('1');
    await page.keyboard.press('q');
    await page.keyboard.press('q');
    const state = () => page.evaluate(() => {
      const { battle, mode } = projectT;
      return JSON.stringify([mode, battle.activeId, battle.units.map((u) => [u.x, u.y, u.hp])]);
    });
    const press2 = async () => {
      if (press === 'tap') for (let i = 0; i < 2; i++) await page.touchscreen.tap(spot.x, spot.y);
      else await page.mouse.click(spot.x, spot.y);
      await page.waitForTimeout(100);
    };
    await still(page);
    const aiming = await state();
    assert.match(aiming, /^\["aim"/);
    await press2();
    assert.equal(await state(), aiming, 'no attack');
    assert.equal(await page.locator('#statpop').isVisible(), true, 'it stays open');
    await page.click('#cancel');
    await startWalk(page);
    await page.locator('#cards .hero').nth(1)[press]();
    const moving = await state();
    await press2();
    assert.equal(await state(), moving, 'no move');
    assert.deepEqual(errors, []);
    await page.close();
  });
}

test('Enter uses the chosen action even when a hero card has the keyboard focus', async () => {
  const { page, errors } = await openPage(gameUrl);
  await page.evaluate(() => (projectT.view.speed = 20));
  await enter(page, '#start');
  await ready(page);
  await page.evaluate(() => {
    const u = projectT.battle.active;
    Object.assign(projectT.battle.units.find((v) => v.side === 'enemy'), { x: u.x + 1.3, y: u.y });
  });
  await page.locator('#cards .hero').first().focus();
  await page.keyboard.press('1');
  assert.equal(await modeOf(page), 'aim');
  await page.keyboard.press('Enter');
  assert.notEqual(await modeOf(page), 'aim');
  await ready(page);
  await page.locator('#cards .hero').first().focus();
  await page.keyboard.press('Enter');
  await page.locator('#cards .hero').first().evaluate((card) => card.blur());
  assert.equal(await page.locator('#statpop').isVisible(), true, 'without an action, Enter keeps the stats open');
  assert.deepEqual(errors, []);
  await page.close();
});

test('the "Battle won" text says that the Ultimate gauge carries over', async () => {
  const { page, errors } = await openPage(gameUrl);
  await page.evaluate(() => (projectT.view.speed = 20));
  await enter(page, '#start');
  await ready(page);
  await page.evaluate(() => {
    const { battle } = projectT;
    const foes = battle.units.filter((u) => u.side === 'enemy');
    foes.forEach((u, i) => (u.hp = i ? 0 : 1));
    Object.assign(foes[0], { x: battle.active.x + 1.3, y: battle.active.y });
  });
  await page.keyboard.press('1');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => projectT.mode === 'panel');
  assert.equal(await visiblePanel(page), 'between');
  assert.match(await page.locator('[data-panel="between"] .details').textContent(), /MP, CP and the Ultimate gauge carry over/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('the next-turn pointer matches the real wait for every action, with and without a move', { timeout: 120_000 }, async () => {
  const { page, errors } = await openPage(gameUrl);
  await page.evaluate(() => (projectT.view.speed = 40));
  await enter(page, '#start');
  await ready(page);
  await page.evaluate(() => projectT.battle.units.forEach((u) => (u.hp = u.stats.HP = 1e7))); // nobody falls
  const todo = {};
  const promised = {};
  let checked = 0;
  while (checked < 40) {
    const { id, time } = await page.evaluate(() => {
      const { battle } = projectT;
      const u = battle.active;
      battle.cp = 5;
      Object.assign(u, { x: 10, y: 6.2, mp: u.stats.MP, ult: 100 });
      battle.units.filter((v) => v !== u).forEach((v, i) => Object.assign(v, { x: v.side === 'enemy' && i % 2 ? 11.4 : 1 + i, y: v.side === 'enemy' && i % 2 ? 6.2 : 1 }));
      return { id: u.id, time: battle.time };
    });
    if (promised[id]) {
      assert.ok(Math.abs(time - promised[id].at - promised[id].shown) <= 0.5 + 1e-6, `hero ${id}, ${promised[id].what}: shown ${promised[id].shown}, real ${time - promised[id].at}`);
      checked++;
    }
    todo[id] ??= [1, 2, 3, 4, 5].flatMap((key) => [{ key, move: false }, { key, move: true }]);
    const { key, move } = todo[id].shift() ?? { key: 5, move: false };
    // Choosing and cancelling refreshes the walking range after the teleport above.
    await page.keyboard.press('1');
    await page.keyboard.press('Escape');
    if (move) {
      await startWalk(page);
      await clickAt(page, { x: 10, y: 7 });
      await page.waitForFunction(() => projectT.mode === 'move' && projectT.battle.active.moved);
    }
    const pointer = () => page.evaluate(() => Number(document.querySelector('#queue .mine span').textContent));
    await ready(page);
    assert.equal(await page.locator('#queue .mine').count(), 0, 'nothing is shown before an action is chosen');
    let shown;
    if (key === 5) {
      await page.mouse.move(2, 400);
      await page.hover('#actions .wait'); // Wait ends the turn at once, so pointing at it shows where that lands
      shown = await pointer();
    } else {
      await page.keyboard.press(String(key));
      assert.equal(await modeOf(page), 'aim', `hero ${id}, action ${key}`);
      shown = await pointer();
    }
    promised[id] = { shown, at: time, what: `action ${key}, ${move ? 'moved' : 'not moved'}` };
    await page.keyboard.press(key < 5 ? 'Enter' : '5');
    await ready(page);
  }
  assert.deepEqual(errors, []);
  await page.close();
});

test('an enemy behind cover gets the grey marker, and clicking it never hits someone else', async () => {
  const { page, errors } = await openPage(gameUrl);
  await page.evaluate(() => (projectT.view.speed = 20));
  await enter(page, '#start');
  await ready(page);
  const hidden = await page.evaluate(() => {
    const { battle } = projectT;
    const u = battle.active;
    const [post] = battle.world.posts;
    const foes = battle.units.filter((v) => v.side === 'enemy');
    battle.units.forEach((v, i) => Object.assign(v, { x: 1 + i, y: 1 }));
    Object.assign(u, { x: post.x - post.r - 1, y: post.y });
    Object.assign(foes[0], { x: post.x + post.r + 1, y: post.y });
    Object.assign(foes[1], { x: u.x, y: u.y - 1.5 });
    return { id: foes[0].id, x: foes[0].x, y: foes[0].y };
  });
  await page.keyboard.press('1');
  const aim = () => page.evaluate(() => ({ blocked: projectT.view.aim?.blocked.map((u) => u.id), hits: projectT.view.aim?.targets.length }));
  const { blocked, hits } = await aim();
  assert.ok(blocked.includes(hidden.id));
  assert.equal(hits, 1);
  await clickAt(page, hidden);
  assert.equal(await modeOf(page), 'aim', 'the turn is not used');
  assert.match(await page.locator('#hint').textContent(), /Blocked/);
  await page.keyboard.press('Enter');
  assert.notEqual(await modeOf(page), 'aim');
  assert.deepEqual(errors, []);
  await page.close();
});

test('the pointer shows the action chosen by key, even with the mouse resting on another button', async () => {
  const { page, errors } = await openPage(gameUrl);
  await page.evaluate(() => (projectT.view.speed = 20));
  await enter(page, '#start');
  await page.evaluate(() => {
    const party = projectT.createParty();
    party.cp = 5;
    party.heroes.forEach((h) => (h.ult = 100));
    projectT.startBattle(0, party);
  });
  await ready(page);
  const pointer = async () => {
    await page.waitForTimeout(150); // the browser reports a new button under a still mouse a moment later
    return page.evaluate(() => Number(document.querySelector('#queue .mine span')?.textContent ?? NaN));
  };
  const ticks = (key) => page.evaluate((k) => {
    const { battle } = projectT;
    return Math.round(battle.delayFor(battle.active, k === 'wait' ? battle.waitPercent() : battle.active.abilities[k - 1].delay));
  }, key);
  for (const rest of ['.wait', '.move', '.attack', '.ult']) {
    await page.mouse.move(640, 740);
    await page.hover(`#actions ${rest}`);
    if (rest === '.wait') assert.equal(await pointer(), await ticks('wait'));
    for (const key of [1, 2, 3, 4]) {
      await page.keyboard.press(String(key));
      assert.equal(await modeOf(page), 'aim');
      assert.equal(await pointer(), await ticks(key), `mouse on ${rest}, chose ${key}`);
      await page.keyboard.press('Escape');
      await ready(page);
      const after = await pointer();
      assert.ok(Number.isNaN(after) || (rest === '.wait' && after === (await ticks('wait'))), `mouse on ${rest}, cancelled ${key}: ${after}`);
    }
  }
  assert.deepEqual(errors, []);
  await page.close();
});

test('a phone held sideways asks to be turned, and the run goes on when it is upright again', async () => {
  const { page, errors } = await openPage(gameUrl, { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  await page.evaluate(() => (projectT.view.speed = 20));
  await enter(page, '#start');
  await ready(page);
  const message = page.locator('#upright');
  const state = () => page.evaluate(() => {
    const { battle, mode, view } = projectT;
    return JSON.stringify([mode, battle.index, battle.turns, battle.activeId, battle.units.map((u) => [u.x, u.y, u.hp, u.mp]), Math.round(view.scale * 1e6)]);
  });
  const before = await state();
  assert.equal(await message.isVisible(), false);
  for (const [width, height] of [[667, 375], [844, 390], [932, 430]]) {
    await page.setViewportSize({ width, height });
    assert.equal(await message.isVisible(), true, `${width} x ${height}`);
    await page.touchscreen.tap(width / 2, height / 2);
    await page.touchscreen.tap(width / 2, height / 2);
    await page.setViewportSize({ width: 390, height: 780 });
    assert.equal(await message.isVisible(), false);
    await page.waitForTimeout(100);
    assert.equal(await state(), before, 'nothing changed');
  }
  await page.tap('#actions .wait');
  await page.waitForFunction((t) => projectT.battle.turns > t, JSON.parse(before)[2]);
  await page.setViewportSize({ width: 1024, height: 768 });
  assert.equal(await message.isVisible(), false, 'a tablet held sideways has room');
  assert.deepEqual(errors, []);
  await page.close();

  const desktop = await openPage(gameUrl, { viewport: { width: 844, height: 390 } });
  assert.equal(await desktop.page.locator('#upright').isVisible(), false, 'a small desktop window is not a phone');
  await desktop.page.close();
});

for (const touch of [false, true]) {
  test(`enemy details: ${touch ? 'a tap' : 'hovering'} shows the name, HP and stats, and never uses the attack`, async () => {
    const { page, errors } = await openPage(gameUrl, touch ? { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true } : {});
    await page.evaluate(() => (projectT.view.speed = 20));
    await enter(page, '#start');
    await ready(page);
    await startWalk(page);
    const foe = await page.evaluate(() => {
      const { battle, view } = projectT;
      const hero = battle.active;
      const [a, ...others] = battle.units.filter((u) => u.side === 'enemy');
      battle.world.boxes.length = battle.world.posts.length = 0;
      for (const [i, u] of [a, ...others].entries()) Object.assign(u, { x: hero.x + (i ? 9 + i : 1.8), y: hero.y - (i ? i * 2 : 0) });
      for (const u of battle.units) Object.assign(view.units[u.id], { x: u.x, y: u.y });
      a.hp = 123;
      return { id: a.id, name: a.name, ...view.toClient(a) };
    });
    const panel = () => page.evaluate(() => {
      const pop = document.querySelector('#foepop');
      const box = pop.getBoundingClientRect();
      return pop.hidden ? null : { text: pop.innerText, stats: pop.querySelectorAll('li').length, left: box.left, right: box.right, top: box.top, bottom: box.bottom };
    });
    const point = async () => (await still(page), touch ? page.touchscreen.tap(foe.x, foe.y) : page.mouse.move(foe.x, foe.y));
    assert.equal(await panel(), null, 'nothing shows before the player asks');
    await point();
    const shown = await panel();
    assert.ok(shown.text.includes(foe.name) && shown.text.includes('123/'), shown.text);
    assert.equal(shown.stats, 6);
    assert.ok(shown.left > foe.x || shown.right < foe.x || shown.top > foe.y || shown.bottom < foe.y, 'it does not cover the enemy');
    if (touch) {
      const move = () => page.evaluate(() => {
        const { battle, view, mode } = projectT;
        return { mode, x: battle.active.x, y: battle.active.y, left: battle.active.moveLeft, path: Boolean(view.path) };
      });
      const still = await move();
      assert.equal(still.path, false, 'no walking path to an enemy');
      await point();
      assert.deepEqual(await move(), still, 'a second tap does not move the hero');
      // Open ground above the hero, away from the enemy.
      const ground = await page.evaluate(() => projectT.view.toClient({ x: projectT.battle.active.x, y: projectT.battle.active.y - 1.2 }));
      await page.touchscreen.tap(ground.x, ground.y);
      assert.deepEqual(await move(), { ...still, path: true }, 'the first tap on the ground only previews');
      assert.match(await page.textContent('#hint'), /Tap the spot again/);
      await point();
      assert.deepEqual(await move(), still, 'tapping the enemy clears the path');
      assert.doesNotMatch(await page.textContent('#hint'), /Tap the spot again/);
      assert.ok((await panel()).text.includes(foe.name));
    }
    await page.keyboard.press('1');
    await point();
    assert.equal(await modeOf(page), 'aim', 'looking does not attack');
    // On a phone the bar at the bottom says who the target is, so nothing lies over the arena.
    if (touch) assert.match(await page.textContent('#hint'), new RegExp(`${foe.name}123/`));
    else assert.ok((await panel()).text.includes(foe.name));
    // A click on the panel goes to the arena behind it.
    if (!touch) assert.equal(await page.evaluate(() => {
      const box = document.querySelector('#foepop').getBoundingClientRect();
      return document.elementFromPoint(box.left + 9, box.top + 9).id;
    }), 'field');
    await page.keyboard.press('Enter');
    assert.equal(await panel(), null, 'it closes when the attack starts');
    assert.deepEqual(errors, []);
    await page.close();
  });
}

test('the joined bar shows low HP and MP at their true length', async () => {
  const { page, errors } = await openPage(gameUrl);
  await page.evaluate(() => (projectT.view.speed = 20));
  await enter(page, '#start');
  await ready(page);
  for (const percent of [0.2, 3, 10, 50, 90]) {
    await page.evaluate((p) => {
      const party = projectT.createParty();
      for (const h of party.heroes) {
        h.hp *= p / 100;
        h.mp *= p / 100;
      }
      projectT.startBattle(0, party);
    }, percent);
    await page.waitForTimeout(400); // the bars slide to their new length
    const bars = await page.evaluate(() => {
      // Shouta: does not act first, so its MP has not grown yet.
      const track = document.querySelectorAll('#cards .hero')[2].querySelector('.track');
      const outer = track.getBoundingClientRect();
      const edge = track.clientLeft;
      const box = { left: outer.left + edge, top: outer.top + edge, bottom: outer.bottom - edge, width: track.clientWidth };
      // Counts the pixels that can really be seen, along the outer edge of each half.
      const seen = (key, y) => Array.from({ length: Math.floor(box.width) }, (_, x) => document.elementFromPoint(box.left + x + 0.5, y)).filter((e) => e?.className === key).length;
      return { width: box.width, hp: seen('hp', box.top + 1.5), mp: seen('mp', box.bottom - 1.5) };
    });
    const expected = Math.max(2, (bars.width * percent) / 100);
    // The pointed right end may hide a little of a nearly full bar.
    const slack = percent > 80 ? 9 : 1;
    for (const key of ['hp', 'mp']) assert.ok(Math.abs(bars[key] - expected) <= slack, `${key} at ${percent}%: ${bars[key]} px, expected ${expected}`);
  }
  assert.deepEqual(errors, []);
  await page.close();
});

// One hero with an attack of each shape; two enemies 1.1 m apart in range (near, next), and one far out of range.
const SHAPES = { single: 'nana_attack', circle: 'nana_magic', line: 'melee_magic', fan: 'nana_skill' };
async function targetPractice(page, shape) {
  await ready(page); // the turn before must be over
  await page.evaluate(() => {
    const party = projectT.createParty();
    party.cp = 5;
    projectT.startBattle(0, party);
  });
  await ready(page);
  await wholeField(page);
  return page.evaluate((id) => {
    const { battle, view } = projectT;
    const hero = battle.active;
    const { w, h } = battle.world.bounds;
    battle.world.boxes.length = battle.world.posts.length = 0;
    hero.abilities = [{ ...battle.units.flatMap((u) => u.abilities).find((a) => a.id === id), kind: 'attack' }]; // so key 1 picks it
    hero.mp = 30;
    const [near, next, ...far] = battle.units.filter((u) => u.side === 'enemy');
    battle.units.filter((u) => u.side === 'hero' && u !== hero).forEach((u, i) => Object.assign(u, { x: 1 + i, y: h - 0.6 }));
    Object.assign(hero, { x: 1.5, y: h / 2 });
    Object.assign(near, { x: hero.x + 2.4, y: h / 2 - 0.5 });
    Object.assign(next, { x: hero.x + 2.6, y: h / 2 + 0.6 });
    far.forEach((u, i) => Object.assign(u, { x: w - 0.6, y: h / 2 - i * 1.2 }));
    for (const u of battle.units) Object.assign(view.units[u.id], { x: u.x, y: u.y });
    // The head, because the enemy in front hides the feet of the one behind.
    const headOf = (u) => {
      const { x, y, h: half } = view.figureBox(u);
      return { x, y: y - half * 0.6 };
    };
    const spot = (u) => ({ id: u.id, name: u.name, x: u.x, y: u.y, at: headOf(u) });
    return { near: spot(near), next: spot(next), far: spot(far[0]) };
  }, SHAPES[shape]);
}
const aimState = (page) => page.evaluate(() => {
  const { battle, mode, view } = projectT;
  const pop = document.querySelector('#foepop');
  return {
    mode, targets: view.aim?.targets.map((u) => u.id) ?? [],
    hurt: battle.units.filter((u) => u.hp < u.stats.HP).map((u) => u.id),
    panel: pop.hidden ? document.querySelector('#hint b')?.textContent ?? null : pop.querySelector('h2').textContent,
    hint: document.querySelector('#hint').textContent,
  };
});

for (const input of ['mouse', 'touch', 'keyboard']) {
  test(`pressing an enemy never attacks a different one: ${input}, all four shapes`, async () => {
    const { page, errors } = await openPage(gameUrl, input === 'touch' ? { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true } : {});
    await page.evaluate(() => (projectT.view.speed = 20));
    await enter(page, '#start');
    for (const shape of Object.keys(SHAPES)) {
      const { near, next, far } = await targetPractice(page, shape);
      // A press with no pointer move before it, as when the mouse rests while the target changes.
      const press = (u) => (input === 'touch' ? page.touchscreen.tap(u.at.x, u.at.y) : page.mouse.click(u.at.x, u.at.y));
      const waits = async (u, why) => {
        const s = await aimState(page);
        assert.equal(s.mode, 'aim', `${shape}: ${why}`);
        assert.deepEqual(s.hurt, [], `${shape}: ${why}`);
        if (u) assert.equal(s.panel, u.name, `${shape}: ${why}`);
        return s;
      };
      if (input === 'mouse') await page.mouse.move(near.at.x, near.at.y);
      await page.keyboard.press('1');
      const first = await waits(near, 'the nearest enemy is the target');
      assert.ok(first.targets.includes(near.id));
      if (input === 'keyboard') {
        await page.keyboard.press('Tab');
        await waits(next, 'Tab only switches');
      } else {
        for (let i = 0; i < 2; i++) {
          await press(far);
          assert.match((await waits(far, 'out of range')).hint, /Out of range/);
        }
        if (input === 'touch') await press(near);
        else {
          await page.mouse.move(near.at.x, near.at.y);
          await page.keyboard.press('Tab');
          await waits(next, 'the panel follows Tab, not the resting mouse');
          await page.mouse.down();
          await page.mouse.up();
        }
        await waits(near, 'the first press switches back');
        await (input === 'touch' ? press(next) : page.mouse.move(next.at.x, next.at.y));
        await waits(next, 'the enemy beside it becomes the target');
      }
      assert.ok((await aimState(page)).targets.includes(next.id));
      await (input === 'keyboard' ? page.keyboard.press('Enter') : press(next));
      const done = await aimState(page);
      assert.notEqual(done.mode, 'aim', `${shape}: pressing the target attacks`);
      assert.ok(done.hurt.includes(next.id), `${shape}: it hits the pressed enemy`);
      assert.ok(!done.hurt.includes(far.id));
      if (shape === 'single') assert.deepEqual(done.hurt, [next.id]);

      // Free aim: an enemy out of reach is refused, one in reach is hit.
      if (input === 'keyboard') continue;
      const again = await targetPractice(page, shape);
      await page.keyboard.press('1');
      await page.keyboard.press('q');
      if (input === 'mouse') await page.mouse.move(again.far.at.x, again.far.at.y);
      await press(again.far);
      await press(again.far);
      await waits(again.far, 'free aim, out of range');
      if (input === 'mouse') await page.mouse.move(again.near.at.x, again.near.at.y);
      await press(again.near);
      if (input === 'touch') {
        await waits(again.near, 'free aim, first tap');
        await press(again.near);
      }
      assert.ok((await aimState(page)).hurt.includes(again.near.id), `${shape}: free aim hits the pressed enemy`);
    }
    assert.deepEqual(errors, []);
    await page.close();
  });
}

test('on a phone, the enemy panel does not cover the acting hero', async () => {
  const { page, errors } = await openPage(gameUrl, { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  await page.evaluate(() => (projectT.view.speed = 20));
  await enter(page, '#start');
  await targetPractice(page, 'single');
  for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2], [1.5, 1.5], [-1.5, -1.5]]) {
    for (const at of [0.2, 0.5, 0.8]) {
      const spot = await page.evaluate(([x, y, k]) => {
        const { battle, view } = projectT;
        const foe = battle.units.find((u) => u.side === 'enemy');
        Object.assign(battle.active, { x: battle.world.bounds.w * k, y: battle.world.bounds.h / 2 });
        Object.assign(foe, { x: battle.active.x + x, y: battle.active.y + y });
        return view.toClient(foe);
      }, [dx, dy, at]);
      await page.touchscreen.tap(spot.x, spot.y);
      const covered = await page.evaluate(() => {
        const { battle, view } = projectT;
        const p = document.querySelector('#foepop').getBoundingClientRect();
        const c = view.toClient(battle.active);
        return p.width > 0 && c.x > p.left && c.x < p.right && c.y > p.top && c.y < p.bottom;
      });
      assert.equal(covered, false, `enemy at ${dx}, ${dy} from a hero at ${at}`);
    }
  }
  assert.deepEqual(errors, []);
  await page.close();
});

test('a line attack locks on to and hits an enemy partly behind a round obstacle', async () => {
  const { page, errors } = await openPage(gameUrl);
  await page.evaluate(() => (projectT.view.speed = 20));
  await enter(page, '#start');
  await targetPractice(page, 'line');
  const foe = await page.evaluate(() => {
    const { battle, view } = projectT;
    const hero = battle.active;
    battle.world.posts.push({ x: hero.x + 1.8, y: hero.y, r: 0.8 });
    const [a, ...others] = battle.units.filter((u) => u.side === 'enemy');
    const angle = Math.asin(0.8 / 1.8) - 0.03; // its middle is just hidden
    Object.assign(a, { x: hero.x + Math.cos(angle) * 4, y: hero.y + Math.sin(angle) * 4 });
    others.forEach((u, i) => Object.assign(u, { x: 19, y: 1 + i }));
    for (const u of battle.units) Object.assign(view.units[u.id], { x: u.x, y: u.y });
    return a.id;
  });
  await page.keyboard.press('1');
  const picture = await page.evaluate(() => ({ targets: projectT.view.aim.targets.map((u) => u.id), blocked: projectT.view.aim.blocked.map((u) => u.id) }));
  assert.deepEqual(picture, { targets: [foe], blocked: [] });
  await page.screenshot({ path: process.env.SHOT || undefined });
  await page.keyboard.press('Enter');
  assert.ok((await aimState(page)).hurt.includes(foe));
  assert.deepEqual(errors, []);
  await page.close();
});

// ---- The tilted field ----

const onEveryArena = async (page, check) => {
  for (let index = 0; index < 3; index++) {
    await page.evaluate((i) => projectT.startBattle(i, projectT.createParty()), index);
    await ready(page);
    await startWalk(page);
    await check(index);
  }
};

for (const [name, options] of [['mouse', {}], ['touch', { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true }]]) {
  test(`2.5D, ${name}: pointing at any part of a figure picks that enemy, and at the floor picks that spot`, { timeout: 120_000 }, async () => {
    const { page, errors } = await openPage(gameUrl, options);
    await page.evaluate(() => (projectT.view.speed = 20));
    await enter(page, '#start');
    await ready(page);
    const point = (p) => (name === 'touch' ? page.touchscreen.tap(p.x, p.y) : page.mouse.move(p.x, p.y));
    const shown = () => page.evaluate(() => (document.querySelector('#foepop').hidden ? null : document.querySelector('#foepop h2').textContent));
    await onEveryArena(page, async (index) => {
      const foes = await page.evaluate(() => {
        const { battle, view } = projectT;
        const enemies = battle.alive('enemy');
        return enemies.map((u) => {
          const { x, y, r, h } = view.figureBox(u);
          const spots = [[0, -0.8], [0, 0], [0, 0.9], [-0.6, 0.3], [0.6, 0.3]].map(([a, b]) => ({ x: Math.round(x + a * r), y: Math.round(y + b * h) })); // taps come in whole pixels
          // Not where a nearer enemy is drawn over this one.
          return { name: u.name, spots: spots.filter((p) => !enemies.some((v) => view.camera.depth(v.x, v.y) > view.camera.depth(u.x, u.y) && view.isDrawnAt(v, p.x, p.y))) };
        });
      });
      for (const foe of foes) {
        assert.ok(foe.spots.length > 1);
        for (const [i, spot] of foe.spots.entries()) {
          await point(spot);
          assert.equal(await shown(), foe.name, `battle ${index + 1}, ${foe.name}, spot ${i}`);
        }
      }
      // Open floor in reach: the planned path ends exactly there.
      const floor = await page.evaluate(() => {
        const { battle, view } = projectT;
        const reach = battle.reach();
        const clear = reach.cells.filter((c) => {
          const p = view.toClient(c);
          return battle.alive('enemy').every((u) => view.distanceTo(u, p.x, p.y) > 0.5);
        });
        return clear.filter((c, i) => i % Math.ceil(clear.length / 12) === 0).map((c) => ({ x: c.x, y: c.y, at: view.toClient(c) }));
      });
      assert.ok(floor.length > 5);
      for (const cell of floor) {
        if (name === 'touch') await page.evaluate(() => projectT.view.path = null);
        await point(cell.at);
        const state = await page.evaluate(() => ({ mode: projectT.mode, end: projectT.view.path?.points.at(-1) }));
        if (name === 'touch' && state.mode !== 'move') break; // two taps close together walk there
        if (!state.end) continue; // the hero's own spot
        assert.ok(Math.hypot(state.end.x - cell.x, state.end.y - cell.y) < 0.15, JSON.stringify({ index, cell, state }));
      }
    });
    assert.deepEqual(errors, []);
    await page.close();
  });
}

test('2.5D: of two overlapping enemies the front one is picked, and the head of the other still picks the other', async () => {
  const { page, errors } = await openPage(gameUrl);
  await page.evaluate(() => (projectT.view.speed = 20));
  await enter(page, '#start');
  const { near: back, next: front } = await targetPractice(page, 'single');
  const feet = await page.evaluate((p) => projectT.view.toClient(p), back);
  const name = () => page.textContent('#foepop h2');
  await page.mouse.move(feet.x, feet.y);
  assert.equal(await name(), front.name);
  await page.mouse.move(back.at.x, back.at.y);
  assert.equal(await name(), back.name);
  assert.deepEqual(errors, []);
  await page.close();
});

test('2.5D: a unit behind any obstacle can still be seen, and the obstacle is solid again when nobody is there', async () => {
  const { page, errors } = await openPage(gameUrl);
  await page.evaluate(() => (projectT.view.speed = 20));
  await enter(page, '#start');
  await ready(page);
  await onEveryArena(page, async (index) => {
    const count = await page.evaluate(() => projectT.view.blocks.length);
    for (let i = 0; i < count; i++) {
      const place = (behind) => page.evaluate(([k, hide]) => {
        const { battle, view } = projectT;
        const { boxes, posts } = battle.world;
        view.calm = true;
        view.reachLayer = null;
        const spots = [...boxes.map((b) => ({ x: b.x + b.w / 2, y: b.y })), ...posts.map((p) => ({ x: p.x, y: p.y - p.r }))];
        const { bounds } = battle.world;
        // Everyone else waits at the front edge, in front of every obstacle.
        view.units.forEach((u, n) => Object.assign(u, { x: bounds.x + bounds.w * (0.3 + n * 0.05), y: bounds.y + bounds.h }));
        const u = view.units.find((v) => v.stats.icon === 'claw');
        if (hide) Object.assign(u, { x: spots[k].x, y: spots[k].y - 0.5 });
        const p = view.camera.project(spots[k].x, spots[k].y - 0.5);
        return { x: p.x, y: p.y - 0.45 * p.s };
      }, [i, behind]);
      // The colour of the obstacle where the figure's lower body is.
      const look = async (behind) => {
        const p = await place(behind);
        await page.waitForTimeout(120);
        return page.evaluate(([at, k]) => {
          const { view } = projectT;
          const [r, g, b] = view.g.getImageData(Math.round(at.x * view.dpr), Math.round(at.y * view.dpr), 1, 1).data;
          return { alpha: view.blocks[k].alpha, color: [r, g, b] };
        }, [p, i]);
      };
      const empty = await look(false);
      const hidden = await look(true);
      const why = JSON.stringify({ index, i, empty, hidden });
      assert.ok(empty.alpha > 0.95, why);
      assert.ok(hidden.alpha < 0.4 && Math.hypot(...hidden.color.map((c, n) => c - empty.color[n])) > 25, why);
    }
  });
  assert.deepEqual(errors, []);
  await page.close();
});

test('2.5D: the panel under a resting mouse is right after enemies have moved', async () => {
  const { page, errors } = await openPage(gameUrl);
  await page.evaluate(() => (projectT.view.speed = 20));
  await enter(page, '#start');
  await ready(page);
  await wholeField(page);
  const spot = await page.evaluate(() => {
    const { battle, view } = projectT;
    const { x, y } = view.figureBox(battle.alive('enemy')[0]);
    return { x, y };
  });
  await page.mouse.move(spot.x, spot.y);
  assert.equal(await page.isVisible('#foepop'), true);
  await page.evaluate(() => Object.assign(projectT.battle.alive('enemy')[0], { x: 10.8, y: 11.3 }));
  await page.keyboard.press('6');
  await ready(page);
  await wholeField(page);
  assert.equal(await page.isVisible('#foepop'), false);
  assert.deepEqual(errors, []);
  await page.close();
});

// Shouta's turn: Yukino is hurt and close, Kotori is healthy and close, Nana is hurt and far away.
async function healPractice(page) {
  await ready(page);
  await page.evaluate(() => projectT.startBattle(0, projectT.createParty()));
  await ready(page);
  for (let i = 0; i < 20 && (await page.evaluate(() => projectT.battle.active.key)) !== 'shouta'; i++) {
    await page.keyboard.press('5');
    await ready(page);
  }
  await wholeField(page);
  return page.evaluate(() => {
    const { battle, view, hud } = projectT;
    const h = battle.world.bounds.h;
    battle.world.boxes.length = battle.world.posts.length = 0;
    const [yukino, kotori, shouta, nana] = battle.units;
    Object.assign(shouta, { x: 6, y: h / 2, hp: shouta.stats.HP, mp: shouta.stats.MP });
    Object.assign(yukino, { x: 9, y: h / 2 - 2, hp: 100 });
    Object.assign(kotori, { x: 9, y: h / 2 + 2, hp: kotori.stats.HP });
    Object.assign(nana, { x: 17, y: h - 1, hp: 50 });
    battle.units.filter((u) => u.side === 'enemy').forEach((u, i) => Object.assign(u, { x: 12 + i * 2, y: 1 }));
    for (const u of battle.units) {
      Object.assign(view.units[u.id], { x: u.x, y: u.y, hp: u.hp });
      hud.shown[u.id].hp = u.hp;
    }
    const spot = (u) => ({ id: u.id, name: u.name, at: view.figureBox(u) });
    return { yukino: spot(yukino), kotori: spot(kotori), shouta: spot(shouta), nana: spot(nana), foe: spot(battle.units.at(-1)) };
  });
}

for (const input of ['mouse', 'touch', 'keyboard']) {
  test(`healing: picks hurt allies, refuses the others, and heals the one pressed: ${input}`, async () => {
    const { page, errors } = await openPage(gameUrl, input === 'touch' ? { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true } : {});
    await page.evaluate(() => (projectT.view.speed = 20));
    await enter(page, '#start');
    const { yukino, kotori, shouta, nana, foe } = await healPractice(page);
    const press = (u) => (input === 'touch' ? page.touchscreen.tap(u.at.x, u.at.y) : page.mouse.click(u.at.x, u.at.y));
    const state = () => page.evaluate(() => ({ mode: projectT.mode, hp: projectT.battle.units.map((u) => u.hp), targets: projectT.view.aim?.targets.map((u) => u.name), hint: document.querySelector('#hint').textContent }));
    const start = (await state()).hp;
    await page.keyboard.press('2');
    await still(page);
    assert.deepEqual((await state()).targets, ['Yukino'], 'starts on the hurt ally in range');
    if (input !== 'keyboard') {
      for (const [u, why] of [[kotori, 'Full HP'], [shouta, 'Full HP'], [nana, 'Out of range']]) {
        for (let i = 0; i < 2; i++) await press(u);
        const s = await state();
        assert.equal(s.mode, 'aim', u.name);
        assert.ok(s.hint.includes(why) && s.hint.includes(u.name), s.hint);
      }
      // An enemy is no target for healing: free aim there does nothing.
      await page.keyboard.press('q');
      for (let i = 0; i < 2; i++) await press(foe);
      assert.equal((await state()).mode, 'aim');
      await page.keyboard.press('q');
      assert.deepEqual((await state()).hp, start);
      await press(yukino);
      if (input === 'touch') await press(yukino);
    } else await page.keyboard.press('Enter');
    const done = await page.evaluate(() => projectT.battle.units[0].hp);
    assert.equal(done, 100 + 90);
    await ready(page);
    assert.deepEqual(errors, []);
    await page.close();
  });
}

test('healing yourself works with a press on your own figure, and the heal card says what it gives', async () => {
  const { page, errors } = await openPage(gameUrl);
  await page.evaluate(() => (projectT.view.speed = 20));
  await enter(page, '#start');
  const { shouta } = await healPractice(page);
  await page.evaluate(() => (projectT.battle.units[2].hp = 200));
  await page.keyboard.press('6');
  await still(page);
  assert.match(await page.getAttribute('#actions .magic', 'aria-label'), /^Heal, 15 MP\. One ally or yourself, range 6 m, heals 90 HP/);
  await page.keyboard.press('2');
  await still(page);
  await page.mouse.move(shouta.at.x, shouta.at.y);
  await page.mouse.click(shouta.at.x, shouta.at.y);
  assert.equal(await page.evaluate(() => projectT.battle.units[2].hp), 290);
  assert.deepEqual(errors, []);
  await page.close();
});

test('a double-click on a card neither walks nor attacks', async () => {
  const { page, errors } = await openPage(gameUrl);
  await enter(page, '#start');
  for (const card of ['.move', '.attack', '.magic']) {
    await ready(page);
    // Every spot on the field would do something: an enemy beside the acting character, and free ground around.
    await page.evaluate(() => {
      const { battle, view } = projectT;
      const foe = battle.units.at(-1);
      Object.assign(foe, { x: battle.active.x + 1, y: battle.active.y });
      Object.assign(view.units[foe.id], { x: foe.x, y: foe.y });
    });
    const before = await page.evaluate(() => JSON.stringify(projectT.battle.units.map((u) => [u.x, u.y, u.hp])));
    await page.dblclick(`#actions ${card}`);
    assert.ok(['aim', 'move'].includes(await modeOf(page)), card);
    assert.equal(await page.evaluate(() => JSON.stringify(projectT.battle.units.map((u) => [u.x, u.y, u.hp]))), before, card);
    await still(page);
    await page.keyboard.press('Escape');
  }
  assert.deepEqual(errors, []);
  await page.close();
});

for (const input of ['button', 'key', 'held key']) {
  test(`pressing Wait again right away does not end the next character's turn: ${input}`, async () => {
    const { page, errors } = await openPage(gameUrl);
    await enter(page, '#start');
    await ready(page);
    // Two characters in a row, and no enemy between them.
    await page.evaluate(() => {
      const { battle } = projectT;
      battle.alive('enemy').forEach((u) => (u.counter += 1000));
    });
    const wait = () => (input === 'button' ? page.evaluate(() => document.querySelector('#actions .wait')?.click()) : page.keyboard.down('5'));
    const turns = () => page.evaluate(() => projectT.battle.turns);
    const first = await turns();
    for (let i = 0; i < 8; i++) {
      await wait();
      if (input === 'key') await page.keyboard.up('5');
      await page.waitForTimeout(input === 'held key' ? 60 : 450);
    }
    if (input === 'held key') {
      await page.waitForTimeout(700);
      await page.keyboard.up('5');
    }
    assert.equal(await turns(), first + 1, 'only the first press counts');
    await ready(page);
    await wait();
    await page.waitForFunction((n) => projectT.battle.turns === n, first + 2);
    assert.deepEqual(errors, []);
    await page.close();
  });
}

// ---- Gems and the second hand ----

const PHONE = { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true };
const party = (page) => page.evaluate(() => ({ bag: projectT.party.bag.map((g) => g.id), slots: projectT.party.heroes.map((h) => h.slots.map((g) => g?.id ?? null)) }));
// Known gems instead of random ones: [element, level].
const setBag = (page, gems) => page.evaluate((list) => projectT.setBag(list), gems);

test('gem screen: shows before placing what a gem unlocks, takes away and is one point short of', async () => {
  const { page, errors } = await openPage(gameUrl);
  await page.click('#start');
  assert.equal(await page.locator('.bag .gem').count(), 6);
  await setBag(page, [['S', 1], ['T', 1]]);
  const row = (id) => page.locator(`[data-board="nana"] [data-ability="${id}"]`);
  assert.match(await row('bolt').getAttribute('aria-label'), /1 point away/);
  await page.click('.bag .gem >> nth=0');
  assert.match(await row('bolt').getAttribute('aria-label'), /Unlocks/, 'the preview');
  assert.deepEqual((await party(page)).slots[3], [null, null, null], 'nothing is placed yet');
  assert.match(await page.textContent('[data-board="nana"] .stats .more'), /ATK.*\+5/);
  await page.click('[data-board="nana"] .slot >> nth=0');
  assert.match(await row('bolt').getAttribute('aria-label'), /Unlocked/);
  assert.match(await page.textContent('#gemtext'), /Nana unlocked Bolt/);
  // Pointing at the full slot with the other gem shows the loss.
  await page.click('.bag .gem >> nth=0');
  await page.hover('[data-board="nana"] .slot >> nth=0');
  assert.match(await row('bolt').getAttribute('aria-label'), /Loses/);
  await page.click('[data-board="nana"] .slot >> nth=0');
  assert.match(await page.textContent('#gemtext'), /lost Bolt/);
  assert.equal((await party(page)).bag.length, 1, 'the first gem is back in the bag');
  assert.deepEqual(errors, []);
  await page.close();
});

test('gem screen: combining, moving and taking out, by keyboard alone', async () => {
  const { page, errors } = await openPage(gameUrl);
  await page.keyboard.press('Enter');
  await page.waitForSelector('#gems:not([hidden])');
  await setBag(page, [['P', 1], ['P', 1], ['G', 2]]);
  const press = async (...keys) => {
    for (const key of keys) await page.keyboard.press(key);
  };
  const focus = () => page.evaluate(() => document.activeElement.dataset.focus);
  await page.focus('.bag .gem');
  await press('Enter');
  for (let i = 0; i < 4 && (await focus()) !== 'pair'; i++) await press('Shift+Tab');
  await press('Enter');
  assert.equal(await page.locator('.bag .gem').count(), 2);
  assert.match(await page.textContent('#gemtext'), /Combined into .*Power II/);
  // The new gem is picked: go up to a slot and place it.
  for (let i = 0; i < 25 && !/^\w+ \d$/.test(await focus()); i++) await press('ArrowUp');
  assert.match(await focus(), /^\w+ \d$/);
  await press('Enter');
  const placed = await party(page);
  assert.equal(placed.slots.flat().filter(Boolean).length, 1);
  await press('Enter', 'ArrowRight', 'Enter');
  const moved = await party(page);
  assert.equal(moved.slots.flat().filter(Boolean).length, 1);
  assert.notDeepEqual(moved.slots, placed.slots, 'moved to the slot beside it');
  await press('Enter');
  await page.focus('[data-do="out"]');
  await press('Enter');
  assert.equal((await party(page)).bag.length, 2);
  await page.focus('#fight');
  await press('Enter');
  await ready(page);
  assert.equal(await modeOf(page), 'move');
  assert.deepEqual(errors, []);
  await page.close();
});

test('gem screen on a phone: one character at a time, a swap asks for a second tap, and nothing is wider than the screen', async () => {
  for (const viewport of [PHONE.viewport, { width: 360, height: 640 }]) {
    const { page, errors } = await openPage(gameUrl, { ...PHONE, viewport });
    await page.tap('#start');
    await setBag(page, [['S', 1], ['T', 1], ...Array(16).fill(['L', 1])]);
    assert.equal(await page.locator('.board:visible').count(), 1);
    await page.tap('.tabs button >> nth=3');
    await page.tap('.bag .gem >> nth=0');
    await page.tap('.board.one .slot >> nth=0');
    assert.ok((await party(page)).slots[3][0]);
    const before = await party(page);
    await page.tap('.bag .gem >> nth=0');
    await page.tap('.board.one .slot >> nth=0');
    assert.deepEqual(await party(page), before, 'the first tap only shows the swap');
    assert.match(await page.textContent('#gemtext'), /Tap again to swap/);
    await page.tap('.board.one .slot >> nth=0');
    assert.notDeepEqual(await party(page), before);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('#overlay').scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
    await page.close();
  }
});

test('Retry brings back the gems and slots as they were when the battle began', async () => {
  const { page, errors } = await openPage(gameUrl);
  await page.evaluate(() => (projectT.view.speed = 20));
  await page.click('#start');
  await page.click('.bag .gem');
  await page.click('[data-board="melee"] .slot');
  const began = await party(page);
  await page.click('#fight');
  await ready(page);
  await page.evaluate(() => projectT.battle.alive('hero').forEach((u) => (u.hp = 1)));
  for (let i = 0; i < 200 && (await modeOf(page)) !== 'panel'; i++) {
    await page.keyboard.press('5');
    await ready(page);
  }
  assert.equal(await visiblePanel(page), 'defeat');
  for (let i = 0; i < 2; i++) {
    if (i === 0) await page.click('#retry');
    assert.deepEqual(await party(page), began);
  }
  await page.click('#fight');
  await ready(page);
  assert.ok(await page.evaluate(() => projectT.battle.units[0].hp === projectT.battle.units[0].stats.HP && projectT.battle.units[0].slots[0]));
  assert.deepEqual(errors, []);
  await page.close();
});

test('the test tool is off at first, and unlocks all abilities', async () => {
  const { page, errors } = await openPage(gameUrl);
  await page.click('#start');
  assert.equal(await page.getAttribute('#unlock', 'aria-checked'), 'false');
  assert.match(await page.textContent('.testtool'), /Test tool/);
  await page.click('#unlock');
  await page.click('#fight');
  await ready(page);
  const ids = await page.evaluate(() => [...new Set(projectT.battle.units.flatMap((u) => u.abilities.filter((a) => a.needs).map((a) => a.id)))]);
  assert.equal(ids.length, Object.values(data.abilities).filter((a) => a.needs).length);
  assert.deepEqual(errors, []);
  await page.close();
  const release = await openPage(pathToFileURL(await buildGame('release')).href);
  await release.page.click('#start');
  await release.page.waitForSelector('.bag .gem');
  assert.equal(await release.page.locator('#unlock, .testtool').count(), 0, 'not in a Release build');
  await release.page.close();
});

// Starts a battle with every ability unlocked and gives the first turn to one character.
async function allAbilities(page, key, index = 0) {
  await page.evaluate(() => (projectT.view.speed = 20));
  await page.evaluate(([hero, n]) => {
    const p = projectT.createParty();
    Object.assign(p, { cp: 5, unlockAll: true });
    p.heroes.forEach((h) => (h.ult = 100));
    // The first turn goes to the fastest.
    const { units } = projectT.data;
    for (const k of Object.keys(units)) units[k].SPD = k === hero ? 130 : Math.min(units[k].SPD, 100);
    return void projectT.startBattle(n, p);
  }, [key, index]);
  await ready(page);
  assert.equal(await page.evaluate(() => projectT.battle.active.key), key);
}

test('second hand: opens by click and key, shows shape, range, strength and cost, stays on the screen, and Esc goes back one step at a time', { timeout: 120_000 }, async () => {
  for (const [width, height, phone] of [[1280, 760], [1920, 1080], [1100, 580], [800, 600], [390, 780, true], [360, 640, true]]) {
    const { page, errors } = await openPage(gameUrl, phone ? { ...PHONE, viewport: { width, height } } : { viewport: { width, height } });
    await allAbilities(page, 'nana');
    const places = () => page.evaluate(() => ['queue', 'cards', 'cp', 'top'].map((id) => { const r = document.getElementById(id).getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round); }));
    const before = await places();
    await (phone ? page.tap('#actions .magic') : page.click('#actions .magic'));
    await still(page);
    await page.waitForFunction(() => document.getElementById('actions').getAnimations({ subtree: true }).every((a) => a.playState === 'finished'));
    assert.deepEqual(await places(), before, `${width}: the settled places do not move`);
    const seen = [];
    for (;;) {
      const at = await page.evaluate(() => {
        const box = (n) => { const r = n.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
        const cards = [...document.querySelectorAll('#actions button:not(.back,.turn)')];
        const { battle, view } = projectT;
        const f = view.figureBox(battle.active);
        return { cards: cards.map((c) => ({ ...box(c.querySelector('.in')), text: c.innerText.replace(/\s+/g, ' '), wide: c.querySelector('.facts').scrollWidth - c.querySelector('.facts').clientWidth })), figure: { top: f.y - f.h, bottom: f.y + f.h }, back: box(document.querySelector('#actions .back')), party: box(document.getElementById('cp')), last: projectT.hud.deckPage().page + 1 === projectT.hud.deckPage().pages };
      });
      assert.ok(at.cards.length >= 1 && at.cards.length <= 8);
      for (const c of at.cards) {
        assert.ok(c.left >= -1 && c.right <= width + 1 && c.bottom <= at.party.top + 6, `${width}: ${JSON.stringify(c)}`);
        assert.ok(c.wide <= 1, `${width}: the facts fit: ${c.text}`);
        assert.match(c.text, /\d+ MP/);
        seen.push(c.text);
      }
      assert.ok(at.figure.top > -10 && at.figure.bottom <= at.back.top + 14, `${width}: the character stands above the hand ${JSON.stringify([at.figure, at.back])}`);
      if (at.last) break;
      await page.keyboard.press('ArrowRight');
    }
    assert.equal(seen.length, await page.evaluate(() => projectT.battle.active.abilities.filter((a) => a.kind === 'magic').length), `${width}: ${seen}`);
    // The first card on this page that can be used now: nobody is hurt, so healing cannot.
    await page.keyboard.press(String(1 + await page.evaluate(() => [...document.querySelectorAll('#actions button:not(.back,.turn)')].findIndex((b) => b.getAttribute('aria-disabled') !== 'true'))));
    await still(page);
    assert.equal(await modeOf(page), 'aim');
    await page.keyboard.press('Escape');
    await still(page);
    assert.equal(await page.evaluate(() => projectT.hud.deck), 'magic', 'back to the hand');
    await page.keyboard.press('Escape');
    await still(page);
    assert.equal(await page.evaluate(() => projectT.hud.deck), null);
    assert.equal(await modeOf(page), 'move');
    assert.equal(await page.locator('#actions .tile').count(), 3);
    assert.deepEqual(errors, []);
    await page.close();
  }
});

test('in the game, the turn order shown while aiming is the one that follows', { timeout: 180_000 }, async () => {
  for (const [key, id] of [['tank', 'quicken'], ['nana', 'slow_field'], ['melee', 'stagger'], ['shouta', 'rewind']]) {
    const { page, errors } = await openPage(gameUrl);
    await allAbilities(page, key);
    await page.evaluate(() => {
      const { battle, view } = projectT;
      battle.units.filter((u) => u.side === 'enemy').forEach((u, i) => { // within reach, and too strong to fall
        Object.assign(u, { x: 7 + (i % 2) * 1.2, y: 3 + i * 1.1, hp: u.stats.HP });
        Object.assign(view.units[u.id], { x: u.x, y: u.y });
      });
      Object.assign(battle.active, { x: 5.8, y: 3.4 });
      Object.assign(view.units[battle.active.id], { x: 5.8, y: 3.4 });
    });
    await chooseAbility(page, id);
    await still(page);
    assert.equal(await modeOf(page), 'aim', id);
    const rows = await page.evaluate(() => [...document.querySelectorAll('#queue li')].map((li) => [li.title, li.querySelector('span').textContent, li.className]));
    assert.ok(rows.some(([, , cls]) => /sooner|later/.test(cls)), `${id}: the moved turns are marked`);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => projectT.battle.turns > 1);
    const next = await page.evaluate(() => projectT.battle.active.name);
    assert.equal(next, rows[0][0], id);
    assert.equal(new Set(rows.map(([name]) => name)).size, rows.length, 'everyone once');
    assert.deepEqual(errors, []);
    await page.close();
  }
});

test('a shield and Fortress show on the character cards and in the stats', async () => {
  const { page, errors } = await openPage(gameUrl);
  await allAbilities(page, 'tank');
  await chooseAbility(page, 'fortress');
  await still(page);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => projectT.battle.guard !== null && document.querySelectorAll('#cards .pin.guard').length === 4);
  await page.evaluate(() => (projectT.hud.shown[0].shield = 91, projectT.hud.refresh()));
  assert.equal(await page.textContent('#cards .hero >> nth=0 >> .pin.shield b'), '91');
  await page.hover('#cards .hero >> nth=0');
  assert.match(await page.textContent('#statpop'), /Shield.*91.*Fortress/);
  assert.deepEqual(errors, []);
  await page.close();
});
