// The story: which scenes play when, what is remembered, and that every scene can be reached.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStory, linesOf, newFacts, sceneOf } from '../src/story/story.js';
import story from '../src/story/story.json' with { type: 'json' };

const idOf = (lines) => lines[0].scene;
// A player that writes down what it was asked to show and picks the given choices.
function watch(facts, picks = []) {
  const shown = [];
  const saves = [];
  const player = {
    scene: async ({ lines, picture }) => void shown.push({ id: idOf(lines), lines, picture }),
    comic: async ({ panels }) => void shown.push({ id: idOf(panels[0].lines), lines: panels.flatMap((p) => p.lines), comic: true }),
    choose: async ({ lines }) => { shown.push({ id: idOf(lines), lines }); return picks.shift() ?? 0; },
  };
  const s = createStory({ facts, save: (f) => saves.push(structuredClone(f)), player });
  const take = () => shown.splice(0).map((x) => x.id);
  return { s, shown, saves, take };
}

test('the first run: opening, greeting, a memory once per run, and the first win leads to "Home?"', async () => {
  const { s, take, shown, saves } = watch();
  assert.equal(s.menuState().id, 'menu-new');
  await s.runStart();
  assert.deepEqual(take(), ['opening', 'greeting-first']);
  await s.stageStart(1); await s.beforeBoss(1); await s.stageEnd(1);
  assert.deepEqual(take(), ['stage-1-start', 'stage-1-boss', 'after-stage-1']);
  await s.camp(2);
  assert.equal(shown[0].picture, 'memory-1', 'a memory is a picture scene');
  await s.camp(2); await s.camp(3);
  const [memory, second, third] = take();
  assert.equal(memory, 'memory-1');
  assert.match(second, /^talk-camp/); assert.match(third, /^talk-camp/); assert.notEqual(second, third);
  await s.beforeBoss(3); await s.stageEnd(3);
  assert.deepEqual(take(), ['truth']);
  assert.equal(await s.runWon(), 'home');
  assert.deepEqual(take(), ['home', 'home']);
  assert.equal(s.menuState().id, 'menu-home');
  assert.deepEqual(saves.at(-1), s.facts, 'everything is saved');
  // The next run: the comic is skipped, and the last memory comes now.
  await s.runStart(); await s.camp(2);
  assert.deepEqual(take(), ['greeting-after-home', 'memory-5']);
  await s.runStart(); await s.camp(2);
  assert.equal(take()[1], 'memory-2', 'then those that were left out');
});

test('losing: three pictures, then short lines, and a win starts the count again', async () => {
  const { s, take, shown } = watch();
  for (const [stage, id, menu] of [[1, 'lost-1', 'menu-lost-1'], [2, 'lost-2', 'menu-lost-2'], [3, 'lost-3', 'menu-lost-3'], [1, 'lost-more', 'menu-lost-3'], [1, 'lost-more', 'menu-lost-3']]) {
    await s.runStart(); take();
    await s.runLost(stage);
    if (id === 'lost-more') { assert.equal(shown[0].picture, 'lost-3'); assert.equal(shown[0].lines.length, 1); }
    assert.deepEqual(take(), [id]);
    assert.equal(s.menuState().id, menu);
    await s.runStart();
    assert.deepEqual(take(), [`greeting-lost-stage-${stage}`]);
  }
  await s.runWon();
  await s.runLost(1);
  assert.equal(s.menuState().id, 'menu-lost-1');
});

test('"One more round", then "Good game": from then on the friendly version, and the story can start again', async () => {
  const { s, take, shown } = watch(newFacts({ runs: 4, wins: 1, last: 'home', seen: ['opening:cursed'] }), [0, 1]);
  assert.equal(await s.runWon(), 'round');
  assert.deepEqual(take(), ['final-choice', 'round', 'round']);
  assert.equal(s.menuState().id, 'menu-round');
  assert.equal(s.menuState().restart, null);
  assert.equal(await s.runWon(), 'good');
  assert.ok(shown.at(-1).lines.every((l) => l.version !== 'friendly'), 'the ending itself still has the words of the cursed story');
  take();
  assert.equal(s.version, 'friendly');
  await s.runStart();
  assert.equal(shown[0].id, 'opening', 'the comics play once more, with friendly words');
  assert.ok(shown[0].lines.every((l) => l.version !== 'cursed'));
  assert.deepEqual(take(), ['opening', 'greeting-friendly-won']);
  for (const id of ['lost-1', 'lost-2', 'lost-3', 'lost-1']) { await s.runLost(2); assert.deepEqual(take(), [id]); assert.equal(s.menuState().id, 'menu-good'); }
  await s.runStart();
  assert.deepEqual(take(), ['greeting-friendly-lost']);
  assert.equal(await s.runWon(), 'good');
  assert.deepEqual(take(), ['good'], 'no choice any more');
  assert.equal(s.menuState().restart.button, 'Story from the start');
  s.restart();
  assert.deepEqual([s.version, s.menuState().id, s.facts.memories.length], ['cursed', 'menu-new', 0]);
  await s.runStart();
  assert.deepEqual(take(), ['opening', 'greeting-restart']);
});

