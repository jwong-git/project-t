// The story: which scene plays when, what the player has seen, and what the main menu shows. The words are in story.json.
import story from './story.json' with { type: 'json' };

const FRESH = { runs: 0, wins: 0, losses: 0, last: 'new', lastStage: 1, good: false, restarted: false, friendlyLost: 0, seen: [], memories: [], talks: [], camped: false };
export const newFacts = (more = {}) => ({ ...structuredClone(FRESH), ...more });

export const sceneOf = (id) => {
  const scene = story.scenes.find((s) => s.id === id);
  if (!scene) throw new Error(`Unknown scene: ${id}`);
  return scene;
};
export const scenesOf = (kind) => story.scenes.filter((s) => s.kind === kind);
export const linesOf = (id, part = '', version = 'cursed') => story.lines
  .filter((l) => l.scene === id && (l.part || '') === part && (l.version === version || l.version === 'both'))
  .sort((a, b) => a.order - b.order);

const MENU_PICTURE = { new: 'room', home: 'room', round: 'round', good: 'good' };

// `facts`: what an earlier visit saved, or nothing. `save(facts)` is called after every change.
// `player` shows the scenes (player.js). Without one nothing is shown and the first choice is picked, for automatic runs.
export function createStory({ facts: saved, save = () => {}, player = null } = {}) {
  let facts = newFacts(saved ?? {});
  const change = (more) => { facts = { ...facts, ...more }; save(facts); };
  const version = () => (facts.good ? 'friendly' : 'cursed');
  const add = (key, id) => change({ [key]: [...facts[key].filter((x) => x !== id), id] });

  const show = (lines, more = {}) => (player && lines.length ? player.scene({ lines, ...more }) : Promise.resolve());
  const ask = (id, more) => (player ? player.choose({ lines: linesOf(id, '', version()), choices: sceneOf(id).choices, ...more }) : Promise.resolve(0));

  // Comics play by themselves only once in each version. From the Comics list they can be watched again.
  const seenAs = (id) => `${id}:${version()}`;
  async function comic(id, again = false) {
    if (!again && facts.seen.includes(seenAs(id))) return;
    const panels = sceneOf(id).panels.map((p, i) => ({ picture: `${id}-${i + 1}`, alt: p.picture, lines: linesOf(id, p.part, version()) }));
    if (player) await player.comic({ panels });
    if (!again) add('seen', seenAs(id));
  }

  // Talks: those made for this stage first, then those for any stage. When all were heard, the one heard longest ago.
  async function talk(kind, stage) {
    const fits = scenesOf(kind).filter((s) => ['both', version()].includes(s.version) && ['any', String(stage)].includes(s.stage));
    if (!fits.length) return;
    fits.sort((a, b) => (a.stage === 'any') - (b.stage === 'any'));
    const heard = (s) => facts.talks.indexOf(s.id); // -1: never
    const next = fits.reduce((best, s) => (heard(s) < heard(best) ? s : best));
    add('talks', next.id);
    await show(linesOf(next.id, '', version()));
  }

  function nextMemory() {
    const left = scenesOf('memory').map((s) => s.id).filter((id) => !facts.memories.includes(id));
    // The last one tells of Nana alone. It comes in the run after the first win, never before.
    if (facts.wins > 0 && left.includes('memory-5')) return 'memory-5';
    return left.find((id) => id !== 'memory-5');
  }

  async function ending(id, was = version()) {
    await show(linesOf(id, 'before', was));
    await show(linesOf(id, 'picture', was), { picture: id, alt: sceneOf(id).picture, title: sceneOf(id).title });
  }

  const eventId = (id) => (id.startsWith('event-') ? id : `event-${id}`);

  return {
    get facts() { return facts; },
    get version() { return version(); },

    async runStart() {
      const { runs, last, lastStage, restarted, good } = facts;
      await comic('opening');
      const greeting = restarted ? 'restart' : good ? (last === 'lost' ? 'friendly-lost' : 'friendly-won') : !runs ? 'first' : last === 'lost' ? `lost-stage-${lastStage}` : last === 'new' ? 'first' : `after-${last}`;
      change({ runs: runs + 1, restarted: false, camped: false });
      await show(linesOf(`greeting-${greeting}`, '', version()));
    },
    stageStart: (stage) => show(linesOf(`stage-${stage}-start`, '', version())),
    beforeBoss: (stage) => show(linesOf(stage === 3 ? 'truth' : `stage-${stage}-boss`, '', version())),
    betweenBattles: (stage) => talk('battle-talk', stage),
    // One memory per run, at the first camp of stage 2.
    async camp(stage) {
      const memory = stage === 2 && !facts.camped && nextMemory();
      if (!memory) return talk('camp-talk', stage);
      await show(linesOf(memory, '', version()), { picture: memory, alt: sceneOf(memory).picture, title: sceneOf(memory).title });
      change({ camped: true, memories: [...facts.memories, memory] });
    },
    // The opening text and the two choices: 1 or 2. `labels`: [{ gain, risk, disabled }, ...] with the real numbers of the run.
    async event(id, labels = []) {
      const scene = sceneOf(eventId(id));
      return 1 + await ask(scene.id, { title: scene.title, choices: scene.choices.map((c, i) => ({ ...c, ...labels[i] })) });
    },
    eventResult(id, choice, bad = false) {
      const part = `choice-${choice}`;
      const worse = bad ? linesOf(eventId(id), `${part}-bad`, version()) : [];
      return show(worse.length ? worse : linesOf(eventId(id), part, version()));
    },
    stageEnd: (stage) => (stage < 3 ? comic(`after-stage-${stage}`) : Promise.resolve()),

    async runLost(stage) {
      if (facts.good) {
        const id = `lost-${1 + (facts.friendlyLost % 3)}`;
        change({ friendlyLost: facts.friendlyLost + 1, last: 'lost', lastStage: stage });
        return show(linesOf(id, '', 'friendly'), { picture: id, alt: sceneOf(id).picture });
      }
      change({ losses: facts.losses + 1, last: 'lost', lastStage: stage });
      const id = `lost-${Math.min(3, facts.losses)}`;
      const more = linesOf('lost-more');
      return show(facts.losses > 3 ? [more[(facts.losses - 4) % more.length]] : linesOf(id), { picture: id, alt: sceneOf(id).picture });
    },
    // Resolves to the ending: 'home', 'round' or 'good'.
    // `ending`: what `chosen` was called with, if the page was closed while the ending played. Then only that ending plays again.
    async runWon({ ending: again, chosen = () => {} } = {}) {
      if (again) {
        await ending(again.id, again.version);
        return again.id;
      }
      let id = 'home';
      if (facts.good) id = 'good';
      else if (facts.wins) id = sceneOf('final-choice').choices[await ask('final-choice', { picture: 'lost-3', big: true })].ending;
      // The ending plays in the version the run was in; the friendly version begins after it.
      chosen({ id, version: version() });
      const playing = ending(id);
      change({ wins: facts.wins + 1, losses: 0, last: id, good: facts.good || id === 'good' });
      await playing;
      return id;
    },

    // What the main menu shows. `restart`: the texts of the extra button after "Good game", or null.
    menuState() {
      const n = Math.min(3, facts.losses);
      const state = facts.good ? 'good' : facts.last === 'lost' ? `lost-${n}` : facts.last;
      const { id, button } = sceneOf(`menu-${state}`);
      const again = sceneOf('menu-restart');
      return {
        id, button, picture: MENU_PICTURE[state] ?? state, line: linesOf(id, '', version())[0].text,
        restart: facts.good ? { button: again.button, confirm: again.confirm, yes: again.yes, no: again.no } : null,
      };
    },
    // "Story from the start": the cursed story again. Skill tree and EXP are kept elsewhere.
    restart() { change(newFacts({ restarted: true })); },
    // For the Comics list: memories are not in it (they play only during a run).
    comics: () => scenesOf('comic').map(({ id, title, when }) => ({ id, title: title ?? when, seen: facts.seen.includes(seenAs(id)) })),
    watch: (id) => comic(id, true),
  };
}
