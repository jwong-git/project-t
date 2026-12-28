// The panels around the battlefield. All text goes in with textContent.
import { EFFECTS, STATS, effectIcon, statIcon } from './icons.js';
import { drawSprite } from './sprites.js';

const LOCK_LABELS = { free: 'Free aim (Q)', lock: 'Lock on (Q)' };

// What to do next while aiming. `foes`: someone can be locked on. `usable`: the action would hit someone.
export const AIM_HINTS = {
  use: { text: 'Click to use.', foes: true, usable: true },
  cycle: { text: 'Click to use. Tab: next target.', foes: true, usable: true },
  empty: { text: 'No enemy inside. Aim at one.', foes: true },
  cover: { text: 'Behind cover. Move for a clear line, or Wait.' },
  range: { text: 'No enemy in range. Cancel to move, or Wait.' },
};

const $ = (id) => document.getElementById(id);
const KIND = { attack: 'Attack', magic: 'Magic', skill: 'Skill', ult: 'Ultimate' };
const SHAPE = { single: 'Single target', circle: 'Circle', line: 'Line', fan: 'Fan' };

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const calm = matchMedia('(prefers-reduced-motion: reduce)');

function svg(tag, attributes) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

// Combat Points: a sword lying flat, cut in half along its length like the stat icons. The blade has one part per point.
function cpSword(filled, max) {
  const sword = svg('svg', { viewBox: '0 0 240 28' });
  const part = (cls, points) => {
    for (const [half, side] of [['solid', 1], ['soft', -1]]) {
      sword.append(svg('polygon', { class: `${cls} ${half}`, points: points.map(([x, y]) => `${x.toFixed(1)},${14 - side * y}`).join(' ') }));
    }
  };
  part('hilt', [[0, 0.8], [5, 6], [10, 3.4], [25, 3.4], [25, 13], [31, 13], [34, 9], [34, 0.8]]);
  const start = 38;
  const w = (240 - start) / max;
  for (let i = 0; i < max; i++) {
    const x = start + i * w;
    const end = i === max - 1 ? [[x + w / 2, 9], [x + w, 0.8]] : [[x + w - 3, 9], [x + w + 3, 0.8]];
    part(i < filled ? 'on' : 'off', [[i ? x + 6 : x, 0.8], [x, 9], ...end]);
  }
  return sword;
}

const turns = (n) => `${n} ${n === 1 ? 'turn' : 'turns'}`;

function ultRing() {
  const ring = svg('svg', { viewBox: '0 0 56 56', class: 'ring', 'aria-hidden': 'true' });
  ring.append(...['rail', 'fill'].map((name) => svg('circle', { class: name, cx: 28, cy: 28, r: 25, pathLength: 100 })));
  return ring;
}

// How far each weapon sticks out, in body radii. Unit and weapon are centred together, to fill the ring.
const REACH = { sword: 1.75, spear: 2.2, bow: 1.6 };

function portrait(stats, size) {
  const c = el('canvas', 'portrait');
  c.width = c.height = size * 2;
  const radius = size * 0.62;
  drawSprite(c.getContext('2d'), stats, size - (radius * ((REACH[stats.icon] ?? 1) - 1)) / 2, size, radius, stats.side === 'hero' ? 0 : Math.PI);
  return c;
}

