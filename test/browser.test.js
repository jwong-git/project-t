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
