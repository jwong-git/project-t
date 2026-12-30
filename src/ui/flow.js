// Leads through the game: main menu, the stops of a run, battles, the story between them, and saving after each step.
import { createStory, picture } from '../story/index.js';
import { replay, stamp } from '../engine/replay.js';
import { Run } from '../run/run.js';
import { addExp, buy, expOf } from '../run/tree.js';
import { Save } from '../run/save.js';
import { GemScreen } from './gemscreen.js';
import { gemLabel, gemName, lineOf } from './gemview.js';
import { RunScreens, STOP } from './runscreens.js';

const percent = (n) => `${n}%`;

// What an event choice does, in words, from its numbers.
function gainOf(data, plan) {
  const who = plan.who && data.units[plan.who].name;
  const out = [];
  if (plan.gems) out.push(plan.gems.length === 1 ? 'a gem' : `${plan.gems.length} gems`);
  if (plan.greater) out.push('a Greater gem');
  if (plan.coins) out.push(`${plan.coins} coins`);
  if (plan.heal) out.push(`${plan.heal}% HP for everyone`);
  if (plan.boost) out.push(...Object.entries(plan.boost).filter(([, v]) => v > 0).map(([stat, v]) => `${who} ${stat} +${v}% in the next battle`));
  return out;
}
function riskOf(data, plan) {
  const who = plan.who && data.units[plan.who].name;
  const out = [];
  if (plan.price) out.push(`costs ${plan.price} coins`);
  if (plan.hurt) out.push(`${who ?? 'everyone'} loses ${plan.hurt}% HP`);
  if (plan.stronger) out.push(`the next enemies are ${plan.stronger}% stronger`);
  if (plan.late) out.push(`${who} acts later in the next battle`);
  if (plan.boost) out.push(...Object.entries(plan.boost).filter(([, v]) => v < 0).map(([stat, v]) => `${who} ${stat} −${-v}% in the next battle`));
  if (plan.bad) out.push(`${percent(100 - plan.chance)} chance: ${riskOf(data, plan.bad).join(', ')}`);
  return out;
}
export const labelsOf = (data, id, coins) => ['1', '2'].map((n) => {
  const plan = data.run.events[id][n];
  return { gain: gainOf(data, plan).join(', ') || 'nothing', risk: riskOf(data, plan).join(', '), disabled: coins < (plan.price ?? 0) };
});

export class Flow {
  // `battle(battle)` starts a battle on the field. `panel(name)` shows a panel or, with null, the field.
  constructor(data, { battle, panel, guard }) {
    Object.assign(this, { data, battle, panel });
    this.save = new Save({ newer: () => location.reload() });
    this.run = null;
    this.busy = false;
    const { progress } = this.save;
    this.story = createStory({ facts: progress.story, save: (story) => this.save.write({ progress: { ...this.save.progress, story } }) });
    this.screens = new RunScreens(document.getElementById('run'), data, guard((what, info) => this.#act(what, info)));
    this.gems = new GemScreen(document.getElementById('gems'), data, { done: guard(() => this.#back()), changed: guard(() => this.#store()) });
    this.#open();
  }

  // The saved run, if there is one that can still be opened.
  #open() {
    const { run, progress } = this.save;
    try {
      this.run = run && Run.open(this.data, progress, run);
    } catch {
      this.run = null;
      this.save.write({ run: null });
    }
  }

  #store(progress = this.save.progress) {
    this.save.write({ progress, run: this.run?.save() ?? null });
  }

  #show(name, info = {}) {
    this.panel('run');
    this.screens.show(name, { run: this.run, channel: __CHANNEL__, ...info });
  }

  menu() {
    this.#show('menu', { story: this.story, progress: this.save.progress, works: this.save.works, picture });
  }

  #map(note = '', asking = null) {
    this.#store();
    this.#show('map', { note, asking });
  }

  // Closes Controls: back to the map if the player came from there.
  closeSettings() {
    if (this.fromMap) this.#map();
    else this.menu();
  }

  openGems(back = () => this.#map()) {
    this.after = back;
    this.gems.open(this.run.data, this.run.state.party, { back: { shop: 'Back to the shop', forge: 'Back to the forge' }[this.run.state.stop?.kind] ?? 'Back to the map' });
    this.panel('gems');
    this.gems.focus();
  }

  #back() {
    this.#store();
    this.after();
  }

  // ---- A run ----

  begin(seed) {
    this.run = new Run(this.data, this.save.progress, { seed });
    this.#store();
  }

