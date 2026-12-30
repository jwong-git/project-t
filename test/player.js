// How the tests play the game on a real page: by mouse, by touch and by keyboard.
import assert from 'node:assert/strict';

// The camera glides at the start of a turn and after a choice, so places on the screen are only right once it is still.
export const ready = (page) => page.waitForFunction(() => (projectT.mode === 'move' && !projectT.view.gliding && !projectT.waitedJustNow) || projectT.mode === 'panel', null, { timeout: 20_000 });
export const still = (page) => page.waitForFunction(() => !projectT.view.gliding);
// Chooses Move, which shows the whole field and lets the ground be pressed.
export async function startWalk(page) {
  await page.keyboard.press('m');
  await still(page);
}
export async function wholeField(page) {
  await page.keyboard.press('6');
  await still(page);
}
// Straight into a battle, without a run around it.
export async function enter(page) {
  await page.evaluate(() => void projectT.startBattle(0));
}
// Ends all story scenes that are open or about to open.
export async function skipStory(page) {
  for (let quiet = 0; quiet < 3; ) {
    // On the map the pieces walk to a stop before its story begins.
    if (await page.evaluate(() => Boolean(globalThis.projectT?.flow.screens.walking))) quiet = 0;
    else if (await page.locator('.story').count()) {
      quiet = 0;
      if (await page.locator('.st-choices button').count()) return;
      await page.keyboard.press('Escape');
    } else quiet++;
    await page.waitForTimeout(40);
  }
}
export const modeOf = (page) => page.evaluate(() => projectT.mode);
export const visiblePanel = (page) => page.evaluate(() => document.querySelector('.panel:not([hidden])')?.dataset.panel ?? null);
export async function clickAt(page, point) {
  await still(page);
  const p = await page.evaluate((w) => projectT.view.toClient(w), point);
  await page.mouse.move(p.x, p.y);
  await page.mouse.click(p.x, p.y);
}

// Picks an ability by key or by tap, through the second hand if its kind has several.
export async function chooseAbility(page, id, touch) {
  const way = () => page.evaluate((wanted) => {
    const { battle, hud } = projectT;
    const ability = battle.active.abilities.find((a) => a.id === wanted);
    const { list, page: at, pages } = hud.deck ? hud.deckPage() : {};
    return { kind: ['attack', 'magic', 'skill', 'ult'].indexOf(ability.kind) + 1, deck: hud.deck, card: (list ?? []).findIndex((a) => a.id === wanted) + 1, first: at === 0, last: at + 1 === pages };
  }, id);
  const press = (key, selector) => (touch ? page.tap(selector) : page.keyboard.press(key));
  let at = await way();
  await press(String(at.kind), `#actions button:nth-child(${at.kind})`);
  await still(page);
  at = await way();
  if (!at.deck) return;
  // The hand opens on the page it was left on.
  while (!at.card && !at.first) {
    await press('ArrowLeft', '#actions .turn:not(:disabled)');
    at = await way();
  }
  for (; !at.card; at = await way()) {
    assert.ok(!at.last, `${id} is in the hand`);
    await press('ArrowRight', '#actions .turn:last-child');
  }
  await press(String(at.card), `#actions button:nth-child(${at.card + 1})`);
}

// Plays one hero turn with the mouse and keyboard, or by touch only, following the AI's advice.
// Returns the walks and attacks that did not go through.
export async function playTurn(page, touch) {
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
    const spot = await page.evaluate(([p, slack]) => {
      const { battle, view } = projectT;
      const unit = battle.active;
      const ability = unit.abilities.find((a) => a.id === p.abilityId);
      const goal = battle.units[p.goal];
      const reach = battle.reach();
      const end = p.path.points.at(-1);
      const works = ([dx, dy], at) => !goal || goal === unit || battle.aimPoint({ ...unit, x: at.x + dx, y: at.y + dy }, ability, goal);
      const open = (at) => {
        const { x, y } = view.toClient(at);
        return !battle.alive('enemy').some((u) => view.isDrawnAt(u, x, y) || view.distanceTo(u, x, y) <= slack) && view.peekAt(x, y) === undefined;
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
    }, [plan, touch ? 0.46 : 0.05]); // a finger is not exact to the pixel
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

