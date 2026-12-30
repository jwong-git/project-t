// Battle rules. No drawing here: every action returns a list of events for the screen to play.
import { createWorld, insidePolygon, pathFree, pointFree, pointToSegment, dist, setObstacles, viewOf } from './geometry.js';
import { fitHero, statsWith, unlockedBy } from './gems.js';
import { reachField, staysOpen } from './pathing.js';
import { planShuffle, runShuffle } from './shuffle.js';
import { aimAt, aimPoints, targetsOf, touches } from './shapes.js';

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export function speedFactor(spd, average, rules) {
  return clamp(1 - (spd - average) / average, rules.delay.speedMin, rules.delay.speedMax);
}

export function baseDamage(power, attack, defence) {
  return ((power / 100) * attack * attack) / (attack + defence);
}

const NO_RULE = {};

// What an ability does. A heal gives HP; a strike takes it. Others only shield, shift turns, guard, move someone and so on.
export const isHeal = (a) => a.target === 'ally' && Boolean(a.power) && !a.shield && !a.stance;
export const isStrike = (a) => a.target !== 'ally' && Boolean(a.power);

// Damage of an action that hits `n` at once: `crowd` more for each one after the first.
export const crowdTimes = (ability, n) => 1 + (ability.crowd ?? 0) * (n - 1);

export function createParty(data) {
  return {
    cp: data.rules.cp.start,
    heroes: data.rules.party.map((key) => ({ key, hp: data.units[key].HP, mp: data.units[key].MP, ult: 0, slots: Array(data.gems?.slots ?? 0).fill(null) })),
    bag: [],
  };
}

export function restParty(party, data) {
  const { rules, units } = data;
  return {
    ...party,
    heroes: party.heroes.map((h) => {
      const max = h.maxHp ?? units[h.key].HP;
      const hp = Math.min(max, h.hp + Math.round((max * rules.betweenBattles.healPercent) / 100));
      return { ...h, hp, ult: rules.ult.carriesOver ? h.ult : 0 };
    }),
  };
}

export class Battle {
  // `where`: the number of a battle in battles.json, or an encounter from encounters.js.
  constructor(data, where, party, rng) {
    this.data = data;
    this.rules = data.rules;
    this.def = typeof where === 'number' ? data.battles[where] : where;
    this.index = typeof where === 'number' ? where : where.stage - 1;
    this.rng = rng;
    this.guard = null; // the unit whose Fortress protects its side: nobody there can fall
    this.carried = { bag: party.bag ?? [], nextGem: party.nextGem ?? 0, unlockAll: Boolean(party.unlockAll) };
    this.world = createWorld(this.def.arena);
    this.cp = party.cp;
    this.time = 0;
    this.turns = 0;
    this.result = null;
    this.bombs = []; // time bombs: { id, by, caster, ability, x, y, at }
    this.rule = null; // the rule that the Rulebook wrote: { key, active }, announced one of its turns before it counts
    this.shuffle = null; // the obstacles that will move, announced one turn before
    this.shuffles = 0;
    this.bubbles = [];
    this.nextBubbleId = 1;
    const counts = {};
    const total = {};
    for (const e of this.def.enemies) total[e.unit] = (total[e.unit] || 0) + 1;
    this.units = [
      ...party.heroes.map((h, i) => this.#createHero(h, this.def.heroes[i])),
      ...this.def.enemies.map((e) => {
        counts[e.unit] = (counts[e.unit] || 0) + 1;
        const name = data.units[e.unit].name + (total[e.unit] > 1 ? ` ${counts[e.unit]}` : '');
        const stats = this.#grown(data.units[e.unit], e.grow);
        return this.#createUnit(e.unit, e.at, { hp: stats.HP, mp: 0, ult: 0 }, name, stats);
      }),
    ];
    this.units.forEach((u, i) => (u.id = i));
    // The average is taken once, over everyone on the field, and stays fixed.
    this.averageSpeed = this.units.reduce((s, u) => s + u.stats.SPD, 0) / this.units.length;
    for (const u of this.units) u.counter = this.delayFor(u, 100);
  }

  // Enemies of later battles are stronger, to match the gems: battles.json says by how many percent.
  // An enemy can have its own numbers instead, stat by stat.
  #grown(stats, own) {
    if (!this.def.grow && !own) return stats;
    const grown = { ...stats };
    for (const [stat, percent] of Object.entries({ ...this.def.grow, ...own })) grown[stat] = Math.round(stats[stat] * (1 + percent / 100));
    return grown;
  }

