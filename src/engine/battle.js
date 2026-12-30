// Battle rules. No drawing here: every action returns a list of events for the screen to play.
import { createWorld, pathFree, pointFree, pointToSegment, dist, viewOf } from './geometry.js';
import { fitHero, statsWith, unlockedBy } from './gems.js';
import { reachField } from './pathing.js';
import { aimAt, aimPoints, targetsOf, touches } from './shapes.js';

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export function speedFactor(spd, average, rules) {
  return clamp(1 - (spd - average) / average, rules.delay.speedMin, rules.delay.speedMax);
}

export function baseDamage(power, attack, defence) {
  return ((power / 100) * attack * attack) / (attack + defence);
}

// What an ability does. A heal gives HP; a strike takes it. Others only shield, shift turns or guard.
export const isHeal = (a) => a.target === 'ally' && Boolean(a.power) && !a.shield;
export const isStrike = (a) => a.target !== 'ally' && Boolean(a.power);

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
  constructor(data, index, party, rng) {
    this.data = data;
    this.rules = data.rules;
    this.index = index;
    this.rng = rng;
    this.def = data.battles[index];
    this.guard = null; // the unit whose Fortress protects its side: nobody there can fall
    this.carried = { bag: party.bag ?? [], nextGem: party.nextGem ?? 0, unlockAll: Boolean(party.unlockAll) };
    this.world = createWorld(this.def.arena);
    this.cp = party.cp;
    this.time = 0;
    this.turns = 0;
    this.result = null;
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
      hp: state.hp, mp: state.mp, ult: state.ult, buff: 0, shield: 0, shifted: false, moveLeft: 0, moved: false, counter: 0,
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
    if (!ability.shift) return moved;
    for (const u of targets) if (this.canShift(u)) moved.set(u.id, Math.max(0, u.counter + ability.shift * (u.stats.steady ?? 1)));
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
    const entries = this.alive().map((unit) => ({ unit, counter: shifts.get(unit.id) ?? unit.counter }));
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

  // Moves time on to the next unit and starts its turn.
  nextTurn() {
    const events = [];
    if (this.result) return events;
    const unit = this.#first(this.alive().map((u) => ({ unit: u, counter: u.counter }))).unit;
    const ticks = unit.counter;
    for (const u of this.alive()) u.counter -= ticks;
    this.#passTime(ticks, events);
    this.activeId = unit.id;
    if (this.guard === unit.id) this.guard = null;
    this.turns++;
    unit.moveLeft = unit.stats.MOV;
    unit.moved = false;
    if (unit.side === 'hero') unit.mp = Math.min(unit.stats.MP, unit.mp + this.rules.mpPerTurn);
    events.push({ type: 'turn', id: unit.id, mp: unit.mp });
    return events;
  }

  #endTurn(actionPercent, abilityId = null) {
    const unit = this.active;
    if (unit.buff > 0) unit.buff--;
    this.lastAbility = abilityId; // for the statistics of the automatic runs
    unit.counter = this.delayFor(unit, actionPercent);
    unit.shifted = false;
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
    if (ability.mp && unit.mp < ability.mp) return `Needs ${ability.mp} MP`;
    if (ability.cp && this.cp < ability.cp) return `Needs ${ability.cp} CP`;
    if (ability.kind === 'ult' && unit.ult < this.rules.ult.max) return 'Not full';
    if ((ability.target === 'ally' || !isStrike(ability)) && !this.candidates(unit, ability).length) {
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
    return Math.round((ability.power / 100) * unit.stats[ability.stat] * this.#boost(unit, ability.stat));
  }

  // The usual damage of one hit.
  expectedDamage(unit, ability, foe) {
    const boost = this.#boost(unit, ability.stat);
    const defence = ability.stat === 'MAG' ? foe.stats.RES : foe.stats.DEF;
    return baseDamage(ability.power, unit.stats[ability.stat] * boost, defence);
  }

  // Uses an ability. Returns null, and changes nothing, if it is not allowed.
  act(abilityId, point) {
    const unit = this.active;
    const ability = unit.abilities.find((a) => a.id === abilityId);
    if (this.result || !ability || this.blockedReason(unit, ability)) return null;
    const aim = aimAt(ability, unit, point);
    const targets = this.targets(unit, ability, aim);
    if (!targets.length) return null;

    const { rules } = this;
    const hero = unit.side === 'hero';
    if (hero) {
      unit.mp -= ability.mp || 0;
      this.cp -= ability.cp || 0;
      if (ability.kind === 'ult') unit.ult = 0;
      if (ability.kind !== 'skill' && ability.target !== 'ally') this.cp = Math.min(rules.cp.max, this.cp + rules.cp.perOffensiveAction);
    }
    const events = [{ type: 'cast', id: unit.id, ability, aim, from: { x: unit.x, y: unit.y }, mp: unit.mp, cp: this.cp, ult: unit.ult, targets: targets.map((t) => t.id) }];
    if (ability.target === 'ally') this.#support(unit, ability, targets, events);
    else {
      if (isStrike(ability)) for (const target of targets) this.#strike(unit, ability, target, events);
      if (ability.push) this.#push(unit, ability, targets, events);
    }
    this.#shift(ability, targets, events);
    this.#endTurn(ability.delay, ability.id);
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

  #strike(unit, ability, target, events) {
    const { rules } = this;
    const hero = unit.side === 'hero';
    for (let n = 0; n < (ability.hits ?? 1) && target.hp > 0; n++) {
      const roll = this.rng.range(rules.damage.randomMin, rules.damage.randomMax);
      const damage = Math.max(rules.damage.minimum, Math.round(this.expectedDamage(unit, ability, target) * roll));
      const absorbed = Math.min(target.shield, damage);
      target.shield -= absorbed;
      const guarded = this.guard !== null && this.units[this.guard].side === target.side;
      const lost = Math.min(target.hp - (guarded ? 1 : 0), damage - absorbed);
      target.hp -= lost;
      // Many hits by one action fill the gauge once.
      if (!hero) target.ult = Math.min(rules.ult.max, target.ult + (lost / target.stats.HP) * 100 * rules.ult.perHpPercentLost);
      else if (!n) unit.ult = Math.min(rules.ult.max, unit.ult + rules.ult.perHitDealt);
      if (target.hp === 0) target.buff = 0;
      events.push({ type: 'hit', id: target.id, by: unit.id, damage: guarded ? lost : damage - absorbed, absorbed, shield: target.shield, hp: target.hp, ult: target.ult, byUlt: unit.ult });
    }
    if (this.rng.next() < rules.bubbles.dropChance) this.#addBubble(target, events);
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
    for (const [id, counter] of this.shiftsOf(ability, targets.filter((t) => t.hp > 0))) {
      const target = this.units[id];
      const by = counter - target.counter;
      Object.assign(target, { counter, shifted: true });
      events.push({ type: 'shift', id, by, counter });
    }
  }

  waitPercent() {
    return this.active.moved ? this.rules.delay.moveWait : this.rules.delay.wait;
  }

  wait() {
    const events = [{ type: 'wait', id: this.activeId }];
    this.#endTurn(this.waitPercent());
    return events;
  }

  #checkEnd(events) {
    if (!this.alive('enemy').length) this.result = 'win';
    else if (!this.alive('hero').length) this.result = 'lose';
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
    if (this.bubbles.length >= bubbles.max) return;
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
