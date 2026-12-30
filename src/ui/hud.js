// Everything on top of the battlefield: the cards, the turn order, the party, hints and panels. It also works out where
// the battlefield may use the screen. Texts and numbers come from our own data files.
import { faceOf } from './figures.js';
import { swordHtml } from './sword.js';
import { EFFECTS, STATS, effectIcon, signHtml, statIcon } from './icons.js';

const $ = (id) => document.getElementById(id);
export const KIND = { attack: 'Attack', magic: 'Magic', skill: 'Skill', ult: 'Ultimate' };

// How far an ability reaches: to its target or the middle of its circle. Lines and fans start at the character, so it is their length.
const reachOf = (a) => a.range ?? a.length ?? a.radius;
const heals = (a) => a.target === 'ally';
const shapeText = (a) => ({ single: heals(a) ? 'One ally or yourself' : 'One enemy', line: `Line, ${a.width} m wide`, fan: `Fan, ${a.angle}°`, circle: `Circle, ${a.radius} m radius` })[a.shape];
const costOf = (a) => (a.mp ? [a.mp, 'MP'] : a.cp ? [a.cp, 'CP'] : null);
const costText = (a) => costOf(a)?.join(' ') ?? (a.kind === 'ult' ? 'Full gauge' : '+1 CP');
// The signs and the name on an ability's card. Healing shows the HP sign, and the HP it gives instead of its power.
const signOf = (a) => (heals(a) ? 'HP' : a.kind);
const titleOf = (a) => (heals(a) ? a.name : KIND[a.kind]);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const QUEUE = 8; // how many turns after this one the turn order shows
const calm = matchMedia('(prefers-reduced-motion: reduce)');

function svg(tag, attributes) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

const turns = (n) => `${n} ${n === 1 ? 'turn' : 'turns'}`;

function ultRing() {
  const ring = svg('svg', { viewBox: '0 0 56 56', class: 'ring', 'aria-hidden': 'true' });
  ring.append(...['rail', 'fill'].map((name) => svg('circle', { class: name, cx: 28, cy: 28, r: 25, pathLength: 100 })));
  return ring;
}

export class Hud {
  constructor(handlers) {
    this.handlers = handlers;
    this.zoom = true; // the setting in the Controls panel
    $('signs').innerHTML = `<b>Signs on the cards</b><p>${[['single', 'One target'], ['line', 'Line'], ['fan', 'Fan'], ['circle', 'Circle']].map(([k, t]) => `<span>${signHtml(k)}${t}</span>`).join('')}</p><p><span>${signHtml('ATK')}Power, uses ATK</span><span>${signHtml('MAG')}Power, uses MAG</span><span>${signHtml('HP')}HP healed</span></p>`;
    $('lock').addEventListener('click', handlers.toggleLock);
    $('confirm').addEventListener('click', handlers.confirm);
    $('cancel').addEventListener('click', handlers.cancel);
    $('help').addEventListener('click', handlers.help);
    addEventListener('pointerdown', (e) => {
      if (this.pinned != null && !e.target.closest?.('#cards .hero, #statpop')) this.closeStats();
    });
    addEventListener('pointermove', (e) => (this.mouse = { x: e.clientX, y: e.clientY }));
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
  }