export class Hud {
  constructor(handlers) {
    this.handlers = handlers;
    this.portraits = new Map();
    $('lock').addEventListener('click', handlers.toggleLock);
    $('confirm').addEventListener('click', handlers.confirm);
    $('cancel').addEventListener('click', handlers.cancel);
    $('help').addEventListener('click', handlers.help);
    addEventListener('pointerdown', (e) => {
      if (this.pinned != null && !e.target.closest?.('#cards .hero, #statpop')) this.closeStats();
    });
    addEventListener('pointermove', (e) => (this.mouse = { x: e.clientX, y: e.clientY }));
    addEventListener('resize', () => {
      if (!this.battle) return;
      this.closeStats();
      this.foe(null);
      this.#reserveHint();
    });
    document.fonts?.addEventListener('loadingdone', () => this.battle && this.#reserveHint());
  }

  setBattle(battle, total) {
    this.battle = battle;
    this.pinned = this.peeked = null;
    $('battle').textContent = `${battle.index + 1}/${total}`;
    $('battle').title = `Battle ${battle.index + 1} of ${total}`;
    $('battle').setAttribute('aria-label', $('battle').title);
    this.turnsTaken = battle.units.map(() => 0);
    this.rows = new Map();
    $('queue').replaceChildren();
    $('cards').replaceChildren(...battle.units.filter((u) => u.side === 'hero').map((u) => this.#card(u)));
    this.shown = battle.units.map((u) => ({ hp: u.hp, mp: u.mp, ult: u.ult, buff: u.buff }));
    this.shown.cp = battle.cp;
    this.refresh();
    this.#reserveHint();
  }

  // Keeps room for the tallest aiming hint at this window width, so the arena never moves while aiming.
  #reserveHint() {
    const bar = document.querySelector('.hintbar');
    const trial = el('div', 'trial');
    trial.style.width = `${bar.clientWidth}px`;
    for (const u of this.battle.units.filter((v) => v.side === 'hero')) {
      for (const a of u.abilities) {
        for (const { text, foes, usable } of Object.values(AIM_HINTS)) {
          const copy = bar.cloneNode(true);
          copy.style.minHeight = '0';
          copy.querySelector('#hint').textContent = `${this.describe(a, u)} ${text}`;
          copy.querySelector('#aimbar').hidden = false;
          copy.querySelector('#lock').hidden = !foes;
          copy.querySelector('#lock').textContent = LOCK_LABELS.free;
          copy.querySelector('#confirm').hidden = !usable;
          trial.append(copy);
        }
      }
    }
    document.body.append(trial);
    const tallest = Math.max(...[...trial.children].map((c) => c.getBoundingClientRect().height));
    trial.remove();
    bar.style.minHeight = `${Math.max(52, Math.ceil(tallest))}px`;
  }

  #card(u) {
    const card = el('div', 'hero');
    card.dataset.id = u.id;
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-describedby', 'statpop');
    // The Ultimate gauge is a ring around the portrait, so it does not read as a third HP or MP bar.
    const gauge = el('div', 'gauge');
    gauge.append(ultRing(), portrait(u.stats, 96), el('span', 'tag'), el('span', 'ultn'));
    card.append(gauge);
    // One bar for both: HP is the top half with its number above, MP the bottom half with its number below.
    const vitals = el('div', 'vitals');
    const track = el('div', 'track');
    const [hp, mp] = ['hp', 'mp'].map((key) => {
      track.append(el('i', key));
      const row = el('div', `num ${key}`);
      row.append(statIcon(key.toUpperCase()), el('span'));
      return row;
    });
    vitals.append(hp, track, mp);
    vitals.append(el('div', 'pins'));
    card.append(vitals);
    // Hover or keyboard focus peeks at the stats; a click or tap keeps them open.
    card.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && this.#peek(u.id, true));
    card.addEventListener('pointerleave', () => this.#peek(null));
    card.addEventListener('focus', () => this.#peek(u.id));
    card.addEventListener('blur', () => this.#peek(null));
    card.addEventListener('mousedown', (e) => e.preventDefault()); // Enter must keep meaning "use the action"
    card.addEventListener('click', () => this.#pin(u.id));
    card.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      if (e.key === 'Enter' && this.aiming) return; // Enter uses the chosen action
      e.preventDefault();
      e.stopPropagation();
      this.#pin(u.id);
    });
    return card;
  }

  #ultPercent(id) {
    return Math.min(100, Math.floor((100 * this.shown[id].ult) / this.battle.rules.ult.max));
  }

  #peek(id, hover = false) {
    this.peeked = id;
    this.hover = hover;
    this.#stats();
  }

  #pin(id) {
    this.pinned = this.pinned === id ? null : id;
    if (this.pinned === null) this.peeked = null;
    this.#stats();
  }

  // Returns whether there was a popup to close.
  closeStats() {
    const open = this.pinned != null || this.peeked != null;
    this.pinned = this.peeked = null;
    this.#stats();
    return open;
  }

