// Runs in a real headless Chrome: acceptance test AT3, then the game itself with mouse and keyboard.
// Uses the installed Chrome, or the one in CHROME_PATH.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { buildGame } from '../tools/build.mjs';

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

const ready = (page) => page.waitForFunction(() => projectT.mode === 'move' || projectT.mode === 'panel', null, { timeout: 20_000 });
const modeOf = (page) => page.evaluate(() => projectT.mode);
const visiblePanel = (page) => page.evaluate(() => document.querySelector('.panel:not([hidden])')?.dataset.panel ?? null);
async function clickAt(page, point) {
  const p = await page.evaluate((w) => projectT.view.toClient(w), point);
  await page.mouse.move(p.x, p.y);
  await page.mouse.click(p.x, p.y);
}

// Plays one hero turn with the mouse and keyboard, following the AI's advice.
async function playTurn(page) {
  const plan = await page.evaluate(() => projectT.planTurn());
  if (plan.path) {
    await clickAt(page, plan.path.points.at(-1));
    await ready(page);
  }
  if (plan.abilityId) {
    const number = await page.evaluate((id) => projectT.battle.active.abilities.findIndex((a) => a.id === id) + 1, plan.abilityId);
    await page.keyboard.press(String(number));
    await clickAt(page, plan.point);
    if ((await modeOf(page)) === 'aim') await page.keyboard.press('5');
  } else await page.keyboard.press('5');
  await ready(page);
}

test('a full run in the game, with real clicks, reaches Victory or Defeat', { timeout: 300_000 }, async (t) => {
  const { page, errors } = await openPage(gameUrl);
  assert.equal(await visiblePanel(page), 'start');
  await page.evaluate(() => (projectT.view.speed = 20));
  await page.click('#start');
  await ready(page);
  let turns = 0;
  let panel = null;
  while (turns < 400) {
    if ((await modeOf(page)) === 'panel') {
      panel = await visiblePanel(page);
      if (panel !== 'between') break;
      await page.click('#next');
      await ready(page);
      continue;
    }
    await playTurn(page);
    turns++;
  }
  t.diagnostic(`${turns} hero turns, ended on: ${panel}`);
  assert.ok(['victory', 'defeat'].includes(panel), `ended on ${panel}`);
  assert.deepEqual(errors, []);
  await page.close();
});

test('AT2: Defeat shows, and Retry restarts the battle as it began', async () => {
  const { page, errors } = await openPage(gameUrl);
  await page.evaluate(() => (projectT.view.speed = 20));
  await page.click('#start');
  await ready(page);
  await page.evaluate(() => projectT.battle.units.filter((u) => u.side === 'hero').forEach((u) => (u.hp = 1)));
  for (let i = 0; i < 200 && (await modeOf(page)) !== 'panel'; i++) {
    await page.keyboard.press('5');
    await ready(page);
  }
  assert.equal(await visiblePanel(page), 'defeat');
  await page.click('#retry');
  await ready(page);
  assert.equal(await visiblePanel(page), null);
  assert.ok(await page.evaluate(() => projectT.battle.index === 0 && projectT.battle.units[0].hp > 100));
  assert.deepEqual(errors, []);
  await page.close();
});

test('AT4: no target in range, empty ground, no MP and no CP can all still end the turn', async () => {
  const { page, errors } = await openPage(gameUrl);
  await page.evaluate(() => (projectT.view.speed = 20));
  await page.click('#start');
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

test('fits a phone screen, and tapping twice moves a hero', async () => {
  const { page, errors } = await openPage(gameUrl, { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  await page.evaluate(() => (projectT.view.speed = 20));
  await page.tap('#start');
  await ready(page);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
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
    await page.click('#start');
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
    await page.click('#retry');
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
  await page.click('#start');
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

test('the hint line never covers the arena', async () => {
  const sizes = [[1100, 580], [1000, 600], [901, 600], [1280, 620], [1280, 760], [1366, 700], [1501, 800], [1601, 900], [1920, 1080], [720, 800], [390, 780]];
  await Promise.all(sizes.map(async ([width, height]) => {
    const { page, errors } = await openPage(gameUrl, { viewport: { width, height } });
    await page.evaluate(() => (projectT.view.speed = 20));
    for (let index = 0; index < 3; index++) {
      await page.evaluate((i) => {
        const party = projectT.createParty();
        party.cp = 5;
        party.heroes.forEach((h) => (h.ult = 100));
        projectT.startBattle(i, party);
      }, index);
      await ready(page);
      // With enemies far away, then with two in range: the longest hints of both kinds.
      for (const close of [false, true]) {
        if (close) await page.evaluate(() => {
          const { battle } = projectT;
          battle.alive('enemy').slice(0, 2).forEach((f, i) => Object.assign(f, { x: battle.active.x + 1.3, y: battle.active.y - 0.6 + i * 1.2 }));
        });
        for (const action of ['1', '2', '3', '4']) {
          await page.keyboard.press(action);
          const gap = await page.evaluate(() => {
            const { bounds } = projectT.battle.world;
            const bottom = projectT.view.toClient({ x: 0, y: bounds.y + bounds.h }).y;
            return document.querySelector('.hintbar').getBoundingClientRect().top - bottom;
          });
          assert.ok(gap >= 0, `${width}x${height}, battle ${index + 1}, action ${action}: covered by ${-gap}px`);
          await page.keyboard.press('Escape');
        }
      }
    }
    assert.deepEqual(errors, []);
    await page.close();
  }));
});

test('an enemy behind an obstacle cannot be hit, and the turn can go on', async () => {
  const { page, errors } = await openPage(gameUrl);
  await page.evaluate(() => (projectT.view.speed = 20));
  await page.click('#start');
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
  assert.match(await page.textContent('#hint'), /Behind cover/);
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
  await page.click('#start');
  await ready(page);
  const card = page.locator('#cards .hero').nth(1);
  const shown = () => page.evaluate(() => (document.querySelector('#statpop').hidden ? null : document.querySelector('#statpop h2').textContent));
  await card.hover();
  assert.equal(await shown(), 'Tank');
  await page.mouse.move(500, 300);
  assert.equal(await shown(), null);
  await card.click();
  await page.mouse.move(500, 300);
  assert.equal(await shown(), 'Tank', 'a click keeps it open');
  await page.keyboard.press('1');
  await page.keyboard.press('Escape');
  assert.equal(await shown(), null);
  assert.equal(await modeOf(page), 'aim');
  await page.keyboard.press('Escape');
  assert.equal(await modeOf(page), 'move');
  assert.deepEqual(errors, []);
  await page.close();
});

test('a damage boost glows in the arena and shows its icon on the card and in the stats, until it runs out', async () => {
  const { page, errors } = await openPage(gameUrl);
  await page.evaluate(() => (projectT.view.speed = 20));
  await page.click('#start');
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
    card: Number(document.querySelector(`#cards [data-id="${n}"] .tag`).textContent),
  }), id);
  await clickAt(page, spot);
  await ready(page);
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