  async #new() {
    this.begin(Math.floor(Math.random() * 2 ** 32));
    await this.story.runStart();
    await this.story.stageStart(1);
    this.#map(`Place your ${this.run.state.party.bag.length} gems, then pick a space.`, this.save.progress.runs ? null : 'how');
  }

  // Goes on where the run stands.
  async #resume() {
    const { over, stop } = this.run.state;
    if (over === 'won') return this.#won();
    if (stop) return this.#atStop(true);
    this.#map();
  }

  async #atStop(again = false) {
    const { run } = this;
    const { stop, stage } = run.state;
    if (stop.encounter) {
      if (stop.kind === 'boss' && !again) await this.story.beforeBoss(stage);
      this.panel(null);
      return this.battle(this.#reopened(), { stage, kind: STOP[stop.kind] });
    }
    if (stop.kind === 'shop' || stop.kind === 'forge') return this.#show(stop.kind);
    // The talks of camps and events lie over the map.
    if (this.screens.name !== 'map') this.#show('map', { note: ' ' });
    if (stop.kind === 'camp') {
      const fresh = run.rest();
      this.#store();
      if (fresh) await this.story.camp(stage);
      run.leave();
      return this.#map(`Everyone rested and got ${run.data.run.camp.percent}% HP and MP back.`);
    }
    if (!stop.chosen) {
      const n = await this.story.event(stop.event, labelsOf(run.data, stop.event, run.state.coins));
      stop.out = run.choose(run.canChoose(n) ? n : 2);
      this.#store();
      await this.story.eventResult(stop.event, stop.chosen, stop.bad);
    }
    const { out } = stop;
    const text = [...(out.heal ? [`Everyone got ${out.heal}% HP back.`] : []), ...riskOf(run.data, { ...out }).map((t) => `${t[0].toUpperCase()}${t.slice(1)}.`), ...(out.boost ? gainOf(run.data, { who: out.who, boost: out.boost }).map((t) => `${t}.`) : [])].join(' ');
    this.#show('found', { title: 'Event', text: text || (out.gems.length || out.coins ? 'Here is what you got.' : 'Nothing happened.'), gems: out.gems, coins: out.coins });
  }

  // The battle of this stop, as far as it was played. A list of actions that fits no more starts the battle again.
  #reopened() {
    const { run } = this;
    const { stop } = run.state;
    if (!stop.played) return run.battle();
    const battle = run.battle();
    if (replay(battle, stop.played)) return battle;
    delete stop.played;
    return run.battle();
  }

  // Called after each action of a hero, before anyone sees what came of it. Closing the page then changes nothing.
  keep(battle) {
    const stop = this.run?.state.stop;
    if (!stop?.encounter) return;
    stop.played = { log: [...battle.log], stamp: stamp(battle) };
    this.#store();
  }

  // Called when a battle has ended.
  async ended(battle) {
    const { run } = this;
    if (!run?.state.stop?.encounter) return this.menu(); // a battle of the tests, without a run
    const { stage, stop } = run.state;
    const { kind } = stop;
    const done = run.finish(battle);
    if (!done.won) return this.#lost(stage);
    if (run.state.over === 'won') return this.#won();
    this.#store();
    if (done.stageDone) {
      await this.story.stageEnd(stage);
      await this.story.stageStart(stage + 1);
    } else await this.story.betweenBattles(stage);
    this.#show('found', {
      title: done.stageDone ? `Stage ${stage} cleared` : `${STOP[kind]} won`,
      text: done.stageDone ? `Stage ${stage + 1} is next. HP and MP stay as they are.` : 'HP and MP stay as they are.',
      gems: done.gems, coins: done.coins,
    });
  }

  // The EXP is saved together with the end of the run, so opening the page again can neither lose nor double it. A run that was
  // given up pays only for its battles. The least that a run gives is for playing it to its end.
  #reward(won, given = false) {
    const { counts, stage, road } = this.run.state;
    const { progress } = this.save;
    const exp = expOf(this.data, counts, won, given ? 0 : undefined);
    const now = { ...addExp(this.data, progress, exp), runs: progress.runs + 1, wins: progress.wins + (won ? 1 : 0) };
    return { now, info: { won, given, stage, stops: road.length, exp, points: now.points - progress.points, counts } };
  }

  #end(info) {
    this.#show('end', { ...info, progress: this.save.progress, story: this.story, picture });
  }

  async #lost(stage, given = false) {
    const { now, info } = this.#reward(false, given);
    this.run = null;
    this.#store(now);
    await this.story.runLost(stage);
    this.#end(info);
  }

  // The run stays saved until the ending was seen, because the player still has a choice to make there.
  async #won() {
    const { state } = this.run;
    if (!state.paid) {
      const { now, info } = this.#reward(true);
      state.paid = info;
      this.#store(now);
      await this.story.stageEnd(3);
    }
    // The ending is written down before it plays: opening the page again shows the same one, not a new choice.
    await this.story.runWon({
      ending: state.ending,
      chosen: (ending) => {
        state.ending = ending;
        this.#store();
      },
    });
    this.run = null;
    this.#store();
    this.#end(state.paid);
  }

  // ---- Presses ----

  async #act(what, info) {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.#do(what, info);
    } finally {
      this.busy = false;
    }
  }

  async #do(what, info) {
    const { run, screens } = this;
    const changed = (note) => {
      this.#store();
      screens.picked = [];
      screens.line = null;
      screens.redraw(note);
    };
    if (what === 'new') return this.#new();
    if (what === 'fresh-yes') {
      if (run.state.over) return; // a won run was paid already, and its ending comes first
      this.save.write({ progress: this.#reward(false, true).now });
      return this.#new();
    }
    if (what === 'giveup') return this.#lost(run.state.stage, true);
    if (what === 'continue') return this.#resume();
    if (what === 'restart-yes') {
      this.story.restart();
      return this.menu();
    }
    if (what === 'menu') return this.menu();
    if (what === 'settings') {
      this.fromMap = screens.name === 'map';
      return this.panel('help');
    }
    if (what === 'watch') return this.story.watch(info.id);
    if (what === 'tree') {
      return this.#show('tree', { progress: this.save.progress });
    }
    if (what === 'tree-back') return this.menu();
    if (what === 'learn') {
      const progress = buy(this.data, this.save.progress, info.id);
      if (!progress) return;
      this.save.write({ progress });
      screens.info.progress = progress;
      screens.redraw();
      return screens.pop(info.id);
    }
    if (what === 'go') {
      if (!run.enter(Number(info.i))) return;
      this.#store();
      return this.#atStop();
    }
    if (what === 'gems') {
      const { name, info: shown } = screens;
      const kind = run.state.stop?.kind;
      return this.openGems(kind === 'shop' || kind === 'forge' ? () => this.#show(name, shown) : () => (run.leave(), this.#map()));
    }
    if (what === 'leave') {
      run.leave();
      return this.#map();
    }
    const short = (price) => screens.redraw(`You need ${price - run.state.coins} more coins.`);
    if (what === 'rest') return run.buyRest() ? changed('Everyone got HP and MP back.') : short(run.restPrice);
    if (what === 'buy') {
      const gem = run.buyGem(Number(info.i));
      return gem ? changed(`${gemName(this.data, gem)} is in your bag.`) : short(run.state.stop.shelf[info.i].price);
    }
    if (what === 'reroll') return run.reroll() && changed('New gems on the shelf.');
    if (what === 'combine') {
      const lost = run.state.party.bag.find((g) => g.id === screens.picked[1]);
      const out = run.combine(...screens.picked);
      if (out) changed(out.broke ? `The anvil broke. ${gemName(this.data, lost)} is lost, and this forge is closed.` : `You made ${gemLabel(this.data, out.gem)}.`);
      return;
    }
    if (what === 'reforge') {
      const [id] = screens.picked;
      const old = run.state.party.bag.find((g) => g.id === id);
      const out = run.reforge(id, screens.line);
      if (out) changed(out.broke ? 'The anvil broke. Your gem is safe, and this forge is closed.' : `${lineOf(old.stats[screens.line])} was drawn again: ${gemLabel(this.data, out.gem)}.`);
      return;
    }
    if (what === 'test') return this.#test(info);
  }

  // Not in a Release build: jumps and gifts for trying things out.
  #test({ t, n }) {
    if (__CHANNEL__ === 'release') return;
    const { run } = this;
    if (t === 'stage') run.jump(Number(n));
    if (t === 'coins') run.state.coins += 100;
    if (t === 'gems') run.gift(6);
    if (t === 'unlock') run.state.party.unlockAll = !run.state.party.unlockAll;
    if (t === 'points') this.save.write({ progress: { ...this.save.progress, points: this.save.progress.points + 10 } });
    if (t === 'win') {
      run.state.over = 'won';
      return this.#won();
    }
    if (t === 'lose') return this.#lost(run.state.stage);
    this.#map('Test tool used.', t === 'stage' ? null : 'tools');
  }

  reset() {
    this.save.reset();
    location.reload();
  }
}
