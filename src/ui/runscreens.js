// The screens around the battles, after the Designer's mockup: main menu, map, shop, forge, rewards, run end and skill tree. They only
// draw and report presses; the rules are in src/run/. Every button carries data-do. What only changes the picture (a dialog, the gems
// on the bench, the chosen upgrade) is decided here, the rest in flow.js.
import { fitHero, stackStats } from '../engine/gems.js';
import { tiersOf } from '../run/tree.js';
import { drawFigure, faceOf } from './figures.js';
import { gemLabel, gemName, LEVEL, lineOf, moveFocus, SIGN } from './gemview.js';
import { sign } from './signs.js';

export const STOP = { battle: 'Battle', elite: 'Elite battle', boss: 'Boss', shop: 'Shop', forge: 'Forge', camp: 'Camp', event: 'Event' };
const COLOR = { battle: '#d9553c', elite: '#a8325a', shop: '#f2c037', forge: '#f08a3c', event: '#9a78e8', camp: '#58bd70', boss: '#d9553c' };
const STAGE = ['A toy world', 'The rules change', 'The living room, almost'];
const TINT = { P: '#f7b7a8', S: '#b9d3f8', G: '#f8e0a0', T: '#d5dadb', L: '#b6dfbf' };
// The skill tree: side of the trunk, row in the crown and colour of each character.
const BRANCH = { melee: [-1, 0, '#d9553c'], tank: [-1, 1, '#e79a13'], shouta: [1, 0, '#3f84d8'], nana: [1, 1, '#9068e0'] };
const s = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;

// A command: light words. [what, text, sign, small text, more attributes, off]
const words = (list) => `<div class="words">${list.filter(Boolean).map(([what, text, ic, small = '', more = '', off]) => `<button type="button" class="word" data-do="${what}" data-focus="${what} ${more.replaceAll('"', '')}" ${more} ${off ? 'disabled' : ''}>${ic ? sign(ic) : ''}<span>${text}</span>${small ? `<small>${small}</small>` : ''}</button>`).join('')}</div>`;
const button = (what, text, cls = 'go', more = '') => `<button type="button" class="${cls}" data-do="${what}" data-focus="${what} ${more.replaceAll('"', '')}" ${more}>${text}</button>`;
const head = (title, sub = '') => `<header class="head"><h1>${title}</h1>${sub ? `<span>${sub}</span>` : ''}</header>`;
const foot = (hint, list) => `<div class="foot"><p class="hint" role="status">${hint}</p>${words(list)}</div>`;
const stone = (g) => `<span class="stone ${g.el} ${g.greater ? 'greater' : ''}"><svg viewBox="0 0 52 56" aria-hidden="true"><path d="M26 2L49 15V41L26 54L3 41V15Z"/><path class="dark" d="M26 2L49 15V41L26 54Z"/></svg><span class="mark">${sign(SIGN[g.el])}<b>${LEVEL[g.level]}</b></span></span>`;
const lines = (g) => `<span class="lines ${g.stats.length > 3 ? 'many' : ''}">${g.stats.map((l) => `<small class="${l.v < 0 ? 'less' : ''}">${lineOf(l)}</small>`).join('')}</span>`;
const anvil = (f) => { const c = f.closed ? 5 : f.uses, cracks = ['M100 40l-8 16 10 10', 'M150 36l6 18-9 12 4 12', 'M72 38l10 12', 'M178 40l-10 14 6 8', 'M124 60l-8 18 12 12-6 14'].slice(0, c).map((d) => `<path d="${d}" fill="none" stroke="#17120e" stroke-width="4"/>`).join('');
  const body = (id) => `<g clip-path="url(#${id})"><path d="M10 34H70V26H200V34H232Q222 62 160 72V98L190 118V140H66V118L96 98V72Q24 66 10 34Z" fill="#77858b" stroke="#2a190b" stroke-width="5" stroke-linejoin="round"/><path d="M128 26H200V34H232Q222 62 160 72V98L190 118V140H128Z" fill="#33210f" opacity=".28"/><path d="M72 32H198" stroke="#c9d4d6" stroke-width="5"/>${cracks}</g>`;
  return `<svg viewBox="0 0 244 150" role="img" aria-label="${f.closed ? 'Broken anvil' : `Anvil, used ${f.uses} times`}"><defs><clipPath id="anvil-l"><path d="M0 0H128L116 50L132 90L120 150H0Z"/></clipPath><clipPath id="anvil-r"><path d="M128 0H244V150H120L132 90L116 50Z"/></clipPath></defs><g ${f.closed ? 'transform="translate(-6 8) rotate(-9 100 140)"' : ''}>${body('anvil-l')}</g><g ${f.closed ? 'transform="translate(8 8) rotate(10 150 140)"' : ''}>${body('anvil-r')}</g></svg>`; };

const pieces = {};
function piece(icon) {
  if (pieces[icon]) return pieces[icon];
  const c = document.createElement('canvas');
  c.width = 480;
  c.height = 400;
  drawFigure(c.getContext('2d'), icon, 240, 352, 160, { density: 1 });
  return (pieces[icon] = c.toDataURL());
}
const faces = {};
const face = (icon) => (faces[icon] ??= faceOf(icon, 90).toDataURL());

