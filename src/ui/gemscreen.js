// The gem screen, open at any time between battles: four character boards with three gem slots each, and the bag with the gems found so far.
// Pick a gem, look at what it would change, then pick a slot. Works by mouse, touch and keyboard.
import { fitHero, missing, placeGem, pointsOf, statsWith } from '../engine/gems.js';
import { faceOf } from './figures.js';
import { SIGN, gemHtml, gemLabel, gemName, linesHtml, moveFocus, signed } from './gemview.js';
import { signHtml } from './icons.js';

const KIND = { magic: 'Magic', skill: 'Skill', ult: 'Ultimate' };

export class GemScreen {
  constructor(root, data, { done, changed = () => {} }) {
    Object.assign(this, { root, data, done, changed });
    this.one = data.rules.party[0]; // on a phone: the character whose board is open
    root.addEventListener('click', (e) => this.#click(e.target.closest('[data-do]'), e));
    // Pointing at a slot or moving the keyboard focus to it shows what would change.
    const look = (e) => {
      const slot = e.target.closest?.('.slot');
      if (e.type === 'pointerover' && e.pointerType !== 'mouse') return;
      this.#look(slot ? { key: slot.dataset.key, slot: Number(slot.dataset.slot) } : null);
      const row = e.target.closest?.('.ability');
      if (row) this.#say(this.#about(row.dataset.ability));
    };
    root.addEventListener('pointerover', look);
    root.addEventListener('focusin', look);
    root.addEventListener('keydown', (e) => this.#key(e));
  }

  // `data`: the numbers of this run, with the skill tree in them. `back`: where the button leads, in words.
  open(data, party, { back = 'Back to the map' } = {}) {
    Object.assign(this, { data, party, back, picked: null, looking: null, sure: null });
    this.message = party.bag.length ? 'Pick a gem, then pick a slot.' : 'Your bag is empty.';
    this.root.scrollTop = 0;
    this.#draw();
  }

  focus() {
    (this.root.querySelector('.bag .gem') ?? this.root.querySelector('#fight')).focus({ preventScroll: true });
  }

  // ---- What the gems do ----

  #hero(key) {
    return this.party.heroes.find((h) => h.key === key);
  }

  #nameOf(gem) {
    return gemName(this.data, gem);
  }

