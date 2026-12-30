// The new abilities, the boss tricks and the story scenes, on a real screen.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { buildGame } from '../tools/build.mjs';
import { data } from '../src/data/index.js';
import { encounterById } from '../src/engine/encounters.js';

let browser;
let gameUrl;
before(async () => {
  const path = process.env.CHROME_PATH;
  browser = await chromium.launch(path ? { executablePath: path } : { channel: 'chrome' });
  gameUrl = pathToFileURL(await buildGame('beta')).href;
});
after(() => browser?.close());

const PHONE = { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true };
async function openPage(options = {}) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 }, reducedMotion: 'reduce', ...options });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.stack));
  return { page, errors };
}
const ready = (page) => page.waitForFunction(() => projectT.mode === 'move' && !projectT.view.gliding, null, { timeout: 20_000 });

// A battle with every ability unlocked in which `key` acts first; the enemies stand far away, one of them next to it.
async function stage(page, key, id = 's1-toys') {
  await page.evaluate(([hero, where]) => {
    const T = projectT;
    T.view.speed = 20;
    const p = T.createParty();
    Object.assign(p, { cp: 5, unlockAll: true });
    for (const k of Object.keys(T.data.units)) T.data.units[k].SPD = k === hero ? 130 : Math.min(T.data.units[k].SPD, 100);
    T.startBattle(where, p);
  }, [key, encounterById(data, id)]);
  await ready(page);
  await page.evaluate(() => {
    const { battle, view } = projectT;
    const put = (u, x, y) => { Object.assign(u, { x, y }); Object.assign(view.units[u.id], { x, y }); };
    const me = battle.active;
    battle.units.forEach((u, i) => put(u, 2 + i * 1.4, 10.8));
    put(me, 12.2, 6.3);
    put(battle.units.find((u) => u.side === 'enemy'), 13.6, 6.3);
    for (const u of battle.units) if (u !== me && u.side === 'hero') { u.hp = view.units[u.id].hp = Math.round(u.stats.HP * 0.4); }
    projectT.hud.menu(true);
  });
}
async function choose(page, id, touch) {
  const kind = data.abilities[id].kind;
  const name = data.abilities[id].name;
  if (touch) await page.tap(`#actions .${kind}`); else await page.keyboard.press({ magic: '2', skill: '3' }[kind]);
  const card = page.locator(`#actions button:is([aria-label^="${name},"],[aria-label*=": ${name},"])`);
  // The hand opens on the page it was left on, so go back to the first one.
  const back = page.locator('#actions .turn:not(:disabled)').first();
  while (await page.locator('#actions .turn').count() && await page.locator('#actions .turn').first().isEnabled()) await (touch ? back.tap() : page.keyboard.press('ArrowLeft'));
  for (let i = 0; i < 4 && !(await card.count()); i++) await (touch ? page.tap('#actions .turn:last-child') : page.keyboard.press('ArrowRight'));
  await (touch ? card.tap() : card.click());
  await page.waitForFunction(() => projectT.mode === 'aim' && !projectT.view.gliding);
}