  // The stats popup: beside the card, or above it when the cards sit under the arena.
  #stats() {
    const pop = $('statpop');
    const id = this.peeked ?? this.pinned ?? null;
    for (const card of $('cards').children) card.classList.toggle('open', Number(card.dataset.id) === id && id !== null);
    pop.hidden = id === null;
    // A hover peek lets the mouse through, so it cannot flicker over its own card. Otherwise it stops clicks.
    pop.classList.toggle('peek', this.hover && this.peeked !== null);
    if (id === null) return;
    const u = this.battle.units[id];
    const s = this.shown[id];
    const boost = s.hp > 0 && s.buff > 0 ? this.battle.rules.bubbles.types.buff.statPercent : 0;
    const rows = Object.entries(STATS).map(([key, { name }]) => {
      const row = el('li');
      const now = { HP: s.hp, MP: s.mp }[key];
      const value = el('span', 'val', now === undefined ? u.stats[key] : `${Math.floor(now)}/${u.stats[key]}`);
      if (boost && (key === 'ATK' || key === 'MAG')) value.append(el('em', '', ` +${Math.round((u.stats[key] * boost) / 100)}`));
      row.append(statIcon(key), el('b', '', key), el('span', 'full', name), value);
      return row;
    });
    const ult = this.#ultPercent(id);
    const gauge = el('li');
    const ring = ultRing();
    ring.querySelector('.fill').style.strokeDasharray = `${ult} 100`;
    gauge.append(ring, el('b', '', 'ULT'), el('span', 'full', 'Ultimate gauge'), el('span', 'val', ult >= 100 ? 'Ready' : `${ult}%`));
    const list = el('ul');
    list.append(...rows, gauge);
    pop.replaceChildren(el('h2', '', u.name), list);
    if (boost) {
      const title = el('p');
      title.append(el('b', '', 'Buffs'), el('span', '', 'turns left'));
      const item = el('div');
      item.append(effectIcon('buff'), el('b', '', EFFECTS.buff.name), el('span', 'val', s.buff), el('span', 'full', `+${boost}% ATK and MAG`));
      const all = el('div', 'all');
      all.append(item);
      pop.append(title, all);
    }
    const card = $('cards').querySelector(`[data-id="${id}"]`).getBoundingClientRect();
    const { offsetWidth: w, offsetHeight: h } = pop;
    const beside = card.left > w + 16 && card.left > innerWidth / 2 && innerWidth > 900;
    const x = beside ? card.left - w - 10 : card.left + card.width / 2 - w / 2;
    const y = beside ? card.top : card.top - h - 10;
    // Beside the cards, it stays above the action buttons.
    const bottom = beside ? $('actions').getBoundingClientRect().top : innerHeight;
    pop.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, x))}px`;
    pop.style.top = `${Math.max(8, Math.min(bottom - h - 8, y))}px`;
  }

  // An enemy's name, HP and stats, beside it in the arena. No unit: hide it.
  // `box`: where the enemy's figure is on the screen, as its middle, half its width (r) and half its height (h). `avoid`: the same for the acting hero. `note`: why it cannot be hit.
  foe(u, box, { brief = false, note = '', avoid } = {}) {
    const pop = $('foepop');
    pop.hidden = !u;
    if (!u) return;
    const track = el('div', 'track');
    const fill = el('i');
    fill.style.width = `max(2px, ${(100 * u.hp) / u.stats.HP}%)`;
    track.append(fill);
    const hp = el('div', 'num');
    hp.append(statIcon('HP'), el('span', '', `${Math.ceil(u.hp)}/${u.stats.HP}`));
    const stats = el('ul');
    for (const key of ['ATK', 'MAG', 'SPD', 'DEF', 'RES', 'MOV']) {
      const item = el('li');
      item.title = STATS[key].name;
      item.append(statIcon(key), el('span', '', u.stats[key]));
      stats.append(item);
    }
    pop.replaceChildren(el('h2', '', u.name), hp, track, ...(note ? [el('p', '', note)] : []), ...(brief ? [] : [stats]));
    // To the side if possible, away from the markers above and below the enemy. It must not hide the acting hero.
    const { offsetWidth: w, offsetHeight: h } = pop;
    const arena = $('field').getBoundingClientRect();
    const side = box.r + 10;
    const spots = [[box.x + side, box.y - h / 2], [box.x - side - w, box.y - h / 2], [box.x - w / 2, box.y - box.h - 26 - h], [box.x - w / 2, box.y + box.h + 20]]
      .map(([x, y]) => ({ x: Math.max(4, Math.min(arena.right - w - 4, x)), y: Math.max(arena.top + 4, Math.min(arena.bottom - h - 4, y)) }));
    const hidden = (spot, b) => Math.max(0, Math.min(spot.x + w, b.x + b.r) - Math.max(spot.x, b.x - b.r)) * Math.max(0, Math.min(spot.y + h, b.y + b.h) - Math.max(spot.y, b.y - b.h));
    const cost = (spot) => hidden(spot, box) * 2 + hidden(spot, avoid);
    const best = spots.reduce((a, b) => (cost(b) < cost(a) ? b : a));
    pop.style.left = `${best.x}px`;
    pop.style.top = `${best.y}px`;
  }

  // Keeps the numbers in step with the animation, not with the rules engine.
  apply(e) {
    const s = this.shown;
    if (e.type === 'turn') {
      s[e.id].mp = e.mp;
      this.turnsTaken[e.id]++;
    }
    if (e.type === 'cast') {
      s[e.id].mp = e.mp;
      s[e.id].ult = e.ult;
      s.cp = e.cp;
    }
    if (e.type === 'hit') {
      s[e.id].hp = e.hp;
      s[e.id].ult = e.ult;
      s[e.by].ult = e.byUlt;
    }
    if (e.type === 'pickup') Object.assign(s[e.id], { hp: e.hp, mp: e.mp, buff: e.buff });
    if (e.type === 'turn') this.battle.units.forEach((u) => (s[u.id].buff = u.buff));
    this.refresh();
  }

  refresh() {
    const { battle, shown } = this;
    for (const card of $('cards').children) {
      const u = battle.units[card.dataset.id];
      const s = shown[u.id];
      card.classList.toggle('active', battle.activeId === u.id && !battle.result);
      card.classList.toggle('ko', s.hp <= 0);
      const tag = card.querySelector('.tag');
      tag.textContent = s.hp <= 0 ? 'KO' : '';
      // Buffs sit under the bar, each with its turns left.
      const pins = card.querySelector('.pins');
      pins.replaceChildren();
      pins.title = s.hp > 0 && s.buff > 0 ? `${EFFECTS.buff.name}: ${turns(s.buff)} left` : '';
      if (pins.title) {
        const pin = el('span', 'pin');
        pin.append(effectIcon('buff'), el('b', '', s.buff));
        pins.append(pin);
      }
      const full = { hp: u.stats.HP, mp: u.stats.MP };
      for (const key of ['hp', 'mp']) {
        card.querySelector(`.track .${key}`).style.width = s[key] > 0 ? `max(2px, ${(100 * s[key]) / full[key]}%)` : '0';
        card.querySelector(`.num.${key} span`).textContent = Math.floor(s[key]);
      }
      const ult = this.#ultPercent(u.id);
      const gauge = card.querySelector('.gauge');
      gauge.classList.toggle('ready', ult >= 100);
      gauge.querySelector('.fill').style.strokeDasharray = `${ult} 100`;
      gauge.querySelector('.ultn').textContent = ult >= 100 ? 'ULT' : `${ult}%`;
      gauge.title = ult >= 100 ? 'Ultimate ready' : `Ultimate gauge ${ult}%`;
      // The card shows no name, so screen readers get it here. Everyone else finds it in the stats popup.
      const state = s.hp <= 0 ? 'KO' : [`HP ${Math.floor(s.hp)} of ${full.hp}`, `MP ${Math.floor(s.mp)} of ${full.mp}`, gauge.title, pins.title].filter(Boolean).join(', ');
      card.setAttribute('aria-label', `${u.name}: ${state}`);
    }
    const max = battle.rules.cp.max;
    $('cp').replaceChildren(cpSword(shown.cp, max));
    $('cpn').textContent = `${shown.cp}/${max}`;
    this.#stats();
  }

  // Now + the next 8 turns. `percent` previews where the active unit would land.
  // With no action chosen, that is where Wait would put it.
  // Shape tells the sides apart. Only the active unit's own next turn is moved out of line.
  queue(percent = this.battle.active.side === 'hero' ? this.battle.waitPercent() : 100) {
    const { battle } = this;
    const list = $('queue');
    const before = new Map([...this.rows].map(([key, item]) => [key, item.getBoundingClientRect()]));
    const seen = {};
    const rows = new Map();
    // A row belongs to one turn of one unit, so it can glide when that turn changes place.
    const add = (u, label, cls) => {
      seen[u.id] = (seen[u.id] ?? (u.id === battle.activeId ? -1 : 0)) + 1;
      const key = `${u.id}:${this.turnsTaken[u.id] + seen[u.id]}`;
      const item = this.rows.get(key) || this.#queueRow(u);
      item.className = `${u.side} ${cls}`;
      item.querySelector('span').textContent = label;
      rows.set(key, item);
    };
    add(battle.active, 'Now', 'now');
    let marked = false;
    for (const t of battle.forecast(percent)) {
      const mine = t.id === battle.activeId && !marked;
      if (mine) marked = true;
      add(battle.units[t.id], `+${Math.round(t.ticks)}`, mine ? 'mine' : '');
    }
    // A slow action can land beyond the list; show it at the end.
    if (!marked && battle.active.hp > 0) add(battle.active, this.#ticks(battle.active, percent), 'mine');
    list.replaceChildren(...rows.values());
    this.rows = rows;
    if (calm.matches) return;
    for (const item of rows.values()) item.getAnimations().forEach((a) => a.cancel());
    for (const [key, item] of rows) {
      const from = before.get(key);
      const to = item.getBoundingClientRect();
      const dx = from ? from.left - to.left : 0;
      const dy = from ? from.top - to.top : 0;
      if (from && Math.abs(dx) + Math.abs(dy) < 1) continue;
      item.animate(
        from ? [{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }] : [{ opacity: 0 }, { opacity: 1 }],
        { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' },
      );
    }
  }

  // The same number everywhere: how far away the unit's next turn is.
  #ticks(unit, percent) {
    return `+${Math.round(this.battle.delayFor(unit, percent))}`;
  }

  #queueRow(u) {
    if (!this.portraits.has(u.key)) this.portraits.set(u.key, portrait(u.stats, 30).toDataURL());
    const item = el('li');
    const img = el('img');
    img.src = this.portraits.get(u.key);
    img.alt = u.side === 'hero' ? 'Ally' : 'Enemy';
    item.append(img, el('b', '', u.name), el('span'));
    return item;
  }

  actions(selected) {
    const { battle } = this;
    const unit = battle.active;
    const enabled = unit?.side === 'hero' && !battle.result && selected !== undefined;
    const list = unit?.side === 'hero' ? unit.abilities : battle.units[0].abilities;
    const buttons = list.map((a, i) => {
      const reason = enabled ? battle.blockedReason(unit, a) : null;
      const cost = a.mp ? `${a.mp} MP` : a.cp ? `${a.cp} CP` : a.kind === 'ult' ? 'Full gauge' : '+1 CP';
      const b = this.#button(i + 1, KIND[a.kind], enabled ? a.name : '', reason || cost);
      b.disabled = !enabled || Boolean(reason);
      b.classList.add(a.kind);
      b.classList.toggle('on', selected === a.id);
      b.setAttribute('aria-pressed', String(selected === a.id));
      b.addEventListener('click', () => this.handlers.choose(a.id));
      this.#previewOnHover(b, a.delay);
      return b;
    });
    const percent = enabled ? battle.waitPercent() : 60;
    const wait = this.#button(5, 'Wait', 'End turn', enabled ? `Next ${this.#ticks(unit, percent)}` : '');
    wait.disabled = !enabled;
    wait.classList.add('wait');
    wait.addEventListener('click', this.handlers.wait);
    this.#previewOnHover(wait, percent);
    $('actions').replaceChildren(...buttons, wait);
  }

  // Pointing at a button previews its next turn. The buttons are rebuilt on every choice, and a new one can
  // appear under a mouse that has not moved. That must not hide the chosen action.
  #previewOnHover(b, percent) {
    b.addEventListener('pointerenter', (e) => {
      const moved = e.clientX !== this.mouse?.x || e.clientY !== this.mouse?.y;
      if (moved && !b.disabled) this.queue(percent);
    });
    b.addEventListener('pointerleave', () => !b.disabled && this.handlers.previewDefault());
  }

  #button(key, title, name, note) {
    const b = el('button');
    b.type = 'button';
    b.append(el('kbd', '', key), el('b', '', title), el('span', 'nm', name), el('span', 'note', note));
    return b;
  }

  describe(a, unit) {
    const size = { single: `${a.range} m`, circle: `${a.radius} m radius, reach ${a.range} m`, line: `${a.length} m long`, fan: `${a.radius} m, ${a.angle}°` }[a.shape];
    return `${a.name}: ${SHAPE[a.shape].toLowerCase()}, ${size}. ${a.power}% ${a.stat}, next turn ${this.#ticks(unit, a.delay)}.`;
  }

  hint(text, aiming = null) {
    this.aiming = Boolean(aiming);
    $('hint').textContent = text;
    $('aimbar').hidden = !aiming;
    if (!aiming) return;
    $('lock').hidden = !aiming.canLock;
    $('lock').textContent = aiming.lock ? LOCK_LABELS.free : LOCK_LABELS.lock;
    $('confirm').hidden = !aiming.canConfirm;
  }

  // One panel at a time: start, between battles, victory, defeat, help or error.
  panel(name, details) {
    this.openPanel = name;
    if (name) this.closeStats();
    for (const p of document.querySelectorAll('.panel')) p.hidden = p.dataset.panel !== name;
    $('overlay').hidden = !name;
    document.body.classList.toggle('playing', !name || name === 'help');
    if (!name) return;
    const p = document.querySelector(`[data-panel="${name}"]`);
    if (details) p.querySelector('.details').textContent = details;
    p.querySelector('button')?.focus({ preventScroll: true });
  }
}
