// Whole runs on a real screen: menu, map, stops, battles, the end, saving and reopening.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { buildGame } from '../tools/build.mjs';
import { modeOf, playTurn, ready, skipStory, visiblePanel } from './player.js';

let browser;
let gameUrl;
before(async () => {
  const path = process.env.CHROME_PATH;
  browser = await chromium.launch(path ? { executablePath: path } : { channel: 'chrome' });
  gameUrl = pathToFileURL(await buildGame('beta')).href;
});
after(() => browser?.close());

const PHONE = { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true };
async function openPage(options = {}, url = gameUrl) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 }, reducedMotion: 'reduce', ...options });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.stack));
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => (projectT.view.speed = 20)).catch(() => {});
  return { page, errors };
}
const screen = (page) => page.evaluate(() => (document.querySelector('.story') ? 'story' : projectT.hud.openPanel === 'run' ? projectT.flow.screens.name : projectT.hud.openPanel ?? 'battle'));
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('project-t')));
// Weak enemies and a healthy party, so that a whole run fits into a test.
const weaken = (page, share) => page.evaluate((k) => projectT.battle.alive().forEach((u) => (u.hp = u.side === 'hero' ? u.stats.HP : Math.ceil(u.hp * k))), share);
// Puts the run at a stop of its own making, and opens the game there again.
async function standAt(page, stop, coins = 200) {
  await page.evaluate(([s, c]) => {
    const { flow } = projectT;
    if (!flow.run) flow.begin(5);
    const { state } = flow.run;
    state.coins = c;
    if (!state.road.length) state.road.push(0);
    state.stop = s;
    if (s?.kind === 'shop') state.stop = { kind: 'shop', rest: true, rerolls: 1, rolled: 0, combined: 0, shelf: state.party.bag.slice(0, 3).map((gem) => ({ gem, price: 25, sold: false })) };
    flow.save.write({ run: flow.run.save() });
  }, [stop, coins]);
  await page.reload();
  await page.evaluate(() => (projectT.view.speed = 20));
}

async function press(page, touch, selector) {
  const spot = page.locator(selector).first();
  await (touch ? spot.tap() : spot.click());
}

for (const touch of [false, true]) test(`a whole run by ${touch ? 'touch on a phone' : 'mouse'}: every kind of stop, three bosses, the ending and the EXP`, { timeout: 300_000 }, async (t) => {
  const { page, errors } = await openPage(touch ? PHONE : {});
  assert.equal(await screen(page), 'menu');
  await press(page, touch, '[data-do="new"]');
  const seen = {};
  const stuck = [];
  let turns = 0;
  let unlocked = touch;
  let battle = 0;
  for (let step = 0; step < 900; step++) {
    await skipStory(page);
    const now = await screen(page);
    if (now === 'story') { // an event asks for a choice
      seen.choice = (seen.choice ?? 0) + 1;
      await press(page, touch, `.st-choices button:not(:disabled) >> nth=${seen.choice % 2 ? 0 : -1}`);
      continue;
    }
    if (now === 'battle') {
      await ready(page);
      if ((await modeOf(page)) === 'panel') continue;
      const id = await page.evaluate(() => projectT.flow.run.state.stop.seed);
      if (id !== battle) {
        battle = id;
        await weaken(page, 0.2);
      }
      stuck.push(...(await playTurn(page, touch)));
      turns++;
      continue;
    }
    seen[now] = (seen[now] ?? 0) + 1;
    if (now === 'end') break;
    if (now === 'map') {
      if (!unlocked) {
        await press(page, touch, '[data-t="unlock"]');
        unlocked = true;
      }
      const kind = await page.evaluate(() => {
        // Prefers kinds of stops that this run has not seen yet.
        const { state } = projectT.flow.run;
        const met = (projectT.met ??= {});
        const options = projectT.flow.run.choices().map((i) => ({ i, kind: state.map.cols[state.road.length][i] }));
        const next = options.sort((a, b) => (met[a.kind] ?? 0) - (met[b.kind] ?? 0))[0];
        met[next.kind] = (met[next.kind] ?? 0) + 1;
        return next;
      });
      seen[`stop ${kind.kind}`] = true;
      await press(page, touch, `.stop.can[data-i="${kind.i}"]`);
      continue;
    }
    if (now === 'shop' && (await page.locator('[data-do="rest"]:not(:disabled)').count())) await press(page, touch, '[data-do="rest"]');
    if (now === 'shop' && (await page.locator('[data-do="buy"]:not(:disabled)').count())) await press(page, touch, '[data-do="buy"]:not(:disabled)');
    await press(page, touch, '[data-do="leave"]');
  }
  t.diagnostic(`${turns} turns, ${JSON.stringify(seen)}`);
  assert.deepEqual(stuck, []);
  assert.equal(seen.end, 1);
  assert.match(await page.textContent('#run h1'), /Run won/);
  for (const kind of ['battle', 'boss', 'camp']) assert.ok(seen[`stop ${kind}`], kind);
  const { progress, run } = await saved(page);
  assert.equal(run, null);
  assert.equal(progress.wins, 1);
  assert.ok(progress.points > 5, `${progress.points} points`);
  await press(page, touch, '[data-do="tree"]');
  await press(page, touch, '.skill:not(:disabled)');
  assert.equal((await saved(page)).progress.tree.length, 1);
  assert.deepEqual(errors, []);
  await page.close();
});

