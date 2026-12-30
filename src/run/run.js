// The rules of a run: the map, what each stop does, coins and gems. No screens here. A run is plain data, so it can be saved
// after every step. Every random draw comes from the run's seed and the stop, so opening a saved run again changes nothing.
import { Battle, createParty } from '../engine/battle.js';
import { encounterById, pickEncounter } from '../engine/encounters.js';
import { addToBag, canCombine, combine, fitHero, makeGem, reforgeLine } from '../engine/gems.js';
import { createRng } from '../engine/rng.js';
import { makeMap } from './map.js';
import { owned, withTree } from './tree.js';

export const STAGES = 3;

// A number from the seed and any words or numbers.
function mix(...parts) {
  let h = 2166136261;
  for (const c of parts.join('|')) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

export class Run {
  // `state`: a saved run. Without it, a new run begins.
  constructor(data, progress, { state, seed = 1 } = {}) {
    this.base = data;
    this.perks = owned(data, progress).filter((u) => (state ? state.tree : progress.tree).includes(u.id));
    this.data = withTree(data, { tree: this.perks.map((u) => u.id) });
    this.state = state ? structuredClone(state) : this.#begin(seed);
  }

  // A saved run. It throws if the run is damaged, so that the game can go on without it.
  static open(data, progress, state) {
    const run = new Run(data, progress, { state });
    const { stage, map, road, stop, party, coins, counts, next, over } = run.state;
    const heroes = party.heroes.map((h) => h.key).join();
    const right = Number.isInteger(stage) && stage >= 1 && stage <= STAGES && road.every((i, c) => map.cols[c][i]) && Array.isArray(map.edges)
      && heroes === data.rules.party.join() && party.heroes.every((h) => h.hp >= 0 && h.mp >= 0 && h.slots.length) && Number.isFinite(coins)
      && Array.isArray(party.bag) && counts && next && (over || !stop || stop.kind);
    if (!right) throw new Error('This run is damaged');
    for (const g of [...party.bag, ...party.heroes.flatMap((h) => h.slots)]) if (g && !(run.data.gems.elements[g.el] && g.level >= 1 && Array.isArray(g.stats))) throw new Error('This gem is damaged');
    party.heroes.forEach((h) => fitHero(run.data, h));
    if (stop?.encounter && !over) run.battle();
    if (stop?.kind === 'shop') stop.shelf.map((o) => o.gem.el);
    return run;
  }

  #begin(seed) {
    const { data } = this;
    const party = createParty(data);
    party.nextGem = 0;
    const s = { seed, tree: this.perks.map((u) => u.id), stage: 1, map: makeMap(1, createRng(mix(seed, 'map', 1)).next), road: [], stop: null, party, coins: 0, met: [], seenEvents: [], counts: { battle: 0, elite: 0, boss: 0 }, turns: 0, next: {}, over: null };
    this.state = s;
    this.found = this.#give(data.run.startGems, createRng(mix(seed, 'start')));
    const own = createRng(mix(seed, 'perks'));
    for (const u of this.perks) if (u.gem) this.found.push(addToBag(party, makeGem(data, u.gem, 1, own)));
    return s;
  }

  save() {
    return structuredClone(this.state);
  }

  // Random numbers for one purpose at this stop.
  #rng(what, n = 0) {
    const { seed, stage, road } = this.state;
    return createRng(mix(seed, stage, road.join('-'), what, n));
  }

  #give(levels, rng, el) {
    const { party } = this.state;
    return levels.map((level) => addToBag(party, makeGem(this.data, el ?? rng.pick(Object.keys(this.data.gems.elements)), level, rng)));
  }

  // Random gems, for the test tool.
  gift(n) {
    const { party } = this.state;
    return this.#give(Array(n).fill(1), this.#rng('gift', party.nextGem));
  }

  #perk(key) {
    return this.perks.reduce((sum, u) => sum + (u[key] ?? 0), 0);
  }

  // ---- The map ----

  // The stops that can be picked now, as places in the next column.
  choices() {
    const { map, road, stop, over } = this.state;
    if (stop || over) return [];
    if (!road.length) return map.cols[0].map((_, i) => i);
    const c = road.length - 1;
    return map.edges.filter(([a, from]) => a === c && from === road[c]).map(([, , to]) => to).sort((a, b) => a - b);
  }

  enter(i) {
    if (!this.choices().includes(i)) return null;
    const s = this.state;
    s.road.push(i);
    const kind = s.map.cols[s.road.length - 1][i];
    s.stop = { kind };
    if (kind === 'battle' || kind === 'elite' || kind === 'boss') {
      s.stop.encounter = pickEncounter(this.data, s.stage, kind, this.#rng('encounter'), s.met);
      s.met.push(s.stop.encounter);
      s.stop.seed = mix(s.seed, s.stage, s.road.join('-'), 'battle');
    } else if (kind === 'shop') Object.assign(s.stop, { rest: true, shelf: this.#shelf(0), rerolls: this.#perk('rerolls'), rolled: 0, combined: 0 });
    else if (kind === 'forge') Object.assign(s.stop, { uses: 0, closed: false });
    else if (kind === 'camp') s.stop.rested = false;
    else if (kind === 'event') {
      const all = Object.keys(this.data.run.events);
      const fresh = all.filter((e) => !s.seenEvents.includes(e));
      s.stop.event = this.#rng('event').pick(fresh.length ? fresh : all);
      s.seenEvents.push(s.stop.event);
    }
    return s.stop;
  }

  // Goes on from a stop that is not a battle.
  leave() {
    const { stop } = this.state;
    if (!stop || stop.encounter || (stop.event && !stop.chosen)) return false;
    this.state.stop = null;
    return true;
  }

  // ---- Battles ----

  // The battle of this stop, ready to play. The same one every time it is opened.
  battle() {
    const s = this.state;
    const { stronger = 0, late, boost } = s.next;
    let { data } = this;
    if (boost) {
      const unit = { ...data.units[boost.who] };
      for (const [stat, v] of Object.entries(boost.stats)) unit[stat] = Math.round(unit[stat] * (1 + v / 100));
      data = { ...data, units: { ...data.units, [boost.who]: unit } };
    }
    const party = structuredClone(s.party);
    for (const h of party.heroes) h.ult = Math.max(h.ult, Math.min(100, this.perks.filter((u) => u.who === h.key).reduce((sum, u) => sum + (u.ult ?? 0), 0)));
    const battle = new Battle(data, encounterById(data, s.stop.encounter, stronger ? { HP: stronger, ATK: stronger, MAG: stronger } : {}), party, createRng(s.stop.seed));
    if (late) battle.units.find((u) => u.key === late.who).counter += late.by;
    return battle;
  }

  // Takes a finished battle. Returns { won, gems, coins }.
  finish(battle) {
    const s = this.state;
    const { kind } = s.stop;
    s.turns += battle.turns;
    if (battle.result !== 'win') {
      s.over = 'lost';
      return { won: false, gems: [], coins: 0 };
    }
    s.counts[kind]++;
    s.next = {};
    const { bag, nextGem, slots } = { ...s.party, slots: Object.fromEntries(s.party.heroes.map((h) => [h.key, h.slots])) };
    const after = battle.exportParty();
    s.party = { ...after, bag, nextGem, heroes: after.heroes.map((h) => this.#stand({ ...h, slots: slots[h.key] })) };
    const { run } = this.data;
    const coins = run.coins[kind][s.stage - 1];
    s.coins += coins;
    const gems = this.#give(run.gems[kind], this.#rng('reward'));
    s.stop = null;
    if (kind === 'boss') this.#nextStage();
    return { won: true, gems, coins, stageDone: kind === 'boss' };
  }

  // Whoever fell stands up again with a little HP.
  #stand(h) {
    return h.hp > 0 ? h : { ...h, hp: Math.max(1, Math.round((h.maxHp * this.data.run.standUp) / 100)) };
  }

  #nextStage() {
    const s = this.state;
    if (s.stage === STAGES) s.over = 'won';
    else this.jump(s.stage + 1);
  }

  // To the start of a stage.
  jump(stage) {
    const s = this.state;
    s.stage = stage;
    s.stop = null;
    s.road = [];
    s.map = makeMap(s.stage, createRng(mix(s.seed, 'map', s.stage)).next);
  }

  // ---- HP and MP outside battles ----

  #restore(percent, mp = true) {
    const { party } = this.state;
    party.heroes = party.heroes.map((hero) => {
      const h = fitHero(this.data, hero);
      const more = (now, max) => Math.min(max, now + Math.round((max * percent) / 100));
      return { ...h, hp: more(h.hp, h.maxHp), mp: mp ? more(h.mp, h.maxMp) : h.mp };
    });
  }

  // Takes HP, but nobody falls from it.
  #hurt(percent, who) {
    const { party } = this.state;
    party.heroes = party.heroes.map((hero) => {
      if (who && hero.key !== who) return hero;
      const h = fitHero(this.data, hero);
      return { ...h, hp: Math.max(1, h.hp - Math.round((h.maxHp * percent) / 100)) };
    });
  }

  rest() {
    const { stop } = this.state;
    if (stop?.kind !== 'camp' || stop.rested) return false;
    this.#restore(this.data.run.camp.percent);
    return (stop.rested = true);
  }

  // ---- The shop ----

  price(base) {
    return Math.round((base * this.data.run.shop.priceUp[this.state.stage - 1]) / 5) * 5;
  }

  get restPrice() {
    return this.data.run.shop.rest.price[this.state.stage - 1];
  }

  get combinePrice() {
    const { shop } = this.data.run;
    return this.price(shop.combine + shop.combineMore * this.state.stop.combined);
  }

  get rerollPrice() {
    return this.price(this.data.run.shop.reroll);
  }

  #shelf(n) {
    const { shop } = this.data.run;
    const rng = this.#rng('shelf', n);
    return Array.from({ length: shop.gems + this.#perk('shelf') }, () => {
      const chance = shop.levels[this.state.stage - 1];
      let x = rng.next();
      let level = 1;
      while (level < 3 && x >= chance[level - 1]) x -= chance[level++ - 1];
      return { gem: makeGem(this.data, rng.pick(Object.keys(this.data.gems.elements)), level, rng), price: this.price(shop.gemPrice[level - 1]), sold: false };
    });
  }

  #pay(price) {
    if (this.state.coins < price) return false;
    this.state.coins -= price;
    return true;
  }

  buyRest() {
    const { stop } = this.state;
    if (stop?.kind !== 'shop' || !stop.rest || !this.#pay(this.restPrice)) return false;
    this.#restore(this.data.run.shop.rest.percent);
    stop.rest = false;
    return true;
  }

  buyGem(i) {
    const { stop, party } = this.state;
    const offer = stop?.kind === 'shop' && stop.shelf[i];
    if (!offer || offer.sold || !this.#pay(offer.price)) return null;
    offer.sold = true;
    return addToBag(party, structuredClone(offer.gem));
  }

  reroll() {
    const { stop } = this.state;
    if (stop?.kind !== 'shop' || !stop.rerolls || !this.#pay(this.rerollPrice)) return false;
    stop.rerolls--;
    stop.shelf = this.#shelf(++stop.rolled);
    return true;
  }

  // ---- Combining and reforging ----

  canCombine(idA, idB) {
    const { bag } = this.state.party;
    return canCombine(this.data, bag.find((g) => g.id === idA), bag.find((g) => g.id === idB));
  }

  // The chance in percent that the next use breaks the anvil.
  get risk() {
    const { step, max } = this.data.run.forge;
    return Math.min(max, Math.max(0, this.state.stop.uses - this.#perk('safe')) * step);
  }

  // At a shop for coins, at a forge for free but with a risk: a break destroys the second gem.
  combine(idA, idB) {
    const { stop, party } = this.state;
    if (!this.canCombine(idA, idB)) return null;
    if (stop?.kind === 'shop') {
      if (!this.#pay(this.combinePrice)) return null;
      stop.combined++;
    } else if (stop?.kind === 'forge' && !stop.closed) {
      if (this.#breaks()) {
        party.bag = party.bag.filter((g) => g.id !== idB);
        return { broke: true };
      }
    } else return null;
    return { gem: combine(this.data, party, idA, idB) };
  }

  #breaks() {
    const { stop } = this.state;
    const broke = this.#rng('anvil', stop.uses).next() * 100 < this.risk;
    stop.uses++;
    if (broke) stop.closed = true;
    return broke;
  }

  // Draws one line of a gem in the bag again. A break closes the forge, but the gem stays as it is.
  reforge(id, line) {
    const { stop, party } = this.state;
    const gem = party.bag.find((g) => g.id === id);
    if (stop?.kind !== 'forge' || stop.closed || !gem?.stats[line]) return null;
    const rng = this.#rng('reforge', stop.uses);
    if (this.#breaks()) return { broke: true };
    const made = reforgeLine(this.data, gem, line, rng);
    party.bag = party.bag.map((g) => (g === gem ? made : g));
    return { gem: made };
  }

  // ---- Events ----

  canChoose(n) {
    const { stop, coins } = this.state;
    return stop?.event && !stop.chosen && coins >= (this.data.run.events[stop.event][n].price ?? 0);
  }

  // Returns what happened: { bad, gems, coins, heal, hurt, who, stronger, late, boost }.
  choose(n) {
    if (!this.canChoose(n)) return null;
    const s = this.state;
    const rng = this.#rng('choice', n);
    const plan = this.data.run.events[s.stop.event][n];
    const bad = plan.chance !== undefined && rng.next() * 100 >= plan.chance;
    const now = bad ? plan.bad : plan;
    const out = { bad, gems: [], coins: (now.coins ?? 0) - (plan.price ?? 0), heal: now.heal, hurt: now.hurt, who: now.who, stronger: now.stronger, late: now.late, boost: now.boost };
    s.coins += out.coins;
    if (now.gems) out.gems = this.#give(now.gems, rng);
    if (now.greater) {
      let gem;
      do gem = makeGem(this.data, rng.pick(Object.keys(this.data.gems.elements)), now.greater, rng);
      while (!gem.greater);
      out.gems.push(addToBag(s.party, gem));
    }
    if (now.heal) this.#restore(now.heal, false);
    if (now.hurt) this.#hurt(now.hurt, now.who);
    if (now.stronger) s.next.stronger = (s.next.stronger ?? 0) + now.stronger;
    if (now.late) s.next.late = { who: now.who, by: now.late };
    if (now.boost) s.next.boost = { who: now.who, stats: now.boost };
    s.stop.chosen = n;
    s.stop.bad = bad;
    return out;
  }
}