export class RunScreens {
  // `act(what, dataset)`: called for every press that is not only about the picture.
  constructor(root, data, act) {
    Object.assign(this, { root, data, act, picked: [], line: null, asking: null });
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-do]');
      if (b && !b.disabled && !this.walking) this.#press(b);
    });
    root.addEventListener('keydown', (e) => moveFocus(root.querySelector('.dialog') ?? root, e));
    addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !root.offsetParent && getComputedStyle(root).display === 'none' || document.querySelector('.story') || this.walking) return;
      if (this.asking) this.#ask(null);
      else if (this.name === 'map') this.#ask('pause');
    });
    new ResizeObserver(() => this.#size() && this.redraw()).observe(root);
  }

  #press(b) {
    const what = b.dataset.do;
    if (what === 'ask') return this.#ask(b.dataset.ask);
    if (what === 'ask-no') return this.#ask(null);
    if (what === 'pick') return this.#pick(Number(b.dataset.id));
    if (what === 'unslot') return this.#bench(this.picked.filter((_, i) => i !== Number(b.dataset.k)));
    if (what === 'swap') return this.#bench(this.picked.toReversed());
    if (what === 'mode') {
      this.mode = b.dataset.k;
      return this.#bench([]);
    }
    if (what === 'fuse') {
      this.fuse = !this.fuse;
      return this.#bench([]);
    }
    if (what === 'line') {
      this.line = Number(b.dataset.line);
      return this.redraw('');
    }
    if (what === 'node') {
      this.node = b.dataset.i;
      return this.redraw();
    }
    if (what === 'go') return this.#walk(b);
    this.act(what, b.dataset);
  }

  // The pieces walk to the stop before it opens.
  async #walk(b) {
    if (!calm()) {
      this.walking = true;
      const pieces = this.root.querySelector('.pieces');
      Object.assign(pieces.style, { left: b.style.left, top: b.style.top });
      await new Promise((r) => setTimeout(r, 520));
      this.walking = false;
    }
    this.act('go', b.dataset);
  }

  #ask(name) {
    this.asking = name;
    this.redraw();
    if (name) this.root.querySelector('.dialog button')?.focus({ preventScroll: true });
  }

  #bench(picked) {
    Object.assign(this, { picked, line: null });
    this.redraw('');
  }

  // Draws a screen: 'menu', 'map', 'found', 'shop', 'forge', 'end' or 'tree'. `info` is what it shows.
  show(name, info = {}) {
    Object.assign(this, { name, info, picked: [], line: null, node: null, mode: 'combine', fuse: false, asking: info.asking ?? null, note: info.note ?? '' });
    this.#size();
    this.#draw(true);
    (this.root.querySelector('.dialog button') ?? this.root.querySelector('[data-first]') ?? this.root.querySelector('.go:not(:disabled)') ?? this.root.querySelector('button:not(:disabled)'))?.focus({ preventScroll: true });
  }

  // The same screen again after a change, with the keyboard focus where it was.
  redraw(note) {
    if (!this.name) return;
    if (note !== undefined) this.note = note;
    const focus = this.root.contains(document.activeElement) ? document.activeElement.dataset.focus : null;
    const scrolled = this.root.querySelector('.bag');
    const [x, y] = [scrolled?.scrollLeft, scrolled?.scrollTop];
    this.#draw();
    const bag = this.root.querySelector('.bag');
    if (bag && x !== undefined) Object.assign(bag, { scrollLeft: x, scrollTop: y });
    if (focus !== null) ([...this.root.querySelectorAll('button:not(:disabled)')].find((b) => b.dataset.focus === focus) ?? this.root.querySelector('.dialog button, [data-first], .go:not(:disabled)') ?? this.root.querySelector('button:not(:disabled)'))?.focus({ preventScroll: true });
  }

  pop(id) {
    this.root.querySelector(`.plot [data-i="${id}"]`)?.classList.add('pop');
  }

  // Returns whether the size changed.
  #size() {
    const [w, h] = [this.root.clientWidth, this.root.clientHeight];
    if (!w || (w === this.w && h === this.h)) return false;
    Object.assign(this, { w, h, phone: w < 700, middle: w >= 700 && w < 1100, low: h < 640 && w >= 700 });
    for (const [name, on] of Object.entries({ ph: this.phone, md: this.middle, lw: this.low })) this.root.classList.toggle(name, on);
    return true;
  }

  #draw(fresh = false) {
    const { cls, html, box } = this[`_${this.name}`](this.info);
    const dialog = this.asking ? this.#dialog(this.asking) : box;
    this.root.innerHTML = `<div class="screen ${cls} ${fresh ? 'deal' : ''}" ${dialog ? 'inert' : ''}>${html}</div>${dialog ? `<div class="dialog">${dialog}</div>` : ''}`;
  }

  // ---- Parts ----

  #coins(run) {
    return `<div class="coins" title="Coins" aria-label="${s(run.state.coins, 'coin')}">${sign('coin')}<b>${run.state.coins}</b></div>`;
  }

  #party(run) {
    return `<div class="party" aria-label="Characters">${run.state.party.heroes.map((hero) => {
      const h = fitHero(run.data, hero);
      const { name, icon } = run.data.units[h.key];
      return `<div class="hero" role="img" title="${name}: ${h.hp} of ${h.maxHp} HP, ${h.mp} of ${h.maxMp} MP" aria-label="${name}: ${h.hp} of ${h.maxHp} HP, ${h.mp} of ${h.maxMp} MP"><div class="gauge"><img src="${face(icon)}" alt=""></div><div class="bars"><div class="num ${h.hp <= h.maxHp * 0.3 ? 'low' : ''}">${sign('HP')}<b>${h.hp}</b></div><div class="track"><i class="hp" style="width:${(100 * h.hp) / h.maxHp}%"></i><i class="mp" style="width:${(100 * h.mp) / h.maxMp}%"></i></div><div class="num mp">${sign('MP')}<b>${h.mp}</b></div></div></div>`;
    }).join('')}</div>`;
  }

  // A picture of the room. On a phone the drawn ones show the part around the table.
  #scene(name) {
    const html = this.info.picture(name);
    return `<div class="scene" aria-hidden="true">${html.startsWith('<svg') ? html.replace(/viewBox="[^"]*"/, this.phone ? 'viewBox="520 60 720 640"' : 'viewBox="0 0 1280 760"').replace(/ preserveAspectRatio="[^"]*"/, '').replace('<svg', `<svg preserveAspectRatio="${this.phone ? 'xMidYMid' : 'xMaxYMid'} slice"`) : html}</div>`;
  }

  // ---- Dialogs ----

  #dialog(name) {
    const { info } = this;
    const panel = (title, html, cls = '') => `<section class="panel ${cls}" role="dialog" aria-modal="true" aria-label="${title}"><h1>${title}</h1>${html}</section>`;
    const back = (text) => button('ask-no', text, 'plain');
    if (name === 'fresh') return panel('New run?', `<p>Your saved run ends here. You keep its EXP for the skill tree.</p>${button('fresh-yes', 'New run')}${back('Cancel')}`, 'ask');
    if (name === 'restart') {
      const again = info.story.menuState().restart;
      return panel(again.button, `<p>${again.confirm}</p>${button('restart-yes', again.yes)}${back(again.no)}`, 'ask');
    }
    if (name === 'comics') return panel('Comics', `<p>Watch again what you have seen.</p><div class="list">${info.story.comics().map((c) => (c.seen ? button('watch', c.title, '', `data-id="${c.id}"`) : '<button type="button" disabled>Not seen yet</button>')).join('')}</div>${back('Close')}`);
    if (name === 'pause') return panel('Menu', `<p>Saved after your last stop.</p>${button('ask-no', 'Back to the map')}<div class="list">${button('settings', 'Controls and settings', '')}${button('menu', 'Save and quit', '')}${button('ask', 'Give up this run<small>You keep its EXP</small>', '', 'data-ask="giveup"')}</div>`);
    if (name === 'giveup') return panel('Give up?', `<p>This run ends here. You keep the EXP of the battles you won.</p>${button('giveup', 'Give up', 'go bad')}${back('Cancel')}`, 'ask');
    if (name === 'how') return panel('How a run works', `<ul class="howto"><li><b>Road</b>Pick your way on the map. Win gems and coins, and beat the boss of each stage.</li><li><b>Gems</b>Place them on your characters under Gems. You can change them any time on the map.</li><li><b>Fight</b>Move, then pick a card and a target. The list on the left shows who acts next.</li><li><b>Last</b>HP and MP do not come back after a battle. Shops, camps and some events restore them.</li><li><b>Again</b>A lost run is over, but its EXP makes the next one easier.</li></ul>${button('ask-no', 'Got it')}`);
    const { unlockAll } = info.run.state.party;
    const tool = (text, more) => button('test', text, '', more);
    return panel('Test tool', `<p>Only in test versions.</p><div class="list two">${[1, 2, 3].map((k) => tool(`Stage ${k}`, `data-t="stage" data-n="${k}"`)).join('')}${tool('+100 coins', 'data-t="coins"')}${tool('+6 gems', 'data-t="gems"')}${tool(`All abilities: ${unlockAll ? 'on' : 'off'}`, 'data-t="unlock"')}${tool('+10 skill points', 'data-t="points"')}${tool('Win the run', 'data-t="win"')}${tool('Lose the run', 'data-t="lose"')}</div>${back('Close')}`);
  }

  // ---- Main menu ----

  _menu({ story, run, progress, works }) {
    const menu = story.menuState();
    return {
      cls: 'menu',
      html: `${this.#scene(menu.picture)}<div class="calm"></div><nav class="side" aria-label="Main menu"><h1 class="logo">Project T</h1>
        ${run ? button('continue', `Continue<small>${run.state.over ? 'You won. See how it ends' : `Stage ${run.state.stage}, stop ${run.state.road.length + (run.state.stop ? 0 : 1)}`}</small>`) : button('new', menu.button)}
        ${words([['tree', 'Skill tree', 'tree', progress.points ? s(progress.points, 'point') : ''], ['ask', 'Comics', 'book', '', 'data-ask="comics"'], ['settings', 'Settings', 'gear'], run && !run.state.over && ['ask', 'New run', 'event', '', 'data-ask="fresh"'], menu.restart && ['ask', menu.restart.button, 'wait', '', 'data-ask="restart"']])}</nav>
        <div class="page says"><p>${menu.line}</p></div><p class="fine">${works ? 'Saved on this device only' : 'This browser does not allow saving. Your run is lost when you close the page.'} · <span>${__VERSION__}</span></p>`,
    };
  }

  // ---- Map ----

  // The board lies on the table: far edge narrow, near edge wide. Phones see it from the short side, like the battlefield.
  _map({ run, channel }) {
    const { phone, w: W, h: H } = this;
    const { map, road, stage, party } = run.state;
    const choices = run.choices();
    const n = map.cols.length;
    const big = n > 6;
    const lanes = Math.max(...map.cols.map((c) => c.length));
    const box = phone ? { t: 66, b: H - 212, w: W * 0.97, d: big ? 3.6 : 2.6 } : { t: 78, b: H - 142, w: Math.min(W * 0.93, 1500), d: 4.2 };
    const near = 1 / (box.d - 1);
    const far = 1 / box.d;
    // Board place (0 to 1 each way) to screen: [x, y, scale]
    const P = (x, y) => {
      const k = 1 / (box.d - y);
      return [W / 2 + (x - 0.5) * box.w * (k / near), box.t + ((k - far) / (near - far)) * (box.b - box.t), k / near];
    };
    const at = (x, y) => (phone ? P(y, 1 - x) : P(x, y));
    const gap = { 1: 0, 2: 0.42, 3: 0.305 }[lanes] ?? (phone ? 0.24 : 0.235);
    const place = (c, i) => {
      const k = map.cols[c].length;
      const x = (big ? 0.1 : 0.13) + (c / (n - 1)) * (big ? 0.81 : 0.75);
      const off = (((c * 7 + i * 13) % 5) - 2) * 0.012;
      return at(x + off * 0.5, k === 1 ? 0.53 : 0.5 + (i - (k - 1) / 2) * gap + (lanes > 3 ? 0.015 : 0.03) + off);
    };
    const shape = (points, a) => `<path d="M${points.map((p) => P(...p).slice(0, 2).map((v) => v.toFixed(1)).join(' ')).join('L')}Z" ${a}/>`;
    const ring = (x, y, r, k) => shape(Array.from({ length: 40 }, (_, i) => {
      const t = i * 0.15708;
      return [x + r * (0.8 + 0.12 * Math.sin(3 * t + k)) * Math.cos(t), y + r * 1.5 * (0.8 + 0.12 * Math.cos(2 * t + k)) * Math.sin(t)];
    }), 'fill="none" stroke="#a99370" stroke-width="2" opacity=".7"');
    const inset = (m) => [[m * 0.6, m], [1 - m * 0.6, m], [1 - m * 0.6, 1 - m], [m * 0.6, 1 - m]];
    const [e1, e2] = [P(0, 1), P(1, 1)];
    const cur = road.length - 1;
    const here = cur >= 0 ? place(cur, road[cur]) : at(phone ? -0.035 : big ? 0.015 : 0.03, big && lanes === 3 ? 0.69 : 0.56);
    const path = ([c, a, b]) => {
      const p = place(c, a);
      const r = place(c + 1, b);
      const walked = road[c] === a && road[c + 1] === b;
      const open = c === cur && a === road[cur];
      const d = phone ? `M${p[0]} ${p[1]}C${p[0]} ${(p[1] + r[1]) / 2} ${r[0]} ${(p[1] + r[1]) / 2} ${r[0]} ${r[1]}` : `M${p[0]} ${p[1]}C${(p[0] + r[0]) / 2} ${p[1]} ${(p[0] + r[0]) / 2} ${r[1]} ${r[0]} ${r[1]}`;
      const wide = 13 * p[2];
      return `<path d="${d}" fill="none" stroke="#33210f" stroke-width="${wide + 5}"/><path d="${d}" fill="none" stroke="${walked ? '#1fb3a2' : '#fffaf0'}" stroke-width="${wide}"/>${walked ? '' : `<path d="${d}" fill="none" stroke="${open ? '#1fb3a2' : '#c9b68e'}" stroke-width="${open ? 5 : 3}" stroke-dasharray="3 11" stroke-linecap="round"/>`}`;
    };
    const stops = map.cols.flatMap((col, c) => col.map((kind, i) => {
      const [x, y, z] = place(c, i);
      const done = road[c] === i;
      const can = c === cur + 1 && choices.includes(i);
      const gone = !done && c <= cur;
      const o = place(c ? c - 1 : 1, Math.min(i, map.cols[c ? c - 1 : 1].length - 1));
      const step = phone ? Math.abs(y - o[1]) * 1.2 : Math.abs(x - o[0]) * 0.88;
      const full = z * (phone ? 0.8 : W > 1100 ? 1.12 : 0.95) * (big ? (lanes > 3 ? 0.8 : 0.88) : 1);
      const wide = kind === 'boss' ? 132 * full : Math.min(92 * full, Math.max(step, 34));
      return `<button type="button" class="stop ${kind} ${done ? 'done' : ''} ${can ? 'can' : ''} ${gone ? 'gone' : ''}" data-do="go" data-i="${i}" data-focus="go ${c} ${i}" ${can ? '' : 'disabled'} ${can && i === choices[0] ? 'data-first' : ''} style="left:${x}px;top:${y}px;width:${wide}px;--c:${COLOR[kind]};z-index:${Math.round(y)}" aria-label="${STOP[kind]}, step ${c + 1}${done ? ', done' : ''}">
        <svg viewBox="0 0 100 ${kind === 'boss' ? 74 : 70}" aria-hidden="true"><ellipse class="ring" cx="50" cy="34" rx="48" ry="31"/><path d="M8 34V44A42 25 0 0 0 92 44V34Z" class="rim"/><ellipse cx="50" cy="34" rx="42" ry="25" class="top"/></svg>${kind === 'boss' ? `<img src="${piece('crown')}" alt="">` : `<i>${sign(kind)}</i>`}<b>${STOP[kind].replace(' battle', '')}</b></button>`;
    })).join('');
    const hint = this.note || (cur < 0 ? (choices.length > 1 ? 'Pick where your road starts.' : 'Pick the first space.') : choices.length > 1 ? 'Pick the next space. Your road splits here.' : 'Pick the next space.');
    return {
      cls: `map ${big ? 'long' : ''}`,
      html: `<svg class="board" width="${W}" height="${H}" aria-hidden="true">
        <path d="M${e1[0] + 8} ${e1[1]}L${e2[0] + 26} ${e2[1]}V${e2[1] + 34}H${e1[0] + 20}Z" fill="#1c0f05" opacity=".4"/><path d="M${e1[0]} ${e1[1]}H${e2[0]}V${e2[1] + 18}H${e1[0]}Z" fill="#b8ab8c" stroke="#33210f" stroke-width="2"/>
        ${shape(inset(0), 'fill="#1f4a42" stroke="#33210f" stroke-width="3"')}${shape(inset(0.022), 'fill="none" stroke="#c9a24a" stroke-width="2"')}${shape(inset(0.045), 'fill="#c3b297" stroke="#33210f" stroke-width="2"')}
        ${[[0.2, 0.25, 0.07], [0.2, 0.25, 0.12], [0.2, 0.25, 0.17], [0.72, 0.72, 0.06], [0.72, 0.72, 0.12], [0.72, 0.72, 0.18], [0.5, 0.4, 0.05], [0.5, 0.4, 0.1]].map((r, i) => ring(...r, i < 3 ? 1 : i < 6 ? 2 : 4)).join('')}
        ${map.edges.map(path).join('')}</svg>${stops}
        <div class="pieces" style="left:${here[0]}px;top:${here[1]}px;--s:${here[2] * (phone ? 0.72 : 1) * (big ? 0.8 : 1)}">${[['staff', -21, -9], ['shield', 17, -10], ['sword', -2, 0], ['wand', 36, 2]].map(([k, x, y]) => `<img src="${piece(k)}" alt="" style="--x:${x}px;--y:${y}px">`).join('')}</div>
        ${head(`Stage ${stage}`, STAGE[stage - 1])}${this.#coins(run)}${this.#party(run)}
        ${foot(hint, [['gems', 'Gems', 'gem', `${party.bag.length} in the bag`], ['ask', 'Menu', 'gear', '', 'data-ask="pause"'], channel !== 'release' && ['ask', 'Test tool', '', '', 'data-ask="tools"']])}`,
    };
  }

  // What a battle or an event gave, over the map.
  _found(info) {
    const { title, text, gems = [], coins = 0 } = info;
    const box = `<section class="panel broad" role="dialog" aria-modal="true" aria-label="${title}"><h1>${title}</h1>
      ${gems.length || coins ? `<div class="loot">${coins ? `<div class="found coin">${sign('coin')}<b>${coins > 0 ? '+' : '−'}${Math.abs(coins)}</b><span>coins</span></div>` : ''}${gems.map((g) => `<div class="found ${g.stats.length > 3 ? 'wide' : ''}" aria-label="${gemLabel(this.data, g)}">${stone(g)}<b>${gemName(this.data, g)}</b>${lines(g)}</div>`).join('')}</div>` : ''}
      ${button('leave', 'Back to the map')}${gems.length ? button('gems', 'Place gems', 'plain') : ''}<p class="keep">${text}</p></section>`;
    return { ...this._map(info), box };
  }

  // ---- Shop ----

  _shop(info) {
    if (this.fuse) return this._forge(info);
    const { run } = info;
    const { stop, coins, stage } = run.state;
    const { percent } = this.data.run.shop.rest;
    const n = stop.shelf.length + 1;
    const card = (i, { what, more = '', label, price, sold, color, art, title, small }) => `<button type="button" class="card ${sold ? 'sold' : ''}" data-do="${what}" ${more} data-focus="${what} ${i}" style="--c:${color};--turn:${(((i / (n - 1)) * 2 - 1) * 3).toFixed(1)}deg;--n:${i}" ${sold ? 'disabled' : ''} aria-label="${label}, ${sold ? 'sold' : `${price} coins`}"><span class="in"><span class="cost ${price > coins ? 'short' : ''}">${sign('coin')}${price}</span>${art}<b>${title}</b>${small}${sold ? `<em>${sold}</em>` : ''}</span></button>`;
    const cards = [
      card(0, { what: 'rest', label: `Rest, ${percent}% HP and MP for everyone`, price: run.restPrice, sold: !stop.rest && 'Used', color: '#bfe9dc', art: `<span class="art both">${sign('HP')}${sign('MP')}</span>`, title: 'Rest', small: `<small>${percent}% HP and MP for everyone</small>` }),
      ...stop.shelf.map((o, i) => card(i + 1, { what: 'buy', more: `data-i="${i}"`, label: gemLabel(this.data, o.gem), price: o.price, sold: o.sold && 'Sold', color: TINT[o.gem.el], art: `<span class="art gemart">${stone(o.gem)}</span>`, title: gemName(this.data, o.gem), small: lines(o.gem) })),
    ];
    return {
      cls: 'shop wood',
      html: `${head('Shop', `Stage ${stage}`)}<div class="hand ${n > 4 ? 'five' : ''}">${cards.join('')}</div>${this.#coins(run)}${this.#party(run)}
        ${foot(this.note || 'Pick a card to buy it.', [['fuse', 'Combine gems', 'gem', `${run.combinePrice} coins`], stop.rerolls && ['reroll', 'Reroll', '', `${run.rerollPrice} coins`, '', coins < run.rerollPrice], ['leave', 'Leave', '']])}`,
    };
  }

  // ---- Forge, and the shop's safe version of it ----

  #pick(id) {
    const { run } = this.info;
    if (this.#combining && this.picked.length === 1 && run.canCombine(this.picked[0], id)) this.#bench([...this.picked, id]);
    else this.#bench([id]);
  }

  get #combining() {
    return this.fuse || this.mode === 'combine';
  }

  _forge({ run }) {
    const { data, fuse } = this;
    const { stop, coins, party } = run.state;
    const combining = this.#combining;
    const risk = fuse ? 0 : run.risk;
    const closed = Boolean(stop.closed);
    const [a, b] = this.picked.map((id) => party.bag.find((g) => g.id === id));
    const out = combining && a && b ? { el: a.el, level: a.level + 1, greater: a.greater || b.greater, stats: stackStats(data, a, b) } : null;
    const ok = combining ? out && (!fuse || coins >= run.combinePrice) : a && this.line !== null;
    const slot = (g, k, label) => `<button type="button" class="slot ${g ? 'full' : ''} ${g?.stats.length > 3 ? 'lots' : ''}" data-do="unslot" data-k="${k}" data-focus="unslot ${k}" ${g ? '' : 'disabled'} aria-label="${label}: ${g ? gemLabel(data, g) : 'empty'}">${g ? `${stone(g)}<b>${gemName(data, g)}</b>${lines(g)}` : `<span class="hole"></span><b>${label}</b>`}${g && k === 1 && !fuse ? `<em class="risk ${risk ? 'on' : ''}">${risk ? 'Lost if it breaks' : 'Safe now'}</em>` : ''}</button>`;
    const usable = (g) => !combining || (a && !b ? run.canCombine(a.id, g.id) : party.bag.some((o) => run.canCombine(g.id, o.id)));
    const order = Object.keys(data.gems.elements);
    const bag = party.bag.filter((g) => !this.picked.includes(g.id)).sort((x, y) => order.indexOf(x.el) - order.indexOf(y.el) || y.level - x.level || x.id - y.id);
    const status = this.note || (closed ? 'The anvil broke. This forge is closed.' : !party.bag.length ? 'Your bag is empty. Gems in slots are not shown here: take them out first, under Gems.' : fuse && out && coins < run.combinePrice ? `You need ${s(run.combinePrice - coins, 'more coin')}.` : combining ? 'Pick two gems of the same element and level.' : 'Pick a gem from your bag.');
    return {
      cls: `forge wood ${closed ? 'broken' : ''}`,
      html: `${head(fuse ? 'Combine gems' : 'Forge', fuse ? 'Never breaks' : '')}
        ${fuse ? '' : `<div class="modes" role="group" aria-label="What to do">${[['combine', 'Combine two gems'], ['reforge', 'Reforge one line']].map(([k, t]) => `<button type="button" class="word" data-do="mode" data-k="${k}" data-focus="mode ${k}" aria-pressed="${this.mode === k}">${t}</button>`).join('')}</div>`}
        <div class="bench ${[a, b, out].some((g) => g?.stats.length > 3) ? 'lots' : ''}">${combining ? `${slot(a, 0, 'First gem')}<div class="between"><span class="plus">+</span>${out && !fuse ? '<button type="button" class="word swap" data-do="swap" data-focus="swap">Swap</button>' : ''}</div>${slot(b, 1, 'Second gem')}<span class="plus">=</span><div class="slot out ${out ? 'full' : ''} ${out?.stats.length > 3 ? 'lots' : ''}">${out ? `${stone(out)}<b>${gemName(data, out)}</b>${lines(out)}` : '<span class="hole"></span><b>New gem</b>'}</div>`
          : `${slot(a, 0, 'Gem')}<div class="pickline">${a ? `<p>Which line do you want to draw again?</p>${a.stats.map((l, i) => `<button type="button" data-do="line" data-line="${i}" data-focus="line ${i}" aria-pressed="${this.line === i}">${lineOf(l)}</button>`).join('')}` : '<p>Pick a gem. Then pick the line you do not like.</p>'}</div>`}</div>
        <div class="anvil">${fuse ? '' : anvil(stop)}<div class="strike"><button type="button" class="go" data-do="${combining ? 'combine' : 'reforge'}" data-focus="strike" ${ok && !closed ? '' : 'disabled'}>${combining ? 'Combine' : 'Reforge'}${fuse ? `<small>${sign('coin')}${run.combinePrice}</small>` : ''}</button>${fuse || closed ? '' : `<p class="chance ${risk ? 'on' : ''}"><b>${risk}%</b> ${risk ? (combining ? 'chance that the anvil breaks and the second gem is lost' : 'chance that the anvil breaks. The gem survives') : 'chance to break. This use is safe'}</p>`}</div></div>
        <div class="tray"><p role="status">${status}</p><div class="bag" role="group" aria-label="Bag">${bag.map((g) => `<button type="button" class="gem ${g.stats.length > 3 ? 'wide' : ''}" data-do="pick" data-id="${g.id}" data-focus="pick ${g.id}" ${closed || !usable(g) ? 'disabled' : ''} aria-label="${gemLabel(data, g)}">${stone(g)}${lines(g)}</button>`).join('')}</div></div>
        ${this.#coins(run)}${foot('', [fuse ? ['fuse', 'Back to the shop', ''] : ['leave', 'Leave', ''], ['gems', 'Gems', 'gem']])}`,
    };
  }

  // ---- The end of a run: EXP. The picture behind it is the menu's next picture. ----

  _end({ won, given, stage, stops, exp, points, progress, counts, story }) {
    const worth = this.data.run.exp;
    const rows = [['battle', 'Battles', counts.battle, worth.battle], ['elite', 'Elites', counts.elite, worth.elite], ['boss', 'Bosses', counts.boss, worth.boss]];
    const sum = rows.reduce((t, [, , n, e]) => t + n * e, 0) + (won ? worth.win : 0);
    const row = (ic, text, small, value) => `<li>${sign(ic)}<span>${text}</span><small>${small}</small><b>${value}</b></li>`;
    const goal = this.#goal(progress);
    return {
      cls: 'menu result',
      html: `${this.#scene(story.menuState().picture)}<div class="calm"></div><div class="side"><h1 class="logo">${won ? 'Run won' : 'Run over'}</h1><p class="where">${won ? 'All three stages' : `${given ? 'Given up in stage' : 'Stage'} ${stage}, stop ${stops}`}</p>
        <ul>${rows.map(([ic, text, n, e]) => row(ic, text, `${n} × ${e}`, n * e)).join('')}${won ? row('HP', 'Run won', '', worth.win) : ''}${exp > sum ? row('tree', 'Least for a run', '', `+${exp - sum}`) : ''}<li class="sum"><span>EXP</span><b>${exp}</b></li></ul>
        <p class="got">+${s(points, 'skill point')}</p>${this.phone ? goal : ''}${button('tree', 'Skill tree')}${words([['menu', 'Main menu', '']])}</div>${this.phone ? '' : goal}`,
    };
  }

  // What the points are good for: the next upgrade, and the way to the milestone. The reason to play again.
  #goal(progress) {
    const { data } = this;
    const { milestoneCost, tiers } = data.run.tree;
    const t = tiersOf(data, progress).findIndex((x) => !x.done);
    if (t < 0) return '<section class="goal"><b>The skill tree is full</b></section>';
    const tier = tiersOf(data, progress)[t];
    const left = tier.need - tier.have;
    const next = left > 0 && tiers[t].upgrades.find((u) => !progress.tree.includes(u.id));
    return `<section class="goal" aria-label="What comes next">${next ? `<div class="nextup"><img src="${face(data.units[next.who].icon)}" alt=""><p><small>Next upgrade, ${progress.points ? 'you can take it now' : '1 point'}</small><b>${next.text}</b></p></div>` : ''}<div class="nextup">${sign('tree')}<p><small>Milestone, ${left > 0 ? s(left, 'more upgrade') : progress.points >= milestoneCost ? 'you can take it now' : `${milestoneCost} points`}</small><b>${tiers[t].milestone.text}</b></p></div>
      <div class="toNext"><i><u style="width:${(100 * progress.exp) / data.run.exp.perPoint}%"></u></i><small>${progress.exp} of ${data.run.exp.perPoint} EXP to the next point</small></div></section>`;
  }

  // ---- Skill tree ----

  // One tree on the board, three crowns from bottom to top. A crown turns green when its tier opens, so the tree grows from run to run.
  _tree({ progress, run }) {
    const { data, phone, low, middle, w: W, h: H } = this;
    const { tiers, milestoneCost } = data.run.tree;
    const { perPoint } = data.run.exp;
    const state = tiersOf(data, progress);
    const { points } = progress;
    const side = phone ? 0 : middle ? 250 : 310;
    const w = W - (phone ? 16 : 36 + side + 14);
    const h = H - (phone ? 58 + 224 : low ? 118 : 128);
    const cx = w / 2;
    const tip = phone ? 34 : 50;
    const base = phone ? 40 : low ? 44 : 74;
    const th = (h - tip - base) / 3;
    const wide = w > 700;
    const label = wide && th > 124;
    const core = wide ? 58 : 27;
    const top = (t) => h - base - (t + 1) * th;
    const half = (t, f) => w * (wide ? [0.44, 0.42, 0.4] : [0.465, 0.46, 0.455])[t] * (0.74 + 0.26 * f);
    const disc = wide ? Math.min(66, th * 0.4) : Math.min(44, (half(2, 0.3) - core) / 3);
    const rows = [label ? 0.3 : 0.34, label ? 0.73 : 0.78];
    const spot = (t, who, k) => {
      const [sx, r] = BRANCH[who];
      const step = (half(t, rows[r]) - core - disc * 0.12) / 3;
      return [cx + sx * (core + step * (k + 0.5)), top(t) + th * rows[r]];
    };
    const now = Math.max(0, state.findIndex((t) => !t.done));
    const picked = this.node ?? (state[now].ready || state[now].done ? tiers[now].milestone.id : tiers[now].upgrades.find((u) => !progress.tree.includes(u.id)).id);

    const crown = (t) => {
      const a = top(t);
      const b = a + th;
      const k = th * 0.1;
      const leaf = (sx) => `M${cx} ${a - (t === 2 ? tip * 0.7 : 0)}L${cx + sx * half(t, 0) * (t === 2 ? 0.8 : 0.9)} ${a + (t === 2 ? th * 0.08 : 0)}L${cx + sx * half(t, 1)} ${b - k}L${cx + sx * half(t, 1) * 0.8} ${b + k * 0.5}L${cx + sx * half(t, 1) * 0.55} ${b - k * 0.3}L${cx + sx * half(t, 1) * 0.28} ${b + k * 0.8}L${cx} ${b}Z`;
      return `<g class="crown ${state[t].open ? 'open' : ''}"><path d="${leaf(-1)}"/><path d="${leaf(1)}" class="shade2"/><path d="${leaf(-1)}${leaf(1)}" class="line"/></g>`;
    };
    const nodes = tiers.map((tier, t) => data.rules.party.map((who) => tier.upgrades.filter((u) => u.who === who).map((u, k) => {
      const on = progress.tree.includes(u.id);
      const { open } = state[t];
      const [x, y] = spot(t, who, k);
      return `<button type="button" class="node ${on ? 'on' : !open ? 'shut' : points ? 'can' : 'free'}" data-do="node" data-i="${u.id}" data-focus="node ${u.id}" aria-pressed="${picked === u.id}" aria-label="${data.units[who].name}: ${u.text}${on ? ', learned' : open ? '' : ', locked'}" style="left:${x}px;top:${y}px;width:${disc}px;--c:${BRANCH[who][2]}"><svg viewBox="0 0 100 78" aria-hidden="true"><ellipse class="ring" cx="50" cy="39" rx="49" ry="37"/><path d="M8 34V46A42 29 0 0 0 92 46V34Z" class="rim"/><ellipse cx="50" cy="35" rx="42" ry="29" class="top"/></svg><i>${sign(u.sign)}</i>${label ? `<b>${u.short ?? u.text}</b>` : ''}</button>`;
    }).join('')).join('')).join('');
    const names = tiers.map((_, t) => data.rules.party.map((who) => {
      const [sx, r, color] = BRANCH[who];
      const y = top(t) + th * rows[r];
      const { name, icon } = data.units[who];
      return wide ? `<img class="who" src="${face(icon)}" alt="" title="${name}" style="left:${cx + sx * (half(t, rows[r]) + 27)}px;top:${y}px;border-color:${color}">` : `<span class="who" style="left:${spot(t, who, 1)[0]}px;top:${y - disc * 0.38 - 7}px">${name}</span>`;
    }).join('')).join('');
    const mw = wide ? Math.min(88, th * 0.55) : 48;
    const stars = tiers.map(({ milestone }, t) => {
      const { have, need, open, ready, done } = state[t];
      const arc = Array.from({ length: need }, (_, i) => {
        const [a, b] = [0.12, 0.88].map((f) => -Math.PI / 2 + ((i + f) * 2 * Math.PI) / need);
        return `<path d="M${50 + 45 * Math.cos(a)} ${50 + 45 * Math.sin(a)}A45 45 0 0 1 ${50 + 45 * Math.cos(b)} ${50 + 45 * Math.sin(b)}" class="${i < have ? 'on' : ''}"/>`;
      }).join('');
      return `<button type="button" class="milestone ${done ? 'got' : ready ? 'ready' : open ? '' : 'shut'}" data-do="node" data-i="${milestone.id}" data-focus="node ${milestone.id}" aria-pressed="${picked === milestone.id}" aria-label="Milestone ${t + 1}: ${milestone.text}, ${Math.min(have, need)} of ${need} upgrades" style="left:${cx}px;top:${top(t) + (t === 2 ? 0 : th * 0.04)}px;width:${mw}px;height:${mw}px"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="48" class="back"/>${done ? '' : arc}<path d="M50 ${done ? 14 : 24}L58 41L77 43L63 56L67 75L50 65L33 75L37 56L23 43L42 41Z" class="star"/></svg>${done || !open ? '' : `<b>${Math.min(have, need)}/${need}</b>`}</button>`;
    }).join('');

    // The card of the thing you picked
    const t = tiers.findIndex((tier) => tier.milestone.id === picked || tier.upgrades.some((u) => u.id === picked));
    const { have, need, open, ready, done } = state[t];
    const shut = `Tier ${t + 1} is still closed. Take milestone ${t} first.`;
    const learn = (text, off) => `<button type="button" class="go" data-do="learn" data-id="${picked}" data-focus="learn" ${off ? 'disabled' : ''}>${text}</button>`;
    let card;
    if (tiers[t].milestone.id === picked) {
      const left = need - have;
      card = `<span class="ico star">${sign('RES')}</span><div><small>Milestone ${t + 1}, for everyone</small><h2>${tiers[t].milestone.text}</h2></div><p>${done ? 'Yours in every run.' : !open ? shut : left > 0 ? `${s(left, 'more upgrade')} in this tier.` : 'All upgrades you need are there.'}${!done && t < 2 ? ` It also opens tier ${t + 2}.` : ''}</p>${learn(done ? 'Taken' : `Take it<small>${milestoneCost} points</small>`, !ready || points < milestoneCost)}`;
    } else {
      const u = tiers[t].upgrades.find((x) => x.id === picked);
      const on = progress.tree.includes(picked);
      const { name, icon } = data.units[u.who];
      card = `<img class="ico" src="${face(icon)}" alt="" style="border-color:${BRANCH[u.who][2]}"><div><small>${name}, tier ${t + 1}</small><h2>${u.text}</h2></div><p>${on ? 'Yours in every run.' : !open ? shut : have >= need ? 'Not needed for the milestone any more.' : `Brings you closer to the milestone: ${have} of ${need}.`}</p>${learn(on ? 'Learned' : 'Learn<small>1 point</small>', on || !open || !points)}`;
    }
    return {
      cls: 'tree wood',
      html: `${head('Skill tree', phone ? '' : 'Kept between runs')}<div class="points">${sign('tree')}<b>${points}</b><span>point${points === 1 ? '' : 's'} to spend<small><i style="width:${(100 * progress.exp) / perPoint}%"></i></small>${progress.exp} of ${perPoint} EXP to the next</span></div>
        <div class="plot" style="width:${w}px;height:${h}px"><svg width="${w}" height="${h}" aria-hidden="true"><ellipse cx="${cx}" cy="${h - base * 0.2}" rx="${w * 0.3}" ry="${base * 0.16}" fill="#a08a63" opacity=".6"/><path d="M${cx - core * 0.5} ${top(2)}L${cx - core * 0.75} ${h - base * 0.2}H${cx + core * 0.75}L${cx + core * 0.5} ${top(2)}Z" fill="#8a5a33" stroke="#33210f" stroke-width="3"/><path d="M${cx} ${top(2)}V${h - base * 0.2}H${cx + core * 0.75}L${cx + core * 0.5} ${top(2)}Z" fill="#33210f" opacity=".25"/>${[0, 1, 2].map(crown).join('')}${phone || low ? '' : [['sword', -150], ['shield', -92], ['staff', 92], ['wand', 150]].map(([k, x]) => `<image href="${piece(k)}" x="${cx + x - 42}" y="${h - 73.6}" width="84" height="70"/>`).join('')}</svg>${names}${nodes}${stars}</div>
        <section class="info" aria-live="polite" ${phone ? '' : `style="width:${side}px"`}>${card}</section>
        ${phone ? '' : `<section class="gifts" style="width:${side}px" aria-label="Milestones"><h2>Milestones</h2>${tiers.map(({ milestone }, k) => `<button type="button" class="${state[k].done ? 'have' : ''}" data-do="node" data-i="${milestone.id}" data-focus="gift ${milestone.id}" aria-pressed="${picked === milestone.id}"><i>${state[k].done ? '✓' : state[k].open ? `${Math.min(state[k].have, need)}/${state[k].need}` : sign('lock')}</i><span>${milestone.text}</span></button>`).reverse().join('')}</section>`}
        ${foot(phone ? '' : run ? 'New upgrades count from your next run.' : 'Pick any upgrade of an open tier.', [['tree-back', 'Main menu', '']])}`,
    };
  }
}
