// The panels around the battlefield. All text goes in with textContent.
import { STATS, statIcon } from './icons.js';
import { drawSprite } from './sprites.js';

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
const CARD_STATS = ['ATK', 'MAG', 'SPD', 'DEF', 'RES', 'MOV'];

function portrait(stats, size) {
  const c = el('canvas', 'portrait');
  c.width = c.height = size * 2;
  c.style.width = c.style.height = `${size}px`;
  drawSprite(c.getContext('2d'), stats, size * 0.94, size, size * 0.62, stats.side === 'hero' ? 0 : Math.PI);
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
  }

  setBattle(battle, total) {
    this.battle = battle;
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

  #card(u) {
    const card = el('div', 'hero');
    card.dataset.id = u.id;
    const head = el('div', 'head');
    head.append(portrait(u.stats, 34), el('b', '', u.name), el('span', 'tag'));
    card.append(head);
    for (const [key, label] of [['hp', 'HP'], ['mp', 'MP'], ['ult', 'ULT']]) {
      const row = el('div', `bar ${key}`);
      const track = el('span', 'track');
      track.append(el('i'));
      const name = el('span', 'k', label);
      if (key !== 'ult') name.prepend(statIcon(label));
      row.append(name, track, el('span', 'v'));
      card.append(row);
    }
    const stats = el('ul', 'stats');
    for (const key of CARD_STATS) {
      const item = el('li');
      item.dataset.stat = key;
      item.title = `${STATS[key].name} (${key})`;
      item.setAttribute('aria-label', `${STATS[key].name} ${u.stats[key]}`);
      item.append(statIcon(key), el('span', '', u.stats[key]));
      stats.append(item);
    }
    card.append(stats);
    return card;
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
      card.classList.toggle('buffed', s.hp > 0 && s.buff > 0);
      card.querySelector('.tag').textContent = s.hp <= 0 ? 'KO' : s.buff > 0 ? `+20% (${s.buff})` : '';
      const full = { hp: u.stats.HP, mp: u.stats.MP, ult: battle.rules.ult.max };
      for (const key of ['hp', 'mp', 'ult']) {
        const row = card.querySelector(`.${key}`);
        row.querySelector('i').style.width = `${(100 * s[key]) / full[key]}%`;
        row.querySelector('.v').textContent = Math.floor(s[key]);
        row.classList.toggle('full', key === 'ult' && s.ult >= full.ult);
      }
    }
    const max = battle.rules.cp.max;
    $('cp').replaceChildren(...Array.from({ length: max }, (_, i) => el('i', i < shown.cp ? 'on' : '')));
    $('cpn').textContent = `${shown.cp}/${max}`;
  }

  // Now + the next 8 turns. `percent` previews where the active unit would land.
  // Shape tells the sides apart. Only the active unit's own next turn is moved out of line.
  queue(percent = 100) {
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
    if (!marked && battle.active.hp > 0) add(battle.active, `+${Math.round(battle.delayFor(battle.active, percent))}`, 'mine');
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
      b.addEventListener('pointerenter', () => !b.disabled && this.queue(a.delay));
      return b;
    });
    const percent = enabled ? battle.waitPercent() : 60;
    const wait = this.#button(5, 'Wait', 'End turn', enabled ? `Delay ${percent}%` : '');
    wait.disabled = !enabled;
    wait.classList.add('wait');
    wait.addEventListener('click', this.handlers.wait);
    wait.addEventListener('pointerenter', () => !wait.disabled && this.queue(percent));
    for (const b of [...buttons, wait]) b.addEventListener('pointerleave', () => !b.disabled && this.handlers.previewDefault());
    $('actions').replaceChildren(...buttons, wait);
  }

  #button(key, title, name, note) {
    const b = el('button');
    b.type = 'button';
    b.append(el('kbd', '', key), el('b', '', title), el('span', 'nm', name), el('span', 'note', note));
    return b;
  }

  describe(a) {
    const size = { single: `${a.range} m`, circle: `${a.radius} m radius, reach ${a.range} m`, line: `${a.length} m long`, fan: `${a.radius} m, ${a.angle}°` }[a.shape];
    return `${a.name}: ${SHAPE[a.shape].toLowerCase()}, ${size}. ${a.power}% ${a.stat}, delay ${a.delay}%.`;
  }

  hint(text, aiming = null) {
    $('hint').textContent = text;
    $('aimbar').hidden = !aiming;
    if (!aiming) return;
    $('lock').hidden = !aiming.canLock;
    $('lock').textContent = aiming.lock ? 'Free aim (Q)' : 'Lock on (Q)';
    $('confirm').hidden = !aiming.canConfirm;
  }

  // One panel at a time: start, between battles, victory, defeat, help or error.
  panel(name, details) {
    this.openPanel = name;
    for (const p of document.querySelectorAll('.panel')) p.hidden = p.dataset.panel !== name;
    $('overlay').hidden = !name;
    document.body.classList.toggle('playing', !name || name === 'help');
    if (!name) return;
    const p = document.querySelector(`[data-panel="${name}"]`);
    if (details) p.querySelector('.details').textContent = details;
    p.querySelector('button')?.focus({ preventScroll: true });
  }
}