  #createHero(hero, at) {
    const { data } = this;
    const state = fitHero(data, hero);
    const stats = statsWith(data, hero.key, hero.slots);
    const unit = this.#createUnit(hero.key, at, state, stats.name, stats, unlockedBy(data, hero.key, hero.slots, this.carried.unlockAll));
    return Object.assign(unit, { slots: hero.slots ?? [] });
  }

  #createUnit(key, at, state, name, stats, more = []) {
    return {
      key, name, stats, side: stats.side, r: stats.radius, x: at[0], y: at[1],
      hp: state.hp, mp: state.mp, ult: state.ult, buff: 0, shield: 0, riposte: false, overload: false, taunt: null, shifted: false, moveLeft: 0, moved: false, counter: 0,
      abilities: [...stats.abilities, ...more].map((id) => ({ id, ...this.data.abilities[id] })),
    };
  }

  get active() {
    return this.units[this.activeId];
  }

  alive(side) {
    return this.units.filter((u) => u.hp > 0 && (!side || u.side === side));
  }

  foesOf(unit) {
    return this.alive(unit.side === 'hero' ? 'enemy' : 'hero');
  }

  // Whom an ability can be used on: foes, or units of the own side that it does something for, the caster included.
  // The fallen cannot be healed. The AI passes a copy of the caster that stands elsewhere; the copy counts, not the original.
  candidates(unit, ability) {
    if (ability.shape === 'spot') return [];
    if (ability.shape === 'self') return unit[ability.stance] ? [] : [unit];
    if (ability.revive) return this.units.filter((u) => u.side === unit.side && u.hp <= 0);
    if (ability.swap) return this.alive(unit.side).filter((u) => u.id !== unit.id && u.r === unit.r);
    if (ability.taunt) return this.foesOf(unit).filter((u) => u.taunt !== unit.id);
    if (ability.target !== 'ally') return isStrike(ability) ? this.foesOf(unit) : this.foesOf(unit).filter((u) => this.canShift(u));
    return this.alive(unit.side)
      .map((u) => (u.id === unit.id ? unit : u))
      .filter((u) =>
        ability.guard ||
        (isHeal(ability) && u.hp < u.stats.HP) ||
        (ability.shield && u.shield < this.healPower(unit, ability)) ||
        (ability.shift && this.canShift(u)));
  }

  // A coming turn can be moved only once, sooner or later, until that unit has acted. The one acting now has no coming turn yet.
  canShift(unit) {
    return !unit.shifted && unit.id !== this.activeId;
  }

  // Where this ability would move each target's coming turn to: unit id -> ticks from now.
  shiftsOf(ability, targets) {
    const moved = new Map();
    // Someone who is brought back joins the turn order as after an attack.
    if (ability.revive) for (const u of targets) moved.set(u.id, this.delayFor(u, 100));
    if (!ability.shift && !ability.skip) return moved;
    for (const u of targets) {
      if (!this.canShift(u)) continue;
      // Skipping: a whole turn of its own, but only a part of it for a boss.
      const by = ability.skip ? this.delayFor(u, 100) * (u.stats.steady ? ability.skipSteady : 1) : ability.shift * (u.stats.steady ?? 1);
      moved.set(u.id, Math.max(0, u.counter + by));
    }
    return moved;
  }

  exportParty() {
    return {
      ...this.carried,
      cp: this.cp,
      heroes: this.units.filter((u) => u.side === 'hero').map((u) => ({ key: u.key, hp: u.hp, mp: u.mp, ult: u.ult, slots: u.slots, maxHp: u.stats.HP, maxMp: u.stats.MP })),
    };
  }

  // ---- Turn order ----

  delayFor(unit, actionPercent) {
    return unit.stats.baseDelay * (actionPercent / 100) * speedFactor(unit.stats.SPD, this.averageSpeed, this.rules);
  }

  #first(entries) {
    return entries.reduce((a, b) => {
      if (Math.abs(a.counter - b.counter) > 1e-9) return a.counter < b.counter ? a : b;
      if (a.unit.stats.SPD !== b.unit.stats.SPD) return a.unit.stats.SPD > b.unit.stats.SPD ? a : b;
      return a.unit.id < b.unit.id ? a : b;
    });
  }

  // The coming turns, if the active unit uses `actionPercent` now and everyone attacks after that.
  // `shifts`: turns that the action moves, see shiftsOf().
  forecast(actionPercent = 100, length = this.rules.queueLength, shifts = new Map()) {
    const entries = this.units.filter((u) => u.hp > 0 || shifts.has(u.id)).map((unit) => ({ unit, counter: shifts.get(unit.id) ?? unit.counter }));
    const mine = entries.find((e) => e.unit === this.active);
    if (mine) mine.counter = this.delayFor(mine.unit, actionPercent);
    const out = [];
    while (out.length < length) {
      const next = this.#first(entries);
      out.push({ id: next.unit.id, ticks: next.counter });
      next.counter += this.delayFor(next.unit, 100);
    }
    return out;
  }

  // The sand timer: how many turns are left with MP for everyone and new bubbles. Below 0: it is empty.
  // Infinity: this battle has none, or it is switched off in rules.json.
  get sandLeft() {
    return this.rules.sand?.on && this.def.sand ? this.def.sand - this.turns : Infinity;
  }

  // Moves time on to the next unit and starts its turn.
  // A time bomb can go off before that, and even end the battle: then no turn starts.
  nextTurn() {
    const events = [];
    if (this.result) return events;
    let unit;
    for (;;) {
      unit = this.#first(this.alive().map((u) => ({ unit: u, counter: u.counter }))).unit;
      const bomb = this.bombs.reduce((a, b) => (a && a.at <= b.at ? a : b), null);
      const early = bomb && bomb.at - this.time <= unit.counter;
      const ticks = early ? Math.max(0, bomb.at - this.time) : unit.counter;
      for (const u of this.alive()) u.counter -= ticks;
      this.#passTime(ticks, events);
      if (!early) break;
      this.#explode(bomb, events);
      if (this.result) return events;
    }
    this.activeId = unit.id;
    if (this.guard === unit.id) this.guard = null;
    this.turns++;
    unit.moveLeft = unit.stats.MOV;
    unit.moved = false;
    if (unit.side === 'hero' && this.sandLeft >= 0) unit.mp = Math.min(unit.stats.MP, unit.mp + this.rules.mpPerTurn);
    unit.riposte = false;
    events.push({ type: 'turn', id: unit.id, mp: unit.mp });
    if (this.sandLeft === this.rules.sand?.warn || this.sandLeft === -1) events.push({ type: 'sand', left: Math.max(0, this.sandLeft) });
    if (unit.stats.writesRules) this.#writeRule(events);
    if (unit.stats.shuffles) this.#shuffleBoard(unit, events);
    return events;
  }

  #endTurn(actionPercent, abilityId = null) {
    const unit = this.active;
    if (unit.buff > 0) unit.buff--;
    this.lastAbility = abilityId; // for the statistics of the automatic runs
    unit.counter = this.delayFor(unit, actionPercent);
    unit.shifted = false;
    unit.taunt = null;
    unit.moveLeft = 0;
  }

  // ---- Movement ----

  blockersFor(unit) {
    return this.alive().filter((u) => u !== unit);
  }

  reach(budget = this.active.moveLeft, margin = 0) {
    const u = this.active;
    return reachField(this.world, this.blockersFor(u), u, u.r, budget, margin);
  }

  // Walks the active unit along points that came from reach().pathTo().
  move(path) {
    const unit = this.active;
    const events = [];
    const blockers = this.blockersFor(unit);
    let length = 0;
    for (let i = 1; i < path.points.length; i++) {
      const a = path.points[i - 1];
      const b = path.points[i];
      if (!pointFree(this.world, blockers, b.x, b.y, unit.r) || !pathFree(this.world, blockers, a, b, unit.r)) return events;
      length += dist(a, b);
    }
    const start = path.points[0];
    if (length < 0.01 || length > unit.moveLeft + 1e-6 || dist(start, unit) > 1e-6) return events;
    const end = path.points.at(-1);
    unit.x = end.x;
    unit.y = end.y;
    unit.moveLeft = Math.max(0, unit.moveLeft - length);
    unit.moved = true;
    const pickups = unit.side === 'hero' ? this.#pickUp(unit, path.points) : [];
    events.push({ type: 'move', id: unit.id, points: path.points, length, pickups });
    return events;
  }

  #pickUp(unit, points) {
    const found = [];
    let walked = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      for (const bubble of [...this.bubbles]) {
        if (pointToSegment(bubble.x, bubble.y, a.x, a.y, b.x, b.y) > unit.r + this.rules.bubbles.radius) continue;
        this.bubbles.splice(this.bubbles.indexOf(bubble), 1);
        found.push({ ...this.#useBubble(unit, bubble), at: walked + Math.min(dist(a, b), dist(a, bubble)) });
      }
      walked += dist(a, b);
    }
    return found;
  }

  #useBubble(unit, bubble) {
    const type = this.rules.bubbles.types[bubble.kind];
    let amount = 0;
    if (bubble.kind === 'heal') {
      amount = Math.min(unit.stats.HP - unit.hp, Math.round((unit.stats.HP * type.hpPercent) / 100));
      unit.hp += amount;
    } else if (bubble.kind === 'mp') {
      amount = Math.min(unit.stats.MP - unit.mp, type.mp);
      unit.mp += amount;
    } else unit.buff = type.ownTurns;
    return { bubble: bubble.id, kind: bubble.kind, amount, hp: unit.hp, mp: unit.mp, buff: unit.buff };
  }

  // ---- Actions ----

  // Why an ability cannot be paid for right now, or null if it can.
  blockedReason(unit, ability) {
    if (unit.side !== 'hero') return null;
    if (ability.mp && unit.mp < this.mpCost(ability)) return `Needs ${this.mpCost(ability)} MP`;
    if (ability.cp && this.cp < ability.cp) return `Needs ${ability.cp} CP`;
    if (ability.kind === 'ult' && unit.ult < this.rules.ult.max) return 'Not full';
    if (ability.shape !== 'spot' && (ability.target === 'ally' || !isStrike(ability)) && !this.candidates(unit, ability).length) {
      if (ability.revive) return 'Nobody is down';
      if (ability.swap) return 'Nobody to swap with';
      if (ability.stance) return 'Already prepared';
      if (ability.taunt) return 'All are taunted';
      if (isHeal(ability)) return 'Nobody is hurt';
      return ability.shield ? 'All have a shield' : 'Turns already moved';
    }
    return null;
  }

  // Some abilities fly over obstacles.
  #viewFor(ability, viewOn) {
    return ability.ignoresCover ? () => ({ clear: true }) : viewOn;
  }

  // What this unit sees of each other one, worked out once each. It always sees itself.
  sightOf(unit) {
    const views = new Map();
    return (foe) => {
      if (!views.has(foe)) views.set(foe, foe === unit ? { clear: true } : viewOf(this.world, unit, foe));
      return views.get(foe);
    };
  }

  targets(unit, ability, aim, viewOn = this.sightOf(unit)) {
    return targetsOf(ability, unit, aim, this.candidates(unit, ability), this.#viewFor(ability, viewOn));
  }

  // Units this aim would reach if no obstacle hid them.
  shielded(unit, ability, aim, viewOn = this.sightOf(unit)) {
    if (ability.ignoresCover) return [];
    return this.candidates(unit, ability).filter((foe) => touches(ability, unit, aim, foe) && !touches(ability, unit, aim, foe, viewOn(foe)));
  }

  // Where to aim to hit this foe, or null if no aim does. For a foe partly behind an obstacle, that is a part that shows.
  aimPoint(unit, ability, foe, viewOn = this.sightOf(unit)) {
    if (!touches(ability, unit, aimAt(ability, unit, foe), foe)) return null;
    return aimPoints(unit, foe, this.#viewFor(ability, viewOn)(foe)).find((p) => this.targets(unit, ability, aimAt(ability, unit, p), viewOn).includes(foe)) ?? null;
  }

  // Units in range that an obstacle hides.
  inCover(unit, ability) {
    const viewOn = this.sightOf(unit);
    return this.candidates(unit, ability).filter((foe) => touches(ability, unit, aimAt(ability, unit, foe), foe) && !this.aimPoint(unit, ability, foe, viewOn));
  }

  // Units that lock-on can snap to: the nearest foe first, or the ally who needs healing most.
  lockable(unit, ability) {
    const viewOn = this.sightOf(unit);
    const order = ability.target === 'ally' ? (u) => u.hp / u.stats.HP : (u) => dist(unit, u);
    return this.candidates(unit, ability)
      .filter((foe) => this.aimPoint(unit, ability, foe, viewOn))
      .sort((a, b) => order(a) - order(b));
  }

  // A damage boost raises ATK and MAG.
  #boost(unit, stat) {
    return unit.buff > 0 && (stat === 'ATK' || stat === 'MAG') ? 1 + this.rules.bubbles.types.buff.statPercent / 100 : 1;
  }

  // How much HP a healing ability gives back, or a shield takes: a share of the caster's stat, with no luck in it.
  healPower(unit, ability) {
    return Math.round((ability.power / 100) * unit.stats[ability.stat] * this.#boost(unit, ability.stat) * (isHeal(ability) ? (this.ruleNow.healTimes ?? 1) : 1));
  }

  // The usual damage of one hit.
  expectedDamage(unit, ability, foe) {
    const boost = this.#boost(unit, ability.stat);
    const defence = ability.stat === 'MAG' ? foe.stats.RES : foe.stats.DEF;
    const { farther = Infinity, farTimes = 1 } = this.ruleNow;
    const charged = unit.overload && ability.kind === 'magic' ? this.data.abilities.overload.times : 1;
    return baseDamage(ability.power, unit.stats[ability.stat] * boost, defence) * charged * (dist(unit, foe) > farther ? farTimes : 1);
  }

  // Uses an ability. Returns null, and changes nothing, if it is not allowed.
  act(abilityId, point) {
    const unit = this.active;
    const ability = unit.abilities.find((a) => a.id === abilityId);
    if (this.result || !ability || this.blockedReason(unit, ability)) return null;
    const aim = aimAt(ability, unit, point);
    const targets = this.targets(unit, ability, aim);
    if (!this.canUse(unit, ability, aim, targets)) return null;
    // Worked out before anyone falls, so that they are what the preview showed.
    const percent = this.delayOf(ability);
    const landing = ability.dash ? this.landing(unit, ability, aim) : null;

    const { rules } = this;
    const hero = unit.side === 'hero';
    if (hero) {
      unit.mp -= this.mpCost(ability);
      this.cp -= ability.cp || 0;
      if (ability.kind === 'ult') unit.ult = 0;
      if (ability.kind !== 'skill' && ability.target !== 'ally') this.cp = Math.min(rules.cp.max, this.cp + rules.cp.perOffensiveAction);
    }
    const events = [{ type: 'cast', id: unit.id, ability, aim, from: { x: unit.x, y: unit.y }, mp: unit.mp, cp: this.cp, ult: unit.ult, targets: targets.map((t) => t.id) }];
    if (ability.shape === 'spot') this.#useGround(unit, ability, aim, events);
    else if (ability.fuse) this.#placeBomb(unit, ability, aim, events);
    else if (ability.stance) {
      unit[ability.stance] = true;
      events.push({ type: 'stance', id: unit.id, stance: ability.stance });
    } else if (ability.revive) this.#revive(unit, ability, targets, events);
    else if (ability.swap) this.#swap(unit, targets[0], events);
    else if (ability.target === 'ally') this.#support(unit, ability, targets, events);
    else {
      if (isStrike(ability)) for (const target of targets) this.#strike(unit, ability, target, events, { crowd: targets.length });
      if (ability.push) this.#push(unit, ability, targets, events);
      if (ability.taunt) for (const target of targets) this.#taunt(unit, target, events);
      if (landing) this.#land(unit, landing, 'move', events);
    }
    if (ability.kind === 'magic' && isStrike(ability)) unit.overload = false;
    this.#shift(ability, targets, events);
    if (isStrike(ability) && !ability.fuse) this.#strikeBack(unit, targets, events);
    this.#bursts(events);
    this.#endTurn(percent, ability.id);
    this.#checkEnd(events);
    return events;
  }

  #support(unit, ability, targets, events) {
    if (ability.guard) {
      this.guard = unit.id;
      events.push({ type: 'guard', id: unit.id });
    }
    if (!ability.power) return;
    const amount = this.healPower(unit, ability);
    for (const target of targets) {
      if (ability.shield) {
        target.shield = amount;
        events.push({ type: 'shield', id: target.id, by: unit.id, shield: amount });
        continue;
      }
      const healed = Math.min(target.stats.HP - target.hp, amount);
      if (!healed) continue;
      target.hp += healed;
      events.push({ type: 'heal', id: target.id, by: unit.id, amount: healed, hp: target.hp });
    }
  }

  // `as`: who the damage is counted from, if not the unit itself: a time bomb remembers how strong its caster was.
  // `crowd`: how many the same action hits. Some hit harder, the more there are.
  #strike(unit, ability, target, events, { as = unit, drops = true, crowd = 1 } = {}) {
    const { rules } = this;
    const hero = unit.side === 'hero';
    for (let n = 0; n < (ability.hits ?? 1) && target.hp > 0; n++) {
      const roll = this.rng.range(rules.damage.randomMin, rules.damage.randomMax);
      const damage = Math.max(rules.damage.minimum, Math.round(this.expectedDamage(as, ability, target) * crowdTimes(ability, crowd) * roll));
      const absorbed = Math.min(target.shield, damage);
      target.shield -= absorbed;
      const guarded = this.guard !== null && this.units[this.guard].side === target.side;
      const lost = Math.min(target.hp - (guarded ? 1 : 0), damage - absorbed);
      target.hp -= lost;
      // Many hits by one action fill the gauge once.
      if (!hero) target.ult = Math.min(rules.ult.max, target.ult + (lost / target.stats.HP) * 100 * rules.ult.perHpPercentLost);
      else if (!n) unit.ult = Math.min(rules.ult.max, unit.ult + rules.ult.perHitDealt);
      if (target.hp === 0) Object.assign(target, { buff: 0, riposte: false, overload: false, taunt: null });
      events.push({ type: 'hit', id: target.id, by: unit.id, damage: guarded ? lost : damage - absorbed, absorbed, shield: target.shield, hp: target.hp, ult: target.ult, byUlt: unit.ult });
    }
    if (drops && this.rng.next() < rules.bubbles.dropChance) this.#addBubble(target, events);
  }

  // Slides living targets away from the caster (push > 0) or towards it. Each stops at the first thing in its way.
  #push(unit, ability, targets, events) {
    const away = Math.sign(ability.push);
    const living = targets.filter((t) => t.hp > 0).sort((a, b) => away * (dist(unit, b) - dist(unit, a)));
    for (const target of living) {
      const from = { x: target.x, y: target.y };
      const gap = dist(unit, target);
      if (gap < 1e-6) continue;
      const [dx, dy] = [(away * (target.x - unit.x)) / gap, (away * (target.y - unit.y)) / gap];
      const far = Math.abs(ability.push) * (target.stats.steady ?? 1);
      const blockers = this.blockersFor(target);
      const step = 0.05; // metres
      for (let d = step; d <= far + 1e-9; d += step) {
        const [x, y] = [from.x + dx * d, from.y + dy * d];
        if (!pointFree(this.world, blockers, x, y, target.r)) break;
        Object.assign(target, { x, y });
      }
      const length = dist(from, target);
      if (length > 0.01) events.push({ type: 'push', id: target.id, by: unit.id, from, to: { x: target.x, y: target.y }, length });
    }
  }

  #shift(ability, targets, events) {
    if (ability.revive) return;
    for (const [id, counter] of this.shiftsOf(ability, targets.filter((t) => t.hp > 0))) {
      const target = this.units[id];
      const by = counter - target.counter;
      Object.assign(target, { counter, shifted: true });
      events.push({ type: 'shift', id, by, counter });
    }
  }

  waitPercent() {
    return (this.active.moved ? this.rules.delay.moveWait : this.rules.delay.wait) + this.#walkDelay();
  }

  // ---- What the newer abilities do ----

  // The delay of an action now, in percent. A rule can make a turn with a walk slower.
  delayOf(ability, moved = this.active.moved) {
    return ability.delay + this.#walkDelay(moved);
  }

  #walkDelay(moved = this.active.moved) {
    return moved ? (this.ruleNow.walkDelay ?? 0) : 0;
  }

  mpCost(ability) {
    return (ability.mp || 0) * (this.ruleNow.mpTimes ?? 1);
  }

  // The numbers of the rule that counts right now.
  get ruleNow() {
    return this.rule?.active ? this.data.tricks.rules[this.rule.key] : NO_RULE;
  }

  // Whom a taunted unit has to attack, or null.
  mustHit(unit) {
    const by = unit.taunt === null || unit.taunt === undefined ? null : this.units[unit.taunt];
    return by?.hp > 0 ? by : null;
  }

  // Whether this aim is allowed: it reaches someone, or the ground there is fit for it.
  canUse(unit, ability, aim, targets = this.targets(unit, ability, aim)) {
    const must = this.mustHit(unit);
    if (must && !targets.includes(must)) return false;
    if (ability.shape === 'spot' || ability.fuse) return !this.groundProblem(unit, ability, aim);
    return targets.length > 0;
  }

  // Why an ability cannot be used on this spot, or null if it can.
  groundProblem(unit, ability, aim) {
    if (ability.fuse) return insidePolygon(this.world.polygon, aim.x, aim.y) ? null : 'Outside the board';
    if (ability.blink) return pointFree(this.world, this.blockersFor(unit), aim.x, aim.y, unit.r) ? null : 'No room there';
    // A wall: clear of the board's edge, obstacles and units, and never across the only way.
    const { r } = ability;
    const others = this.#withoutOldWall();
    const world = createWorld({ polygon: this.world.polygon, obstacles: others });
    if (!pointFree(world, this.alive(), aim.x, aim.y, r + 0.05)) return 'No room there';
    const after = createWorld({ polygon: this.world.polygon, obstacles: [...others, { type: 'circle', x: aim.x, y: aim.y, r }] });
    return staysOpen(this.world, after, this.alive()) ? null : 'It would close the way';
  }

  // The obstacles, without the oldest raised wall if there are as many as allowed.
  #withoutOldWall() {
    const { obstacles } = this.world;
    const raised = obstacles.filter((o) => o.raised);
    return raised.length < this.data.abilities.raise_wall.most ? obstacles : obstacles.filter((o) => o !== raised[0]);
  }

  // Where a dash ends: the farthest free spot along the line, past units but not past obstacles.
  landing(unit, ability, aim) {
    const at = (d) => ({ x: unit.x + Math.cos(aim.angle) * d, y: unit.y + Math.sin(aim.angle) * d });
    let end = { x: unit.x, y: unit.y };
    for (let d = 0.05; d <= ability.length + 1e-9; d += 0.05) {
      const p = at(d);
      if (!pointFree(this.world, [], p.x, p.y, unit.r)) break;
      if (pointFree(this.world, this.blockersFor(unit), p.x, p.y, unit.r)) end = p;
    }
    return end;
  }

  // Arrives at a spot and takes the bubbles there, or on the way with `type` 'move'.
  #land(unit, to, type, events) {
    const from = { x: unit.x, y: unit.y };
    const length = dist(from, to);
    if (length < 0.01) return;
    Object.assign(unit, { x: to.x, y: to.y });
    const points = [from, { x: to.x, y: to.y }];
    const pickups = unit.side === 'hero' ? this.#pickUp(unit, type === 'move' ? points : [points[1], points[1]]) : [];
    events.push({ type, id: unit.id, points, length, pickups });
  }

  #useGround(unit, ability, aim, events) {
    if (ability.blink) return this.#land(unit, aim, 'blink', events);
    const others = this.#withoutOldWall();
    const wall = { type: 'circle', x: aim.x, y: aim.y, r: ability.r, raised: true };
    const gone = this.world.obstacles.find((o) => !others.includes(o)) ?? null;
    setObstacles(this.world, [...others, wall]);
    events.push({ type: 'wall', id: unit.id, wall, gone });
    this.#clearBubbles(events);
  }

  // Bubbles under a new obstacle are gone.
  #clearBubbles(events) {
    for (const b of this.bubbles.filter((b) => !pointFree(this.world, [], b.x, b.y, 0.2))) {
      this.bubbles.splice(this.bubbles.indexOf(b), 1);
      events.push({ type: 'bubbleGone', bubble: b.id });
    }
  }

  #swap(unit, friend, events) {
    const [a, b] = [unit, friend].map(({ x, y }) => ({ x, y }));
    Object.assign(unit, b);
    Object.assign(friend, a);
    events.push({ type: 'swap', id: unit.id, with: friend.id, from: a, to: b });
  }

  #taunt(unit, target, events) {
    if (target.hp <= 0) return;
    target.taunt = unit.id;
    events.push({ type: 'taunt', id: target.id, by: unit.id });
  }

  // Stands up where it fell, or on the nearest free spot.
  #revive(unit, ability, targets, events) {
    for (const target of targets) {
      const spot = this.#freeSpot(target);
      const counter = this.delayFor(target, 100);
      Object.assign(target, spot, { hp: Math.round((target.stats.HP * ability.revive) / 100), counter, shifted: true, shield: 0 });
      events.push({ type: 'revive', id: target.id, by: unit.id, hp: target.hp, ...spot });
    }
  }

  #freeSpot(unit) {
    for (let d = 0; d < 30; d += 0.2) {
      const around = d ? 16 : 1;
      for (let i = 0; i < around; i++) {
        const [x, y] = [unit.x + Math.cos((i / around) * Math.PI * 2) * d, unit.y + Math.sin((i / around) * Math.PI * 2) * d];
        if (pointFree(this.world, this.blockersFor(unit), x, y, unit.r)) return { x, y };
      }
    }
    return { x: unit.x, y: unit.y };
  }

  #placeBomb(unit, ability, aim, events) {
    this.nextBombId = (this.nextBombId ?? 0) + 1;
    const bomb = { id: this.nextBombId, by: unit.id, caster: { ...unit, x: aim.x, y: aim.y }, ability, x: aim.x, y: aim.y, at: this.time + ability.fuse };
    this.bombs.push(bomb);
    events.push({ type: 'bomb', id: unit.id, bomb: { id: bomb.id, x: bomb.x, y: bomb.y, radius: ability.radius, at: bomb.at } });
  }

  // Obstacles do not stop a bomb: whoever its circle touches is hit.
  #explode(bomb, events) {
    this.bombs.splice(this.bombs.indexOf(bomb), 1);
    const unit = this.units[bomb.by];
    const targets = this.foesOf(unit).filter((foe) => touches(bomb.ability, bomb.caster, bomb, foe));
    events.push({ type: 'explode', id: unit.id, bomb: bomb.id, ability: bomb.ability, aim: { x: bomb.x, y: bomb.y }, targets: targets.map((t) => t.id) });
    for (const target of targets) this.#strike(unit, bomb.ability, target, events, { as: bomb.caster });
    this.#bursts(events);
    this.#checkEnd(events);
  }

  // Whoever waits with Riposte hits back once.
  #strikeBack(unit, targets, events) {
    for (const target of targets) {
      if (!target.riposte || target.hp <= 0 || unit.hp <= 0 || target.side === unit.side) continue;
      target.riposte = false;
      events.push({ type: 'riposte', id: target.id, by: unit.id });
      this.#strike(target, this.data.abilities.riposte, unit, events);
    }
  }

  // The area that a unit hits when it falls: whom it would reach, on either side.
  burstTargets(unit) {
    const ability = this.data.abilities[unit.stats.burst];
    const viewOn = this.sightOf(unit);
    return this.alive().filter((u) => u.id !== unit.id && touches(ability, unit, unit, u, viewOn(u)));
  }

  #bursts(events) {
    for (;;) {
      const unit = this.units.find((u) => u.hp <= 0 && u.stats.burst && !u.burst);
      if (!unit) return;
      unit.burst = true;
      const ability = this.data.abilities[unit.stats.burst];
      const targets = this.burstTargets(unit);
      events.push({ type: 'burst', id: unit.id, ability, aim: { x: unit.x, y: unit.y }, targets: targets.map((t) => t.id) });
      for (const target of targets) this.#strike(unit, ability, target, events, { drops: false });
    }
  }

  // ---- Boss tricks. Each is announced one turn of the boss before it counts ----

  // Turn by turn: announce a rule, let it count, end it and announce another one.
  #writeRule(events) {
    if (this.rule && !this.rule.active) {
      this.rule = { ...this.rule, active: true };
      return void events.push({ type: 'rule', ...this.rule });
    }
    const others = Object.keys(this.data.tricks.rules).filter((key) => key !== this.rule?.key);
    this.rule = { key: this.rng.pick(others), active: false };
    events.push({ type: 'rule', ...this.rule });
  }

  #shuffleBoard(unit, events) {
    const { at } = this.data.tricks.shuffle;
    if (this.shuffle) {
      const moves = runShuffle(this, this.shuffle);
      this.shuffle = null;
      events.push({ type: 'shuffle', moves });
      this.#clearBubbles(events);
    } else if (this.shuffles < at.length && unit.hp / unit.stats.HP <= at[this.shuffles]) {
      this.shuffles++;
      this.shuffle = planShuffle(this);
      if (this.shuffle) events.push({ type: 'shuffleSoon', moves: this.shuffle });
    }
  }

  wait() {
    const events = [{ type: 'wait', id: this.activeId }];
    this.#endTurn(this.waitPercent());
    return events;
  }

  #checkEnd(events) {
    if (!this.alive('enemy').length) this.result = 'win';
    else if (!this.alive('hero').length) this.result = 'lose';
    // A rule ends with the one who wrote it.
    if (this.rule && !this.alive().some((u) => u.stats.writesRules)) {
      this.rule = null;
      events.push({ type: 'rule', key: null });
    }
    if (this.shuffle && !this.alive().some((u) => u.stats.shuffles)) this.shuffle = null;
    if (this.result) events.push({ type: 'end', result: this.result });
  }

  // ---- Bubbles ----

  #passTime(ticks, events) {
    const { roundTicks, bubbles } = this.rules;
    const every = bubbles.spawnEveryRounds * roundTicks;
    const spawns = Math.floor((this.time + ticks) / every) - Math.floor(this.time / every);
    this.time += ticks;
    for (const b of this.bubbles.filter((b) => b.until <= this.time)) {
      this.bubbles.splice(this.bubbles.indexOf(b), 1);
      events.push({ type: 'bubbleGone', bubble: b.id });
    }
    for (let i = 0; i < spawns; i++) this.#addBubble(null, events);
  }

  #addBubble(near, events) {
    const { bubbles, roundTicks } = this.rules;
    if (this.bubbles.length >= bubbles.max || this.sandLeft < 0) return;
    const { bounds } = this.world;
    for (let tries = 0; tries < 40; tries++) {
      let x;
      let y;
      if (near) {
        const angle = this.rng.range(0, Math.PI * 2);
        const away = near.r + bubbles.radius + this.rng.range(0.1, 0.8);
        x = near.x + Math.cos(angle) * away;
        y = near.y + Math.sin(angle) * away;
      } else {
        x = bounds.x + this.rng.next() * bounds.w;
        y = bounds.y + this.rng.next() * bounds.h;
      }
      const spot = { x, y };
      // Room for a hero to stand there, and apart from other bubbles.
      if (!pointFree(this.world, this.alive(), x, y, bubbles.radius + 0.05)) continue;
      if (this.bubbles.some((b) => dist(b, spot) < 1)) continue;
      const bubble = { id: this.nextBubbleId++, kind: this.rng.pick(Object.keys(bubbles.types)), x, y, until: this.time + bubbles.lifeRounds * roundTicks };
      this.bubbles.push(bubble);
      events.push({ type: 'bubble', bubble: { ...bubble }, dropped: Boolean(near) });
      return;
    }
  }
}