  // Sorts out the screen. Returns what the battlefield needs, see View.layout().
  // Wide: the turn order in a column on the left, the party at the bottom right with the Combat Points above it, the hint at
  // the bottom left. Phone: the turn order in a row on top, everything else stacked below the field.
  layout() {
    const [w, h] = [innerWidth, innerHeight];
    const phone = w < 700;
    const narrow = !phone && w < 1080; // the hint goes above the party, because it does not fit beside it
    this.phone = phone;
    for (const [name, on] of Object.entries({ phone, narrow, mid: !phone && w < 1250, unzoomed: !this.zoom })) document.body.classList.toggle(name, on);
    const party = $('cards').offsetHeight;
    const cards = party + $('cp').offsetHeight + 7;
    const css = { '--cptop': party + (phone ? 12 : 17), '--cardtop': cards + 12, '--partyw': $('cards').offsetWidth + 36, '--cpw': $('cp').offsetWidth + 44 };
    for (const [name, value] of Object.entries(css)) document.body.style.setProperty(name, `${value}px`);
    const left = phone ? 0 : $('queue').offsetWidth + 34;
    let safe;
    if (phone) safe = { x: 6, y: 80, w: w - 12, h: h - 80 - cards - 12 - 122 };
    else {
      const low = cards + 22 + (narrow ? 26 : 0) + (this.zoom ? 0 : 84);
      const row = Math.max(32, Math.min(42, h * 0.054)) + 5;
      safe = { x: 14, y: 14, w: w - 28, h: h - 14 - low, left: { to: left, below: 10 + (QUEUE + 1) * row + 14 } };
    }
    safe.h = Math.max(80, safe.h);
    // In close-up: the free part above the party. The cards get a size that fits, so none can leave the screen.
    const t = phone ? 76 : 16;
    const b = phone ? h - cards - 58 : h - cards - (narrow ? 34 : 22);
    const H = Math.max(120, b - t);
    const room = w - left - (phone ? 0 : 14);
    // The character stands in the middle of the whole screen: two cards on each side, and Move, Wait and Whole field in a row
    // under the feet. Where the cards do not fit beside the turn order, all four lie below the character, as on a phone.
    const gap = 80; // from the middle of the character to the cards
    const free = w / 2 - left - gap - 5; // between the turn order and the inner card
    const split = Math.min(146, free / 2.06, H / 2.6);
    const stack = phone || split < 88;
    const cw = stack ? Math.min(phone ? 92 : 108, (room - 20) / 4) : split;
    document.body.classList.toggle('slim', !phone && cw < 126); // small cards need smaller signs
    const above = H - cw * 1.4 - 58; // above the hand, when it lies below the character
    const zoom = phone ? 56 : Math.max(62, Math.min(90, H / 6.6, w / 15.5));
    const near = { x: w / 2, y: stack ? t + above * 0.54 : t + (H - 62) / 2, scale: Math.max(24, Math.min(zoom, above / 2.1)) };
    const wide = Math.min(room, 4.2 * cw);
    const hand = phone ? { x: 7, w: w - 14 } : { x: Math.max(left, (w - wide) / 2), w: wide };
    this.place = { w, h, cards, safe, near, cw, gap, stack, hand, bottom: b, turned: phone };
    return this.place;
  }

  #card(u) {
    const card = el('div', 'hero');
    card.dataset.id = u.id;
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-describedby', 'statpop');
    // The Ultimate gauge is a ring around the portrait, so it does not read as a third HP or MP bar.
    const gauge = el('div', 'gauge');
    gauge.append(ultRing(), faceOf(u.stats.icon, 64), el('span', 'tag'));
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
    vitals.append(hp, track, mp, el('div', 'pins'));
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