const GROUND = { blink: [10.8, 7.2], raise_wall: [12, 3.4] };
const JOBS = [['melee', 'riposte'], ['melee', 'dash_cut'], ['shouta', 'swap'], ['shouta', 'jolt'], ['shouta', 'second_chance'], ['shouta', 'mend_circle'], ['nana', 'overload'], ['nana', 'blink'], ['nana', 'time_bomb'], ['nana', 'nova'], ['tank', 'taunt'], ['tank', 'raise_wall'], ['tank', 'guardian_light'], ['tank', 'standstill'], ['melee', 'star_fall']];
for (const touch of [false, true]) {
  test(`every new ability works on the screen, ${touch ? 'by touch on a phone' : 'with mouse and keyboard'}`, { timeout: 180_000 }, async () => {
    const { page, errors } = await openPage(touch ? PHONE : {});
    await page.goto(gameUrl);
    for (const [key, id] of JOBS) {
      await stage(page, key);
      if (id === 'second_chance') await page.evaluate(() => { const { battle, view } = projectT; const u = battle.units.find((x) => x.side === 'hero' && x !== battle.active); u.hp = view.units[u.id].hp = 0; Object.assign(u, { x: 11, y: 4.4 }); Object.assign(view.units[u.id], { x: 11, y: 4.4 }); });
      if (id === 'swap' || id === 'mend_circle') await page.evaluate(() => { const { battle, view } = projectT; const u = battle.units.find((x) => x.side === 'hero' && x !== battle.active); Object.assign(u, { x: 11, y: 4.4 }); Object.assign(view.units[u.id], { x: 11, y: 4.4 }); });
      await choose(page, id, touch);
      if (GROUND[id]) {
        const p = await page.evaluate(([x, y]) => projectT.view.toClient({ x, y }), GROUND[id]);
        if (touch) await page.touchscreen.tap(p.x, p.y); else await page.mouse.move(p.x, p.y);
      }
      const before = await page.evaluate(() => ({ turns: projectT.battle.turns, cp: projectT.battle.cp, mp: projectT.battle.active.mp }));
      await page.evaluate(() => { const b = projectT.battle; const act = b.act; b.act = function (...a) { const out = act.apply(this, a); projectT.done ??= []; projectT.done.push(this.lastAbility); return out; }; });
      if (touch) await page.tap('#btns button:last-child, #bar button:last-child'); else await page.keyboard.press('Enter');
      await page.waitForFunction((n) => projectT.battle.turns > n || projectT.battle.result, before.turns, { timeout: 8000 }).catch(() => assert.fail(`${id}: the turn did not end`));
      assert.equal(await page.evaluate(() => projectT.done.shift()), id);
      await page.evaluate(() => { projectT.done = []; });
      await page.waitForFunction(() => ['move', 'panel'].includes(projectT.mode), null, { timeout: 20_000 });
    }
    assert.deepEqual(errors, []);
    await page.close();
  });
}

// The story on its own page, with the styles of the game.
async function storyPage(options) {
  const { page, errors } = await openPage(options);
  const { outputFiles } = await build({ stdin: { contents: "export * from './src/story/index.js'; export { NAMES } from './src/story/pictures.js'; export { default as story } from './src/story/story.json';", resolveDir: '.' }, bundle: true, write: false, format: 'iife', globalName: 'S' });
  const css = `${await readFile('src/ui/style.css', 'utf8')}${await readFile('src/story/story.css', 'utf8')}`;
  await page.setContent(`<!DOCTYPE html><style>${css}</style><body><button id="behind">Behind</button></body>`);
  await page.addScriptTag({ content: outputFiles[0].text });
  await page.evaluate(() => { window.s = S.createStory(); window.go = (call) => { window.out = 'open'; call().then((v) => (window.out = v ?? 'closed')); }; });
  return { page, errors };
}
const out = (page) => page.evaluate(() => window.out);
const calm = (page) => page.waitForTimeout(300);

test('story pictures: every scene names a picture that exists', async () => {
  const { page, errors } = await storyPage();
  const missing = await page.evaluate(() => {
    const want = ['room'];
    for (const x of S.story.scenes) {
      if (x.kind === 'comic') want.push(...x.panels.map((_, i) => `${x.id}-${i + 1}`));
      if (['ending', 'memory'].includes(x.kind) || /^lost-\d$/.test(x.id)) want.push(x.id);
    }
    return want.filter((n) => !S.NAMES.includes(n) || !S.picture(n).includes('<svg'));
  });
  assert.deepEqual(missing, []);
  assert.match(await page.evaluate(() => S.picture('not-there')), /<svg/, 'an unknown name gives an empty picture');
  assert.deepEqual(errors, []);
  await page.close();
});