test('comics can be watched again, and memories are not in that list', async () => {
  const { s, take } = watch();
  assert.deepEqual(s.comics().map((c) => c.seen), [false, false, false]);
  await s.stageEnd(1); await s.stageEnd(1);
  assert.deepEqual(take(), ['after-stage-1']);
  assert.deepEqual(s.comics().map((c) => c.seen), [false, true, false]);
  await s.watch('after-stage-1');
  assert.deepEqual(take(), ['after-stage-1']);
  assert.ok(s.comics().every((c) => sceneOf(c.id).kind === 'comic'));
});

test('events: the answer is 1 or 2, and a bad result has its own words where there are any', async () => {
  for (const { id, choices } of story.scenes.filter((x) => x.kind === 'event')) {
    assert.equal(choices.length, 2);
    for (const pick of [0, 1]) {
      const { s, shown } = watch(null, [pick]);
      assert.equal(await s.event(id.replace('event-', '')), pick + 1);
      for (const bad of [false, true]) {
        await s.eventResult(id, pick + 1, bad);
        const own = bad && linesOf(id, `choice-${pick + 1}-bad`).length;
        assert.deepEqual([...new Set(shown.at(-1).lines.map((l) => l.part))], [`choice-${pick + 1}${own ? '-bad' : ''}`]);
      }
    }
  }
});

test('saved facts of an older or unknown shape do not stop the game, and without a player nothing is shown', async () => {
  const s = createStory({ facts: { losses: 2, last: 'lost' } });
  assert.equal(s.menuState().id, 'menu-lost-2');
  await s.runStart(); await s.camp(2); await s.betweenBattles(3);
  assert.equal(await s.event('candy'), 1);
  assert.equal(await s.runWon(), 'home');
});

test('every line of the story is reached over many runs', async () => {
  const seen = new Set();
  const { s, shown } = watch(null, []);
  const note = () => shown.splice(0).forEach((x) => x.lines.forEach((l) => seen.add(l.id)));
  const menu = () => { const { id } = s.menuState(); linesOf(id, '', s.version).forEach((l) => seen.add(l.id)); };
  // One run up to and including `stage`; `won`: the ending to choose.
  async function run(stage, won) {
    menu();
    await s.runStart();
    for (let n = 1; n <= stage; n++) {
      await s.stageStart(n);
      for (let i = 0; i < 4; i++) await s.betweenBattles(n);
      if (n > 1) { await s.camp(n); await s.camp(n); }
      await s.beforeBoss(n);
      if (n < stage || won) await s.stageEnd(n);
    }
    if (won) assert.equal(await runWon(won), won); else await s.runLost(stage);
    note(); menu();
  }
  const picks = { round: 0, good: 1 };
  async function runWon(ending) {
    const other = createStory({ facts: s.facts, player: { scene: async (x) => void shown.push(x), comic: async () => {}, choose: async (x) => { shown.push(x); return picks[ending]; } } });
    const id = await other.runWon();
    for (const key of Object.keys(other.facts)) s.facts[key] = other.facts[key];
    return id;
  }
  for (const stage of [1, 2, 3, 1, 2, 3]) await run(stage);
  await run(3, 'home'); await run(3); await run(3, 'round'); await run(3); await run(3, 'good');
  for (let i = 0; i < 8; i++) await run(3, i % 3 ? null : 'good');
  for (const { id } of story.scenes.filter((x) => x.kind === 'event')) for (const n of [1, 2]) for (const bad of [false, true]) { await s.event(id); await s.eventResult(id, n, bad); }
  s.restart(); await s.runStart();
  note();
  assert.deepEqual(story.lines.filter((l) => !seen.has(l.id)).map((l) => l.id), []);
});