  // The stats popup, above the card.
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
    const x = card.left + card.width / 2 - w / 2;
    const y = card.top - h - 10;
    pop.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, x))}px`;
    pop.style.top = `${Math.max(8, Math.min(innerHeight - h - 8, y))}px`;
  }

  // An enemy's name, HP and stats, beside it in the arena; while healing, an ally's. No unit: hide it.
  // `box`: where the enemy's figure is on the screen, as its middle, half its width (r) and half its height (h).
  // `avoid`: the same for others the panel should not hide, each with `weight`. `note`: why it cannot be hit.
  // On a phone, while aiming, it goes into the bar at the bottom, because a panel would cover someone.
  foe(u, box, { brief = false, note = '', avoid = [], aiming = false, next = '' } = {}) {
    const pop = $('foepop');
    const inBar = Boolean(u && aiming && this.phone);
    if (aiming || inBar) this.#foeInBar(inBar ? u : null, note || next);
    pop.hidden = !u || inBar;
    pop.classList.toggle('ally', u?.side === 'hero');
    if (pop.hidden) return;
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
    const { offsetWidth: w, offsetHeight: h } = pop;
    const { safe } = this.place;
    const top = safe.y - 6;
    const bottom = Math.min(innerHeight - this.place.cards - 20, this.place.bottom);
    const away = 10;
    const spots = [];
    for (const dy of [0, -0.6, 0.6, -1.1, 1.1]) for (const x of [box.x + box.r + away, box.x - box.r - away - w]) spots.push([x, box.y - h / 2 + dy * h]);
    for (const dx of [0, -0.5, 0.5]) for (const y of [box.y - box.h - away - h, box.y + box.h + away + 16]) spots.push([box.x - w / 2 + dx * w, y]);
    const others = [{ ...box, weight: 6 }, ...avoid, ...this.covers().map((c) => ({ x: (c.left + c.right) / 2, y: (c.top + c.bottom) / 2, r: (c.right - c.left) / 2, h: (c.bottom - c.top) / 2, weight: 2 }))];
    const hidden = (spot, b) => Math.max(0, Math.min(spot.x + w, b.x + b.r) - Math.max(spot.x, b.x - b.r)) * Math.max(0, Math.min(spot.y + h, b.y + b.h) - Math.max(spot.y, b.y - b.h));
    const first = safe.left?.to ?? 4; // clear of the turn order
    const best = spots
      .map(([x, y]) => ({ x: Math.max(first, Math.min(innerWidth - w - 4, x)), y: Math.max(top, Math.min(bottom - h, y)) }))
      .map((spot, i) => ({ ...spot, cost: i + others.reduce((sum, b) => sum + b.weight * hidden(spot, b), 0) }))
      .reduce((a, b) => (b.cost < a.cost ? b : a));
    pop.style.left = `${best.x}px`;
    pop.style.top = `${best.y}px`;
  }

  #foeInBar(u, note) {
    if (!u) return void ($('hint').textContent = this.aimHint);
    const name = el('b', '', u.name);
    $('hint').replaceChildren(name, statIcon('HP'), `${Math.ceil(u.hp)}/${u.stats.HP}${note ? `. ${note}` : ''}`);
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
    if (e.type === 'heal') s[e.id].hp = e.hp;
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
      const ult = this.#ultPercent(u.id);
      tag.textContent = s.hp <= 0 ? 'KO' : ult >= 100 ? 'ULT' : `${ult}%`;
      // Buffs sit in a row below the bar, each with its turns left.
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
        card.querySelector(`.num.${key} > span`).textContent = Math.floor(s[key]);
      }
      const gauge = card.querySelector('.gauge');
      gauge.classList.toggle('ready', ult >= 100);
      gauge.querySelector('.fill').style.strokeDasharray = `${ult} 100`;
      gauge.title = ult >= 100 ? 'Ultimate ready' : `Ultimate gauge ${ult}%`;
      // The card shows no name, so screen readers get it here. Everyone else finds it in the stats popup.
      const state = s.hp <= 0 ? 'KO' : [`HP ${Math.floor(s.hp)} of ${full.hp}`, `MP ${Math.floor(s.mp)} of ${full.mp}`, gauge.title, pins.title].filter(Boolean).join(', ');
      card.setAttribute('aria-label', `${u.name}: ${state}`);
    }
    const max = battle.rules.cp.max;
    $('cp').innerHTML = `${swordHtml(shown.cp, max)}<span>${shown.cp}/${max}</span>`;
    $('cp').setAttribute('aria-label', `Combat Points: ${shown.cp} of ${max}`);
    this.#stats();
  }

  // Now + the next turns. `percent`: the delay of the action chosen or pointed at. Without one, the character's own next
  // turn is not known yet and is left out.
  // Shape tells the sides apart. Only the active unit's own next turn is moved out of line.
  queue(percent = this.battle.active.side === 'hero' ? null : 100) {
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
    const count = this.phone ? QUEUE - 1 : QUEUE;
    for (const t of battle.forecast(percent ?? 100, 24).filter((t) => percent !== null || t.id !== battle.activeId).slice(0, count)) {
      const mine = t.id === battle.activeId && !marked;
      if (mine) marked = true;
      add(battle.units[t.id], `+${Math.round(t.ticks)}`, mine ? 'mine' : '');
    }
    // A slow action can land beyond the list; show it at the end.
    if (percent !== null && !marked && battle.active.hp > 0) {
      rows.delete([...rows.keys()].at(-1));
      add(battle.active, this.#ticks(battle.active, percent), 'mine');
    }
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
    const item = el('li');
    item.title = u.name;
    item.setAttribute('aria-label', `${u.name}, ${u.side === 'hero' ? 'ally' : 'enemy'}`);
    const token = el('i');
    token.append(faceOf(u.stats.icon, 34));
    item.append(token, el('b', '', u.name), el('span'));
    return item;
  }

  // ---- The menu around the character in turn ----

  #entries() {
    const { battle } = this;
    const unit = battle.active;
    const gauge = this.#ultPercent(unit.id);
    return [
      ...unit.abilities.map((a) => {
        const reason = battle.blockedReason(unit, a);
        return { kind: a.kind, title: titleOf(a), ability: a, reason, power: heals(a) ? battle.healPower(unit, a) : a.power, note: reason && a.kind === 'ult' ? `${gauge}% full` : reason || costText(a), go: () => this.handlers.choose(a.id) };
      }),
      { kind: 'move', key: 'M', title: 'Move', left: unit.moveLeft > 0.05 ? `${unit.moveLeft.toFixed(1)} m` : '', reason: unit.moveLeft > 0.05 ? null : 'No walking left', note: unit.moveLeft > 0.05 ? `${unit.moveLeft.toFixed(1)} m left` : 'No walking left', go: this.handlers.move },
      { kind: 'wait', key: 5, title: 'Wait', note: 'Ends the turn', delay: battle.waitPercent(), go: this.handlers.wait },
      ...(this.zoom ? [{ kind: 'field', key: 6, title: 'Whole field', note: 'Zoom out', go: this.handlers.field }] : []),
    ];
  }

  // Shows the cards around the character, or round buttons at the bottom when the zoom is off.
  menu(show) {
    const box = $('actions');
    const entries = show ? this.#entries() : [];
    const key = show ? `${this.battle.turns} ${this.zoom}` : null;
    box.className = `${this.zoom ? 'cards' : 'dock'} ${show ? '' : 'off'} ${show && key !== this.dealt ? 'intro' : ''}`;
    // The cards are dealt once per turn. After a look at the whole field they are simply back.
    if (show) this.dealt = key;
    box.replaceChildren(...entries.map((entry, i) => (this.zoom ? this.#actionCard(entry, i) : this.#round(entry, i))));
    return show && this.zoom;
  }

  // Where the buttons lie over the arena.
  covers() {
    if ($('actions').classList.contains('off')) return [];
    return [...$('actions').children].map((b) => {
      const { left, top, width, height } = { left: b.offsetLeft, top: b.offsetTop, width: b.offsetWidth, height: b.offsetHeight };
      return { left: left - 4, right: left + width + 4, top: top - 8, bottom: top + height + 4 };
    });
  }

  #actionCard(entry, i) {
    const { near, cw, gap, stack, hand, bottom } = this.place;
    const { phone } = this;
    const b = this.#button(entry, i);
    const key = phone ? '' : `<span class="k" aria-hidden="true">${entry.key ?? i + 1}</span>`;
    const put = (left, top, width, height) => Object.assign(b.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
    if (entry.ability) {
      const a = entry.ability;
      const h = cw * 1.4;
      const n = i - 1.5;
      const left = stack ? hand.x + (i * (hand.w - cw)) / 3 : i < 2 ? near.x - gap - cw - (1 - i) * cw * 0.98 : near.x + gap + (i - 2) * cw * 0.98;
      put(left, (stack ? bottom - 54 - h - 6 : near.y - h / 2) + n * n * (stack ? 2 : 6), cw, h);
      b.style.setProperty('--turn', `${n * (stack ? 2.5 : 5)}deg`);
      b.style.setProperty('--cw', `${cw}px`);
      const cost = costOf(a);
      const short = cost && (a.mp ? this.battle.active.mp : this.battle.cp) < cost[0];
      b.innerHTML = `<span class="in"><span class="art">${signHtml(signOf(a))}</span><span class="big">${entry.title}</span>
        <span class="facts"><span>${signHtml(a.shape)}${reachOf(a)}<i>m</i></span><span>${signHtml(heals(a) ? 'HP' : a.stat)}${entry.power}</span></span>
        ${cost ? `<span class="cost ${cost[1].toLowerCase()} ${short ? 'short' : ''}">${cost.join(' ')}</span>` : ''}${key}</span>`;
      return b;
    }
    const tw = stack ? (hand.w - 12) / 3 : 166;
    const th = stack ? 46 : 50;
    b.classList.add('tile');
    if (stack) put(hand.x + (i - 4) * (tw + 6), bottom - th - 2, tw, th);
    else put(near.x + (i - 5.5) * (tw + 8) + 4, near.y + Math.max(cw * 0.7 + 26, near.scale * 1.05 + 18), tw, th);
    b.innerHTML = `<span class="in">${key}<span class="big">${entry.title}</span>${entry.left ? `<small>${entry.left}</small>` : ''}</span>`;
    return b;
  }

  #round(entry, i) {
    const b = this.#button(entry, i);
    b.innerHTML = `<span class="ic">${signHtml(entry.ability ? signOf(entry.ability) : entry.kind)}</span><span class="t">${entry.title}</span><span class="k" aria-hidden="true">${entry.key ?? i + 1}</span>`;
    return b;
  }

  #button(entry, i) {
    const b = el('button', entry.kind);
    const a = entry.ability;
    b.type = 'button';
    b.style.setProperty('--n', i);
    if (entry.reason) b.setAttribute('aria-disabled', 'true');
    b.setAttribute('aria-label', a ? `${entry.title}: ${a.name}, ${entry.note}. ${shapeText(a)}, range ${reachOf(a)} m, ${heals(a) ? `heals ${entry.power} HP` : `power ${a.power}`}` : `${entry.title}: ${entry.note}`);
    // Wait has no later step that could show the new turn order, so pointing at it does.
    const look = () => {
      this.tell(entry);
      if (entry.kind === 'wait') this.queue(entry.delay);
    };
    const leave = () => {
      this.handlers.turnHint();
      if (entry.kind === 'wait') this.queue();
    };
    b.addEventListener('click', () => {
      if (entry.reason) return this.tell(entry);
      entry.go();
    });
    b.addEventListener('focus', () => b.matches(':focus-visible') && look());
    b.addEventListener('blur', () => b.isConnected && !b.parentElement.classList.contains('off') && leave());
    // A new card can appear under a mouse that has not moved. That is not pointing at it.
    b.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && (e.clientX !== this.mouse?.x || e.clientY !== this.mouse?.y) && look());
    b.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && b.isConnected && !b.parentElement.classList.contains('off') && leave());
    return b;
  }

  // What a card does or why it cannot be used, in the hint at the bottom. By key as by click.
  tell(entry) {
    if (typeof entry === 'string') entry = this.#entries().find((e) => (e.ability?.id ?? e.kind) === entry);
    const a = entry.ability;
    this.hint('');
    $('hint').append(el('b', '', a ? a.name : entry.title), ` ${entry.note}${a ? `. ${shapeText(a)}` : ''}${a && heals(a) ? `, heals ${entry.power} HP` : ''}`);
  }

  // The chosen action cuts across the screen while the camera pulls back. It blocks no click and adds no waiting.
  cutIn(ability) {
    if (calm.matches || !this.zoom) return;
    const cut = $('cut');
    cut.className = ability.kind;
    cut.replaceChildren(el('i'), el('b', '', ability.name));
    cut.getBoundingClientRect(); // starts the animation again
    cut.classList.add('go');
  }

  // ---- The bar at the bottom ----

  #bar(plain, what = '', small = '', icon = '') {
    $('bar').className = plain ? 'plain' : '';
    $('what').innerHTML = icon && signHtml(icon);
    if (what) $('what').append(el('span', '', what));
    if (small) $('what').lastChild.append(el('small', '', small));
  }

  #buttons({ back = '', key = '', lock = null, use = null }) {
    $('cancel').hidden = !back;
    $('cancel').replaceChildren(back, el('kbd', '', key));
    $('lock').hidden = lock === null;
    $('lock').replaceChildren(lock ? 'Free aim' : 'Lock on', el('kbd', '', 'Q'));
    $('confirm').hidden = use === null;
    $('confirm').disabled = !use;
  }

  // Only a line of text.
  hint(text) {
    this.aiming = false;
    this.#bar(true);
    this.#buttons({});
    $('hint').textContent = text;
  }

  // The whole field is in view, to walk or only to look, with a way back to the cards.
  fieldBar(text, walking) {
    this.hint(text);
    this.#bar(false, walking ? 'Move' : 'Whole field', '', walking ? 'move' : 'field');
    this.#buttons({ back: 'Back to actions', key: walking ? 'Esc' : '6' });
  }

  aim(ability, text, { lock, canLock, canConfirm }) {
    this.aiming = true;
    this.aimHint = text;
    this.#bar(false, ability.name, costText(ability), signOf(ability));
    this.#buttons({ back: 'Back', key: 'Esc', lock: canLock ? lock : null, use: canConfirm });
    $('hint').textContent = text;
  }

  setZoom(on) {
    this.zoom = on;
    $('zoom').setAttribute('aria-checked', on);
    $('zoom').textContent = on ? 'On' : 'Off';
  }

  // One panel at a time: start, between battles, victory, defeat, help or error.
  panel(name, details) {
    this.openPanel = name;
    if (name) this.closeStats();
    for (const p of document.querySelectorAll('.panel')) p.hidden = p.dataset.panel !== name;
    $('overlay').hidden = !name;
    if (!name) return;
    const p = document.querySelector(`[data-panel="${name}"]`);
    if (details) p.querySelector('.details').textContent = details;
    p.querySelector('button:not(#zoom)')?.focus({ preventScroll: true });
  }
}