test('story scenes: read by click and by key, skip, the game behind takes no input, and Enter never picks a choice', async () => {
  const { page, errors } = await storyPage();
  await page.evaluate(() => { window.keys = 0; addEventListener('keydown', () => window.keys++); go(() => s.watch('opening')); });
  await calm(page);
  assert.equal(await page.evaluate(() => document.getElementById('behind').inert), true);
  const lines = await page.evaluate(() => S.story.lines.filter((l) => l.scene === 'opening' && l.version !== 'friendly').length);
  for (let i = 0; i < lines; i++) {
    assert.equal(await out(page), 'open');
    assert.equal(await page.locator('.st-spot').count(), i + 1);
    if (i % 2) await page.keyboard.press('Enter'); else await page.mouse.click(300, 300);
  }
  assert.equal(await out(page), 'closed');
  assert.equal(await page.evaluate(() => window.keys), 0, 'no key reached the game');
  assert.equal(await page.evaluate(() => document.getElementById('behind').inert), false);
  await page.evaluate(() => go(() => s.watch('after-stage-1')));
  await calm(page);
  await page.keyboard.press('Escape');
  assert.equal(await out(page), 'closed', 'Escape skips');
  await page.evaluate(() => go(() => s.event('quiz')));
  await calm(page);
  for (let i = 0; i < 9; i++) await page.keyboard.press('Enter');
  assert.equal(await page.locator('.st-choices button').count(), 2);
  assert.equal(await out(page), 'open');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  assert.equal(await out(page), 2);
  await page.evaluate(() => go(() => s.event('quiz', [{ gain: 'One gem' }, { disabled: true }])));
  await calm(page);
  await page.click('[data-act=skip]');
  assert.match(await page.textContent('.st-choices'), /One gem/);
  await page.keyboard.press('2');
  assert.equal(await out(page), 'open', 'a choice that is off cannot be picked');
  await page.click('[data-pick="0"]');
  assert.equal(await out(page), 1);
  assert.deepEqual(errors, []);
  await page.close();
});

test('story scenes fit: no text is cut off or outside the screen, on a computer and on a small phone', { timeout: 180_000 }, async () => {
  const bad = await Promise.all([{}, { viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true }].map(async (options) => {
    const { page, errors } = await storyPage(options);
    const found = await page.evaluate(async () => {
      const wrong = new Set();
      const look = (id) => {
        for (const el of document.querySelectorAll('.st-spot,.st-box,.st-choices button,.st-foot button')) {
          const r = el.getBoundingClientRect();
          if (!r.width) continue;
          if (r.left < 0 || r.top < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5 || el.scrollWidth > el.clientWidth + 1) wrong.add(`${id}: ${el.textContent.slice(0, 40)}`);
        }
        for (const el of document.querySelectorAll('.st-texts')) if (el.offsetParent && el.scrollHeight > el.clientHeight + 1) wrong.add(`${id}: the texts of a panel do not fit`);
        // Two texts of a talk never lie on top of each other.
        const box = document.querySelector('.st-box')?.getBoundingClientRect();
        for (const el of document.querySelectorAll('.st-choices button')) if (el.getBoundingClientRect().bottom > box.top) wrong.add(`${id}: a choice covers the text`);
      };
      const now = performance.now.bind(performance);
      let skew = 0;
      performance.now = () => now() + (skew += 300); // no waiting between presses
      const step = () => dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true }));
      async function walk(id, call) {
        let open = true;
        call().then(() => (open = false));
        for (let i = 0; i < 40 && open; i++) {
          await new Promise((r) => setTimeout(r));
          if (!document.querySelector('.story')) continue;
          look(id);
          const pick = document.querySelector('[data-pick]');
          if (pick) pick.click(); else step();
        }
        if (open) wrong.add(`${id}: did not end`);
      }
      for (const good of [false, true]) {
        const t = () => S.createStory({ facts: { good, wins: 1 } });
        for (const x of S.story.scenes) {
          if (x.kind === 'comic') await walk(x.id, () => t().watch(x.id));
          if (x.kind === 'event') { await walk(x.id, () => t().event(x.id)); for (const n of [1, 2]) await walk(x.id, () => t().eventResult(x.id, n, true)); }
        }
        for (const n of [1, 2, 3]) { await walk(`boss ${n}`, () => t().beforeBoss(n)); await walk(`start ${n}`, () => t().stageStart(n)); }
        const all = S.createStory({ facts: { good, wins: 1 } });
        for (let i = 0; i < 6; i++) { await walk('run', () => all.runStart()); await walk('camp', () => all.camp(2)); await walk('camp', () => all.camp(3)); await walk('lost', () => all.runLost(1)); }
        for (let i = 0; i < 12; i++) for (const n of [1, 2, 3]) await walk('talk', () => all.betweenBattles(n));
        await walk('won', () => all.runWon());
        await walk('won', () => t().runWon());
      }
      return [...wrong];
    });
    assert.deepEqual(errors, []);
    await page.close();
    return found;
  }));
  assert.deepEqual(bad, [[], []]);
});