test('with the keyboard alone: new run, a battle, a defeat, and what the run gave', { timeout: 200_000 }, async () => {
  const { page, errors } = await openPage();
  await page.keyboard.press('Enter');
  await skipStory(page);
  assert.equal(await screen(page), 'map');
  await page.keyboard.press('Enter');
  await skipStory(page);
  await ready(page);
  await page.evaluate(() => projectT.battle.alive('hero').forEach((u) => (u.hp = 1)));
  for (let i = 0; i < 60 && (await modeOf(page)) !== 'panel'; i++) {
    await page.keyboard.press('5');
    await ready(page);
  }
  assert.equal((await saved(page)).run, null, 'the run is over as soon as the battle is');
  await skipStory(page);
  assert.equal(await screen(page), 'end');
  assert.match(await page.textContent('#run'), /Run over.*\+15 EXP.*\+1 skill point.*Next milestone in 12 points/s);
  assert.equal(await page.locator('text=Retry').count(), 0);
  await page.keyboard.press('Enter');
  assert.equal(await screen(page), 'tree');
  await page.focus('[data-do="tree-back"]');
  await page.keyboard.press('Enter');
  assert.equal(await screen(page), 'menu');
  assert.equal(await page.locator('[data-do="continue"]').count(), 0);
  assert.equal(await page.evaluate(() => projectT.flow.story.menuState().id), 'menu-lost-1');
  assert.deepEqual(errors, []);
  await page.close();
});

test('closing and opening the game goes on at the same place: battle, map, shop, forge, camp, event and gems', { timeout: 200_000 }, async () => {
  const { page, errors } = await openPage();
  await page.evaluate(() => projectT.flow.begin(5));
  const go = async () => {
    await page.reload();
    await page.evaluate(() => (projectT.view.speed = 20));
    assert.match(await page.textContent('[data-do="continue"]'), /Stage \d, stop \d/);
    await page.click('[data-do="continue"]');
  };
  await go();
  assert.equal(await screen(page), 'map');
  await page.click('.stop.can');
  await skipStory(page);
  await ready(page);
  const look = () => page.evaluate(() => projectT.battle.units.map((u) => [u.key, u.x, u.y, u.hp, u.mp]));
  const began = await look();
  await page.keyboard.press('5');
  await ready(page);
  await go();
  await ready(page);
  assert.deepEqual(await look(), began, 'the battle starts again as it was');
  assert.equal(await visiblePanel(page), null);
  // From Controls back to the main menu, and on again.
  await page.keyboard.press('h');
  await page.click('#leave');
  assert.equal(await screen(page), 'menu');
  await page.click('[data-do="continue"]');
  await ready(page);
  assert.deepEqual(await look(), began);

  for (const stop of [{ kind: 'shop' }, { kind: 'forge', uses: 1, closed: false }, { kind: 'camp', rested: true }]) {
    await standAt(page, stop);
    await page.click('[data-do="continue"]');
    assert.equal(await screen(page), stop.kind);
    const before = await saved(page);
    await go();
    assert.equal(await screen(page), stop.kind);
    assert.deepEqual((await saved(page)).run, before.run);
    if (stop.kind === 'camp') continue;
    await page.click('[data-do="gems"]');
    assert.equal(await visiblePanel(page), 'gems');
    await page.click('#fight');
    assert.equal(await screen(page), stop.kind, 'from the gems back to where the player was');
  }
  await standAt(page, { kind: 'event', event: 'candy' });
  await page.click('[data-do="continue"]');
  await skipStory(page);
  assert.equal(await screen(page), 'story');
  assert.match(await page.textContent('.st-choices'), /a gem.*everyone loses 12% HP.*10 coins/s);
  await go();
  await skipStory(page);
  await page.click('.st-choices button >> nth=0');
  await skipStory(page);
  assert.equal(await screen(page), 'found');
  const after = await saved(page);
  await go();
  assert.equal(await screen(page), 'found', 'the choice was made and stays');
  assert.deepEqual((await saved(page)).run, after.run);
  assert.deepEqual(errors, []);
  await page.close();
});

