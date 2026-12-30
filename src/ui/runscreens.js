// The screens around the battles: main menu, map, shop, forge, camp, rewards, run end and skill tree. They only draw and report presses;
// the rules are in src/run/. Every button carries data-do, and flow.js decides what happens.
import { fitHero } from '../engine/gems.js';
import { nextGoal, tiersOf, whyNot } from '../run/tree.js';
import { faceOf } from './figures.js';
import { gemHtml, gemLabel, gemName, lineOf, linesHtml, moveFocus } from './gemview.js';
import { sign } from './signs.js';

export const STOP = { battle: 'Battle', elite: 'Elite battle', boss: 'Boss', shop: 'Shop', forge: 'Forge', camp: 'Camp', event: 'Event' };
const s = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const button = (what, text, { cls = '', off = false, more = '' } = {}) => `<button type="button" class="${cls}" data-do="${what}" data-focus="${what} ${more}" ${more} ${off ? 'disabled' : ''}>${text}</button>`;

export class RunScreens {
  // `act(what, dataset)`: called for every press.
  constructor(root, data, act) {
    Object.assign(this, { root, data, picked: [], line: null, asking: null });
    this.faces = {};
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-do]');
      if (!b || b.disabled) return;
      if (b.dataset.do === 'pick') return this.#pick(Number(b.dataset.id));
      if (b.dataset.do === 'line') {
        this.line = Number(b.dataset.line);
        return this.redraw();
      }
      act(b.dataset.do, b.dataset);
    });
    root.addEventListener('keydown', (e) => moveFocus(root, e));
  }

  // Draws a screen: 'menu', 'map', 'shop', 'forge', 'camp', 'found', 'event', 'end' or 'tree'. `info` is what it shows.
  show(name, info = {}) {
    Object.assign(this, { name, info, picked: [], line: null, note: info.note ?? '' });
    this.#draw();
    this.root.scrollTop = 0;
    this.root.closest('#overlay').scrollTop = 0;
    (this.root.querySelector('[data-first]') ?? this.root.querySelector('button.go:not(:disabled)') ?? this.root.querySelector('button:not(:disabled)'))?.focus({ preventScroll: true });
  }

  // The same screen again after a change, with the keyboard focus where it was.
  redraw(note) {
    if (note !== undefined) this.note = note;
    const focus = this.root.contains(document.activeElement) ? document.activeElement.dataset.focus : null;
    this.#draw();
    if (focus !== null) ([...this.root.querySelectorAll('button:not(:disabled)')].find((b) => b.dataset.focus === focus) ?? this.root.querySelector('button.go:not(:disabled)') ?? this.root.querySelector('button:not(:disabled)'))?.focus({ preventScroll: true });
  }

  #draw() {
    this.root.className = `panel at-${this.name}`;
    this.root.innerHTML = this[`_${this.name}`](this.info);
    for (const box of this.root.querySelectorAll('[data-face]')) box.append(faceOf(this.data.units[box.dataset.face].icon, 48));
  }

  // ---- Parts ----

  #head(title, sub = '', right = '') {
    return `<header><h1>${title}</h1>${sub ? `<span class="no">${sub}</span>` : ''}<span class="right">${right}</span></header>`;
  }

  #coins(run) {
    return `<span class="coins" title="Coins" aria-label="${s(run.state.coins, 'coin')}">${sign('coin')}${run.state.coins}</span>`;
  }

  #say() {
    return `<p class="note" role="status">${this.note}</p>`;
  }

  #party(run) {
    return `<ul class="party" aria-label="The party">${run.state.party.heroes.map((hero) => {
      const h = fitHero(run.data, hero);
      const bar = (cls, now, max, word) => `<span class="track ${cls}" title="${word} ${now} of ${max}"><i style="width:${(100 * now) / max}%"></i></span><b>${now}<small>/${max} ${word}</small></b>`;
      return `<li><span class="who" data-face="${h.key}"></span><div><strong>${run.data.units[h.key].name}</strong><span class="bars">${bar('hp', h.hp, h.maxHp, 'HP')}${bar('mp', h.mp, h.maxMp, 'MP')}</span></div></li>`;
    }).join('')}</ul>`;
  }

  #gem(gem, more = '') {
    return `${gemHtml(gem)}<span class="el">${this.data.gems.elements[gem.el]}</span>${linesHtml(gem)}${more}`;
  }

  #gems(gems) {
    return `<div class="found">${gems.map((g) => `<div class="gem ${g.greater ? 'greater' : ''} ${g.stats.length > 3 ? 'wide' : ''}" aria-label="${gemLabel(this.data, g)}">${this.#gem(g)}</div>`).join('')}</div>`;
  }

  // ---- Menu ----

  _menu({ story, run, progress, works, picture, fresh, channel }) {
    const menu = story.menuState();
    const { points } = progress;
    const stage = run && `Stage ${run.state.stage}, stop ${run.state.road.length + (run.state.stop ? 0 : 1)}`;
    const ask = {
      fresh: ['Start a new run? Your saved run ends, without EXP.', 'New run', 'Keep my run'],
      restart: menu.restart && [menu.restart.confirm, menu.restart.yes, menu.restart.no],
    }[this.asking];
    return `<div class="scene" aria-hidden="true">${picture(menu.picture)}</div>
      <nav aria-label="Main menu"><h1>Project T</h1>
        ${ask ? `<p class="ask">${ask[0]}</p>${button(`${this.asking}-yes`, ask[1], { cls: 'go' })}${button('ask-no', ask[2])}` : `
        ${run ? button('continue', `Continue<small>${stage}</small>`, { cls: 'go' }) : button('new', menu.button, { cls: 'go' })}
        ${run ? button('ask', 'New run', { more: 'data-ask="fresh"' }) : ''}
        ${button('tree', `Skill tree<small>${s(points, 'point')} to spend</small>`)}
        ${button('comics', 'Comics')}${button('settings', 'Controls and settings')}
        ${menu.restart ? button('ask', menu.restart.button, { more: 'data-ask="restart"' }) : ''}`}
      </nav>
      <p class="says">${menu.line}</p>
      ${fresh ? `<ul class="how"><li><b>Road</b> Pick your way on the map. Win gems and coins, and beat the boss of each stage.</li><li><b>Fight</b> Move, then pick a card and a target. The list on the left shows who acts next.</li><li><b>Last</b> HP and MP do not come back after a battle. Shops, camps and some events restore them.</li><li><b>Again</b> A lost run is over, but its EXP makes the next one easier.</li></ul>` : ''}
      <p class="ver">${works ? 'Saved in this browser only.' : 'This browser does not allow saving. Your run is lost when you close the page.'} <span>${__VERSION__}</span></p>`;
  }

  _comics({ comics }) {
    return `${this.#head('Comics', '', button('menu', 'Back'))}<div class="list">${comics.map((c) => (c.seen ? button('watch', c.title, { more: `data-id="${c.id}"` }) : '<p>Not seen yet</p>')).join('')}</div>`;
  }

  // ---- Map ----

  _map({ run, channel }) {
    const { map, road, stage, party, coins } = run.state;
    const choices = run.choices();
    const tall = matchMedia('(max-width:760px)').matches;
    const n = map.cols.length;
    const at = (c, i) => {
      const along = (100 * (c + 0.5)) / n;
      const across = (100 * (i + 0.5)) / map.cols[c].length;
      return tall ? [across, along] : [along, across];
    };
    const lines = map.edges.map(([c, a, b]) => {
      const [x1, y1] = at(c, a);
      const [x2, y2] = at(c + 1, b);
      const state = road[c] === a && road[c + 1] === b ? 'done' : c === road.length - 1 && a === road[c] ? 'open' : c < road.length - 1 ? 'gone' : '';
      return `<line class="${state}" x1="${x1}%" y1="${y1}%" x2="${x2}%" y2="${y2}%"/>`;
    }).join('');
    const spots = map.cols.flatMap((col, c) => col.map((kind, i) => {
      const [x, y] = at(c, i);
      const can = c === road.length && choices.includes(i);
      const done = road[c] === i;
      const state = can ? 'can' : done ? 'done' : c < road.length ? 'gone' : '';
      return `<button type="button" class="stop ${kind} ${state}" style="left:${x}%;top:${y}%" data-do="go" data-i="${i}" data-focus="go ${c} ${i}" ${can ? '' : 'disabled'} ${can && i === choices[0] ? 'data-first' : ''} aria-label="${STOP[kind]}, step ${c + 1}${done ? ', done' : ''}">${sign(kind)}<b>${STOP[kind].replace(' battle', '')}</b></button>`;
    })).join('');
    return `${this.#head(`Stage ${stage}`, `Step ${Math.min(n, road.length + 1)} of ${n}`, `${this.#coins(run)}${button('gems', `${sign('gem')} Gems<small>${party.bag.length} in the bag</small>`)}${button('menu', 'Main menu')}`)}
      ${this.#say()}
      <div class="map ${tall ? 'tall' : ''}" style="--n:${n}"><svg aria-hidden="true">${lines}</svg>${spots}</div>
      ${this.#party(run)}
      ${channel === 'release' ? '' : `<div class="testtool"><b>Test tool</b>${[1, 2, 3].map((k) => button('test', `Stage ${k}`, { more: `data-t="stage" data-n="${k}"` })).join('')}${button('test', '+100 coins', { more: 'data-t="coins"' })}${button('test', '+6 gems', { more: 'data-t="gems"' })}${button('test', party.unlockAll ? 'All abilities: on' : 'All abilities: off', { more: 'data-t="unlock"' })}${button('test', '+10 points', { more: 'data-t="points"' })}${button('test', 'Win the run', { more: 'data-t="win"' })}${button('test', 'Lose the run', { more: 'data-t="lose"' })}</div>`}`;
  }

  // ---- After a battle or an event ----

  _found({ run, title, text, gems = [], coins = 0 }) {
    return `${this.#head(title, '', this.#coins(run))}<p class="note">${text}</p>
      ${coins ? `<p class="gain">${sign('coin')} ${coins > 0 ? '+' : '−'}${Math.abs(coins)} coins</p>` : ''}
      ${gems.length ? `<h2>New ${gems.length === 1 ? 'gem' : 'gems'}</h2>${this.#gems(gems)}` : ''}
      ${this.#party(run)}<div class="foot">${button('leave', 'Back to the map', { cls: 'go' })}${gems.length ? button('gems', 'Place gems') : ''}</div>`;
  }

  // ---- Camp ----

  _camp({ run }) {
    return `${this.#head('Camp', `Stage ${run.state.stage}`, this.#coins(run))}<p class="note">Everyone rested: +${this.data.run.camp.percent}% HP and MP.</p>${this.#party(run)}<div class="foot">${button('leave', 'Back to the map', { cls: 'go' })}${button('gems', 'Change gems')}</div>`;
  }

  // ---- Shop and forge ----

  #pick(id) {
    const { run } = this.info;
    if (this.picked.includes(id)) this.picked = this.picked.filter((x) => x !== id);
    else if (this.picked.length === 1 && run.canCombine(this.picked[0], id)) this.picked.push(id);
    else this.picked = [id];
    this.line = null;
    this.redraw('');
  }

  #bag(run) {
    const { bag } = run.state.party;
    const order = Object.keys(this.data.gems.elements);
    const [first] = this.picked;
    return `<div class="bag" role="group" aria-label="Bag">${[...bag].sort((a, b) => order.indexOf(a.el) - order.indexOf(b.el) || b.level - a.level || a.id - b.id).map((g) => {
      const place = this.picked.indexOf(g.id);
      return `<button type="button" class="gem ${g.greater ? 'greater' : ''} ${g.stats.length > 3 ? 'wide' : ''} ${first !== undefined && this.picked.length < 2 && place < 0 && !run.canCombine(first, g.id) ? 'off' : ''}" data-do="pick" data-id="${g.id}" data-focus="pick ${g.id}" aria-pressed="${place >= 0}" aria-label="${gemLabel(this.data, g)}">${this.#gem(g, place >= 0 ? `<em>${place + 1}</em>` : '')}</button>`;
    }).join('') || '<p>The bag is empty. Gems in slots are not shown here: take them out first.</p>'}</div>`;
  }

  // What the two picked gems, or the one, can do here.
  #bench(run) {
    const { bag } = run.state.party;
    const { stop, coins } = run.state;
    const [a, b] = this.picked.map((id) => bag.find((g) => g.id === id));
    const shop = stop.kind === 'shop';
    if (stop.closed) return '<p class="note">The anvil broke. This forge is closed.</p>';
    const risk = shop ? '' : `<p class="risk ${run.risk ? 'on' : ''}">Next use: <b>${run.risk}%</b> chance that the anvil breaks and this forge closes.</p>`;
    let text = shop ? 'Combining never breaks. Pick two gems of the same element and level.' : 'Pick two gems of the same element and level to combine them, or one gem to draw one of its lines again.';
    let act = '';
    if (a && b) {
      text = `${gemName(this.data, a)} and ${gemName(this.data, b)} become one ${gemName(this.data, { ...a, level: a.level + 1, greater: false })} with the stats of both.${!shop && run.risk ? ` If the anvil breaks, gem 2 is lost (${gemLabel(this.data, b)}).` : ''}`;
      act = button('combine', shop ? `Combine ${sign('coin')}${run.combinePrice}` : 'Combine', { cls: 'go', off: shop && coins < run.combinePrice }) + (shop || !run.risk ? '' : button('swap', 'Swap 1 and 2'));
    } else if (a && !shop) {
      text = 'Pick a second gem to combine, or the line to draw again. If the anvil breaks, this gem stays as it is.';
      act = `${a.stats.map((l, i) => `<button type="button" data-do="line" data-line="${i}" data-focus="line ${i}" aria-pressed="${this.line === i}">${lineOf(l)}</button>`).join('')}${button('reforge', 'Draw again', { cls: 'go', off: this.line === null })}`;
    } else if (a) text = 'Pick a second gem of the same element and level.';
    return `${risk}<p class="note" role="status">${this.note || text}</p>${this.note ? `<p class="note small">${text}</p>` : ''}<div class="tools">${act}</div>`;
  }

  _shop({ run }) {
    const { stop, coins } = run.state;
    const { rest } = this.data.run.shop;
    const price = (n) => `<span class="price ${coins < n ? 'short' : ''}">${sign('coin')}${n}</span>`;
    return `${this.#head('Shop', `Stage ${run.state.stage}`, this.#coins(run))}
      <div class="shelf"><button type="button" class="offer rest" data-do="rest" data-focus="rest" ${stop.rest && coins >= run.restPrice ? '' : 'disabled'} aria-label="Rest: ${rest.percent}% HP and MP for everyone, ${run.restPrice} coins"><span class="pic">${sign('heal')}</span><b>Rest</b><span class="lines"><small>+${rest.percent}% HP and MP</small><small>for everyone</small></span>${stop.rest ? price(run.restPrice) : '<span class="price">Done</span>'}</button>
      ${stop.shelf.map((o, i) => `<button type="button" class="offer gem ${o.gem.greater ? 'greater' : ''}" data-do="buy" data-i="${i}" data-focus="buy ${i}" ${o.sold || coins < o.price ? 'disabled' : ''} aria-label="${gemLabel(this.data, o.gem)}, ${o.price} coins">${this.#gem(o.gem)}${o.sold ? '<span class="price">Sold</span>' : price(o.price)}</button>`).join('')}</div>
      ${stop.rerolls ? `<div class="foot">${button('reroll', `New gems ${sign('coin')}${run.rerollPrice}`, { off: coins < run.rerollPrice })}</div>` : ''}
      <div class="tray">${this.#bench(run)}${this.#bag(run)}</div>${this.#party(run)}
      <div class="foot">${button('leave', 'Back to the map', { cls: 'go' })}${button('gems', 'Change gems')}</div>`;
  }

  _forge({ run }) {
    return `${this.#head('Forge', `Stage ${run.state.stage}`, this.#coins(run))}<div class="tray">${this.#bench(run)}${this.#bag(run)}</div>
      <div class="foot">${button('leave', 'Back to the map', { cls: 'go' })}${button('gems', 'Change gems')}</div>`;
  }

  // ---- The end of a run ----

  _end({ won, stage, exp, points, before, progress, counts, turns }) {
    const { perPoint } = this.data.run.exp;
    const goal = nextGoal(this.data, progress);
    return `${this.#head(won ? 'Run won' : 'Run over')}
      <p class="note">${won ? 'You cleared all three stages.' : `The party fell in stage ${stage}.`} ${s(counts.battle, 'battle')}, ${s(counts.elite, 'elite battle')} and ${counts.boss} ${counts.boss === 1 ? 'boss' : 'bosses'} won in ${turns} turns.</p>
      <div class="exp"><b>+${exp} EXP</b><span class="track"><i style="width:${(100 * progress.exp) / perPoint}%"></i></span><small>${progress.exp} of ${perPoint} for the next point (${before} before this run)</small></div>
      <p class="gain">+${s(points, 'skill point')}. You have ${progress.points} to spend.</p>
      ${goal ? `<p class="note">${goal.missing ? `Next milestone in ${s(goal.missing, 'point')}` : 'Your next milestone is ready'}: ${goal.text}.</p>` : '<p class="note">You have the whole skill tree.</p>'}
      <div class="foot">${button('tree', 'Skill tree', { cls: progress.points ? 'go' : '' })}${button('menu', 'Main menu', { cls: progress.points ? '' : 'go' })}</div>`;
  }

  // ---- Skill tree ----

  _tree({ progress, run }) {
    const tiers = tiersOf(this.data, progress);
    const item = (u, tier, big = '') => {
      const why = whyNot(this.data, progress, u.id);
      const have = why === 'Unlocked';
      return `<button type="button" class="skill ${big} ${have ? 'have' : ''}" data-do="learn" data-id="${u.id}" data-focus="learn ${u.id}" ${why ? 'disabled' : ''} title="${why}"><span>${u.text}</span><small>${have ? '✓' : big ? `${this.data.run.tree.milestoneCost} points` : '1 point'}</small></button>`;
    };
    return `${this.#head('Skill tree', s(progress.points, 'point'), button('tree-back', 'Back'))}
      <p class="note">Upgrades last for all later runs.${run ? ' The run you are in keeps the tree it began with.' : ''} EXP: ${progress.exp} of ${this.data.run.exp.perPoint} for the next point.</p>
      ${this.data.run.tree.tiers.map((tier, k) => `<section class="tier ${tiers[k].open ? '' : 'shut'}"><h2>Tier ${k + 1}<small>${tiers[k].open ? `${tiers[k].have} of ${tier.upgrades.length}, milestone needs ${tiers[k].need}` : 'Opens with the milestone before it'}</small></h2>
        <div class="pool">${this.data.rules.party.map((who) => `<div><h3><span class="who" data-face="${who}"></span>${this.data.units[who].name}</h3>${tier.upgrades.filter((u) => u.who === who).map((u) => item(u, k)).join('')}</div>`).join('')}</div>
        ${item(tier.milestone, k, 'milestone')}</section>`).join('')}`;
  }
}