  #label(gem) {
    return gemLabel(this.data, gem);
  }

  // The gem picked: { gem, from: null for the bag, or { key, slot } }.
  get #pick() {
    if (this.picked === null) return null;
    const gem = this.party.bag.find((g) => g.id === this.picked);
    if (gem) return { gem, from: null };
    for (const { key, slots } of this.party.heroes) {
      const slot = slots.findIndex((g) => g?.id === this.picked);
      if (slot >= 0) return { gem: slots[slot], from: { key, slot } };
    }
    return null;
  }

  // The slots of a character if the picked gem went to `to`, or null if nothing would change there.
  #slotsAfter(key, to) {
    const pick = this.#pick;
    if (!pick || !to ) return null;
    const slots = [...this.#hero(key).slots];
    const other = this.#hero(to.key).slots[to.slot];
    if (pick.from?.key === key) slots[pick.from.slot] = other;
    if (to.key === key) slots[to.slot] = pick.gem;
    return slots.some((g, i) => g !== this.#hero(key).slots[i]) ? slots : null;
  }

  // Where the picked gem would go if this character were chosen: the slot pointed at, or else the first empty one.
  #target(key) {
    if (this.looking) return this.looking;
    const slot = this.#hero(key).slots.indexOf(null);
    return slot < 0 || this.#pick?.from ? null : { key, slot };
  }

  #about(id) {
    const a = this.data.abilities[id];
    const cost = a.mp ? `${a.mp} MP` : a.cp ? `${a.cp} CP` : 'full gauge';
    return `${a.name}, ${KIND[a.kind]}, ${cost}. ${a.text}.`;
  }

  // ---- Actions ----

  #click(button, e) {
    if (!button || button.disabled) return;
    const { do: what, key, slot, id } = button.dataset;
    if (what === 'fight') return this.done();
    if (what === 'who') this.one = key;
    else if (what === 'ability') return this.#say(this.#about(button.dataset.ability));
    else if (what === 'gem') this.#pickGem(Number(id));
    else if (what === 'slot') this.#useSlot(key, Number(slot), e.pointerType === 'touch');
    else if (what === 'out') this.#takeOut();
    this.#draw();
    if (what === 'slot' || what === 'out') this.changed();
  }

  #pickGem(id) {
    const same = this.picked === id;
    this.#letGo();
    this.picked = same ? null : id;
    this.message = same ? 'Pick a gem, then pick a slot.' : 'Pick a slot for it.';
  }

  #letGo() {
    Object.assign(this, { picked: null, looking: null, sure: null });
  }

  #useSlot(key, slot, touch) {
    const pick = this.#pick;
    const there = this.#hero(key).slots[slot];
    if (!pick) {
      this.#letGo();
      if (there) {
        this.picked = there.id;
        this.message = 'Pick another slot to move it, or take it out.';
      } else this.message = 'Pick a gem in the bag first.';
      return;
    }
    if (there === pick.gem) {
      this.#letGo();
      this.message = 'Pick a gem, then pick a slot.';
      return;
    }
    // A finger cannot point first. A swap shows its result, and the second tap does it.
    if (touch && there && this.sure !== `${key} ${slot}`) {
      this.sure = `${key} ${slot}`;
      this.looking = { key, slot };
      this.message = `Tap again to swap with ${this.#label(there)}.`;
      return;
    }
    const had = this.#abilities(key);
    if (pick.from) placeGem(this.party, pick.from.key, pick.from.slot);
    placeGem(this.party, key, slot, pick.gem.id);
    if (pick.from && there) placeGem(this.party, pick.from.key, pick.from.slot, there.id);
    this.#letGo();
    const { name } = this.data.units[key];
    const now = this.#abilities(key);
    const names = (ids) => ids.map((id) => this.data.abilities[id].name).join(', ');
    const [won, lost] = [now.filter((id) => !had.includes(id)), had.filter((id) => !now.includes(id))];
    this.message = [won.length && `${name} unlocked ${names(won)}.`, lost.length && `${name} lost ${names(lost)}.`].filter(Boolean).join(' ') || `${name} has ${this.#nameOf(pick.gem)}.`;
  }

  #abilities(key) {
    const points = pointsOf(this.data, key, this.#hero(key).slots);
    return this.data.units[key].gemAbilities.filter((id) => !missing(points, this.data.abilities[id].needs));
  }

  #takeOut() {
    const { from, gem } = this.#pick;
    placeGem(this.party, from.key, from.slot);
    this.#letGo();
    this.message = `${this.#nameOf(gem)} is back in the bag.`;
  }

  // ---- Keyboard ----

  #key(e) {
    if (e.key === 'Escape' && this.picked !== null) {
      this.#letGo();
      this.message = 'Pick a gem, then pick a slot.';
      this.#draw();
      e.preventDefault();
      return;
    }
    moveFocus(this.root, e);
  }

  // ---- Drawing ----

  #look(slot) {
    if (this.looking?.key === slot?.key && this.looking?.slot === slot?.slot) return;
    this.looking = this.#pick ? slot : null;
    for (const { key } of this.party.heroes) this.#drawPreview(key);
  }

  #say(text) {
    this.root.querySelector('#gemtext').textContent = text;
  }

  #draw() {
    const { data, party, root } = this;
    const focus = root.contains(document.activeElement) ? document.activeElement.dataset.focus : null;
    const scrolled = root.querySelector('.bag')?.scrollLeft ?? 0;
    const pick = this.#pick;
    const { elements } = data.gems;
    root.innerHTML = `
      <header><h1 id="gemtitle">Gems</h1><span class="no">Combine them in a shop or a forge</span>
        <button type="button" id="fight" data-do="fight" data-focus="fight">${this.back}</button></header>
      <div class="tabs" role="group" aria-label="Characters">${party.heroes.map(({ key }) => `<button type="button" data-do="who" data-key="${key}" data-focus="who ${key}" aria-pressed="${key === this.one}" aria-label="${data.units[key].name}"></button>`).join('')}</div>
      <div class="boards">${party.heroes.map(({ key, slots }) => `<section class="board ${key === this.one ? 'one' : ''}" data-board="${key}" aria-label="${data.units[key].name}">
        <div class="head"><span class="who"></span><h2>${data.units[key].name}</h2></div>
        <div class="slots">${slots.map((gem, i) => `<button type="button" class="slot ${gem ? 'full' : ''} ${gem?.greater ? 'greater' : ''}" data-do="slot" data-key="${key}" data-slot="${i}" data-focus="${key} ${i}" aria-pressed="${Boolean(gem && gem.id === this.picked)}" aria-label="${data.units[key].name}, slot ${i + 1}: ${gem ? this.#label(gem) : 'empty'}">${gem ? gemHtml(gem) + linesHtml(gem) : '<span class="hole" aria-hidden="true"></span>'}</button>`).join('')}</div>
        <div class="preview"></div></section>`).join('')}</div>
      <div class="tray"><p id="gemtext" role="status"></p>
        <div class="tools">${pick?.from ? '<button type="button" data-do="out" data-focus="out">Take out</button>' : ''}</div>
        <div class="bag" role="group" aria-label="Bag">${[...party.bag].sort((a, b) => Object.keys(elements).indexOf(a.el) - Object.keys(elements).indexOf(b.el) || b.level - a.level || a.id - b.id).map((gem) => `<button type="button" class="gem ${gem.stats.length > 3 ? 'wide' : ''} ${gem.greater ? 'greater' : ''}" data-do="gem" data-id="${gem.id}" data-focus="gem ${gem.id}" aria-pressed="${gem.id === this.picked}" aria-label="${this.#label(gem)}">${gemHtml(gem)}<span class="el">${elements[gem.el]}</span>${linesHtml(gem)}</button>`).join('') || '<p>The bag is empty.</p>'}</div>
      </div>`;
    root.querySelector('.bag').scrollLeft = scrolled;
    for (const { key } of party.heroes) {
      const { icon } = data.units[key];
      root.querySelector(`.tabs [data-key="${key}"]`).append(faceOf(icon, 40));
      root.querySelector(`[data-board="${key}"] .who`).append(faceOf(icon, 44));
      this.#drawPreview(key);
    }
    this.#say(pick && !this.message.includes(this.#nameOf(pick.gem)) ? `${this.#label(pick.gem)}. ${this.message}` : this.message);
    if (focus) (root.querySelector(`[data-focus="${focus}"]`) ?? root.querySelector('.bag .gem') ?? root.querySelector('#fight')).focus({ preventScroll: true });
  }

  // Stats and abilities of one character, with what the picked gem would change.
  #drawPreview(key) {
    const { data } = this;
    const hero = this.#hero(key);
    const after = this.#slotsAfter(key, this.#target(key));
    const [now, then] = [hero.slots, after ?? hero.slots];
    const [points, points2] = [now, then].map((slots) => pointsOf(data, key, slots));
    const [stats, stats2] = [now, then].map((slots) => statsWith(data, key, slots));
    const fit = fitHero(data, { ...hero, slots: then });
    const statHtml = data.gems.stats.map((stat) => {
      const by = Math.round((stats2[stat] - stats[stat]) * 10) / 10;
      const title = stat === 'HP' ? `HP ${fit.hp} of ${fit.maxHp}` : stat === 'MP' ? `MP ${fit.mp} of ${fit.maxMp}` : stat;
      return `<li class="${by > 0 ? 'more' : by < 0 ? 'less' : ''}" title="${title}">${signHtml(stat)}<span>${stat}</span><b>${stats2[stat]}</b>${by ? `<em>${signed(by)}</em>` : ''}</li>`;
    }).join('');
    const rows = data.units[key].gemAbilities.map((id) => {
      const { name, needs, kind } = data.abilities[id];
      const [gap, gap2] = [missing(points, needs), missing(points2, needs)];
      const state = !gap && gap2 ? 'lose' : gap && !gap2 ? 'win' : !gap ? 'on' : gap2 === 1 ? 'close' : '';
      const text = { lose: 'Loses', win: 'Unlocks', on: 'Unlocked', close: '1 point away' }[state] ?? `${gap2} points away`;
      // One stone per point. The Ultimates need too many for that and show numbers.
      const stone = (el, has) => `<i class="${el} ${has ? 'has' : ''}">${signHtml(SIGN[el])}</i>`;
      const pips = Object.entries(needs).map(([el, n]) => (kind === 'ult' ? `${stone(el, points2[el] > 0)}<span>${Math.min(n, points2[el])}/${n}</span>` : Array.from({ length: n }, (_, i) => stone(el, i < points2[el])).join(''))).join('');
      const words = Object.entries(needs).map(([el, n]) => `${n} ${data.gems.elements[el]}`).join(' and ');
      return `<li><button type="button" tabindex="-1" class="ability ${state} ${kind}" data-do="ability" data-ability="${id}" data-focus="${key} ${id}" aria-label="${name}, ${KIND[kind]}, needs ${words}: ${text}"><b>${name}</b><span class="pips" aria-hidden="true">${pips}</span><small>${{ on: '✓', win: '+ New', lose: '− Lost', close: '1 more' }[state] ?? ''}</small></button></li>`;
    }).join('');
    const box = this.root.querySelector(`[data-board="${key}"]`);
    box.classList.toggle('changing', Boolean(after));
    const html = `<ul class="stats">${statHtml}</ul><ul class="abilities">${rows}</ul>`;
    const target = box.querySelector('.preview');
    if (target.dataset.html === html) return;
    target.dataset.html = html;
    target.innerHTML = html;
  }
}