test('forge and shop on the screen: the chance shows before the press, and the player says which gem is at risk', async () => {
  const { page, errors } = await openPage();
  await page.evaluate(() => {
    projectT.flow.begin(5);
    projectT.setBag([['P', 1], ['P', 1], ['S', 1], ['S', 1], ['G', 2]]);
  });
  await standAt(page, { kind: 'forge', uses: 3, closed: false });
  await page.click('[data-do="continue"]');
  assert.match(await page.textContent('.risk'), /30%/);
  await page.click('.bag .gem >> nth=0');
  await page.click('.bag .gem >> nth=1');
  assert.match(await page.textContent('#run .tray'), /gem 2 is lost/);
  const order = () => page.evaluate(() => projectT.flow.screens.picked);
  const was = await order();
  await page.click('[data-do="swap"]');
  assert.deepEqual(await order(), was.toReversed());
  await page.click('[data-do="combine"]');
  const { run } = await saved(page);
  assert.equal(run.party.bag.length, 4);
  assert.equal(run.stop.uses, 4);
  await standAt(page, { kind: 'shop' }, 1000);
  await page.click('[data-do="continue"]');
  await page.click('[data-do="buy"] >> nth=0');
  await page.click('[data-do="rest"]');
  assert.equal(await page.locator('[data-do="rest"]:not(:disabled), [data-i="0"]:not(:disabled)').count(), 0);
  assert.equal((await saved(page)).run.coins, 1000 - 25 - 20);
  assert.deepEqual(errors, []);
  await page.close();
});

test('a new run over a saved one and deleting all progress both ask first', async () => {
  const { page, errors } = await openPage();
  await page.evaluate(() => {
    const { flow } = projectT;
    flow.begin(5);
    flow.save.write({ progress: { ...flow.save.progress, points: 7 } });
    flow.menu();
  });
  await page.click('[data-ask="fresh"]');
  assert.match(await page.textContent('.ask'), /Your saved run ends/);
  await page.click('[data-do="ask-no"]');
  assert.ok((await saved(page)).run);
  await page.click('[data-do="settings"]');
  await page.click('#reset');
  assert.equal((await saved(page)).progress.points, 7);
  await page.click('#closehelp');
  assert.equal(await screen(page), 'menu');
  await page.click('[data-do="settings"]');
  assert.equal(await page.textContent('#reset'), 'Reset');
  await page.click('#reset');
  await Promise.all([page.waitForNavigation(), page.click('#reset')]);
  const now = await saved(page);
  assert.deepEqual([now.run, now.progress.points], [null, 0]);
  assert.deepEqual(errors, []);
  await page.close();
});

test('without storage the game still works and says so', async () => {
  const page = await browser.newPage();
  await page.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } }));
  await page.goto(gameUrl);
  assert.match(await page.textContent('#run .ver'), /does not allow saving/);
  await page.click('[data-do="new"]');
  await skipStory(page);
  assert.equal(await screen(page), 'map');
  await page.close();
});

test('every screen fits: nothing wider than the window, and every button can be reached', { timeout: 200_000 }, async () => {
  for (const viewport of [{ width: 1280, height: 760 }, { width: 1100, height: 580 }, { width: 720, height: 800 }, { width: 390, height: 780 }, { width: 360, height: 640 }]) {
    const { page, errors } = await openPage({ viewport });
    const fits = async (name) => {
      const out = await page.evaluate(() => {
        const box = document.querySelector('#overlay');
        const wide = [...document.querySelectorAll('.panel:not([hidden]) button, .panel:not([hidden]) p')].filter((b) => b.offsetParent && !b.closest('.bag, .scene') && (b.getBoundingClientRect().right > innerWidth + 1 || b.getBoundingClientRect().left < -1 || b.scrollWidth > b.clientWidth + 3)).map((b) => b.textContent.trim().slice(0, 40));
        return { over: box.scrollWidth - innerWidth, wide };
      });
      assert.ok(out.over <= 0 && !out.wide.length, `${viewport.width}: ${name} ${JSON.stringify(out)}`);
    };
    await fits('menu');
    await page.evaluate(() => {
      projectT.flow.begin(7);
      projectT.flow.run.jump(3);
      projectT.flow.run.gift(20);
    });
    await standAt(page, null);
    await page.click('[data-do="continue"]');
    assert.equal(await screen(page), 'map');
    await fits('map');
    for (const stop of [{ kind: 'shop' }, { kind: 'forge', uses: 2, closed: false }, { kind: 'camp', rested: true }]) {
      await standAt(page, stop);
      await page.click('[data-do="continue"]');
      if (stop.kind !== 'camp') await page.click('.bag .gem');
      await fits(stop.kind);
    }
    await page.evaluate(() => projectT.flow.menu());
    await page.click('[data-do="tree"]');
    await fits('tree');
    await page.click('[data-do="tree-back"]');
    await page.click('[data-do="comics"]');
    await fits('comics');
    assert.deepEqual(errors, []);
    await page.close();
  }
});

test('the test tool is not in a Release build', async () => {
  const { page, errors } = await openPage({}, pathToFileURL(await buildGame('release')).href);
  await page.click('[data-do="new"]');
  await skipStory(page);
  await page.waitForSelector('.stop.can');
  assert.equal(await page.locator('.testtool, [data-do="test"]').count(), 0);
  assert.equal(await page.evaluate(() => typeof projectT), 'undefined');
  assert.deepEqual(errors, []);
  await page.close();
});
