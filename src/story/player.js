// Shows scenes on top of the game: comics that fill up panel by panel, talks with portraits, lines over a picture, and choices.
import { picture, portrait } from './pictures.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const nameOf = (who) => who[0].toUpperCase() + who.slice(1);
const CALM = 250; // ms in which a new scene takes no press, so that the click that ended a battle does not turn a page

// The rulebook has no voice: its words stand on a page. Narration is a caption.
const words = (l) => (l.speaker === 'rulebook' ? `<p class="st-page">${esc(l.text)}</p>`
  : l.speaker === 'narration' ? `<p class="st-caption">${esc(l.text)}</p>`
    : `<p class="st-say st-${l.speaker}"><b>${nameOf(l.speaker)}</b>${esc(l.text)}</p>`);
const talkbox = (l) => (['rulebook', 'narration'].includes(l.speaker) ? `<div class="st-box">${words(l)}</div>`
  : `<div class="st-box st-person st-${l.speaker}"><div class="st-portrait">${portrait(l.speaker)}</div>${words(l)}</div>`);
const spoken = (l) => (['rulebook', 'narration'].includes(l.speaker) ? l.text : `${nameOf(l.speaker)}: ${l.text}`);

// Where the texts of a comic panel stand: left or right, from the top down; the last one at the bottom.
const place = (k, count, i) => `st-spot ${(k + i) % 2 ? 'st-right' : ''} ${k && k === count - 1 ? 'st-low' : ''}`;

export function createPlayer(root = document.body) {
  let queue = Promise.resolve();

  // Opens the layer, runs one scene in it and closes it again. Scenes wait for each other.
  function open(kind, run) {
    const scene = () => new Promise((resolve) => {
      const before = document.activeElement;
      const layer = document.createElement('div');
      layer.className = `story st-${kind}`;
      layer.tabIndex = -1;
      layer.setAttribute('role', 'dialog');
      layer.setAttribute('aria-modal', 'true');
      layer.setAttribute('aria-label', 'Story');
      layer.innerHTML = '<div class="st-view"></div><p class="st-read" aria-live="polite"></p>';
      root.append(layer);
      const others = [...root.children].filter((el) => el !== layer && !el.inert && !['SCRIPT', 'STYLE'].includes(el.tagName));
      others.forEach((el) => (el.inert = true));
      const born = performance.now();
      const acts = {};
      const calm = () => performance.now() - born < CALM;
      const click = (e) => {
        e.stopPropagation();
        if (calm()) return;
        const button = e.target.closest('button');
        if (button?.dataset.pick !== undefined) acts.pick?.(Number(button.dataset.pick));
        else if (button?.dataset.act === 'skip') acts.skip?.();
        else acts.next?.();
      };
      // Keys belong to the scene while it is open. Enter and Space press the button that has the focus.
      const key = (e) => {
        if (e.key === 'Tab') return;
        e.stopImmediatePropagation();
        const press = e.key === 'Enter' || e.key === ' ';
        if (e.repeat || calm()) return void e.preventDefault();
        if (press && layer.contains(document.activeElement) && document.activeElement.tagName === 'BUTTON') return;
        const picks = [...layer.querySelectorAll('[data-pick]:not(:disabled)')];
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (picks.length && step) { e.preventDefault(); picks.at((picks.indexOf(document.activeElement) + (step < 0 && !picks.includes(document.activeElement) ? 0 : step)) % picks.length).focus(); }
        else if (press || e.key === 'ArrowRight') { e.preventDefault(); acts.next?.(); }
        if (e.key === 'Escape') { e.preventDefault(); acts.skip?.(); }
        if (/^[1-9]$/.test(e.key)) acts.pick?.(Number(e.key) - 1);
      };
      layer.addEventListener('click', click);
      window.addEventListener('keydown', key, true);
      const draw = (html, read) => {
        layer.querySelector('.st-view').innerHTML = html;
        layer.querySelector('.st-read').textContent = read;
        // No choice has the focus at first, so that pressing Enter through the lines never picks one.
        (layer.querySelector('[data-act=next]') ?? layer).focus({ preventScroll: true });
      };
      const close = (value) => {
        window.removeEventListener('keydown', key, true);
        others.forEach((el) => (el.inert = false));
        layer.remove();
        if (before?.isConnected) before.focus?.({ preventScroll: true });
        resolve(value);
      };
      run({ draw, close, acts, layer });
    });
    const result = queue.then(scene);
    queue = result.catch(() => {});
    return result;
  }
  const foot = (last, end) => `<div class="st-foot"><button type="button" data-act="next">${last ? end : 'Next'}</button><button type="button" data-act="skip">Skip</button></div>`;
  const over = ({ picture: name, alt = '' }) => (name ? `<div class="st-picture">${picture(name, esc(alt))}</div><div class="st-shade"></div>` : '');

  return {
    // Lines one by one, over a picture or over the dimmed game.
    scene: ({ lines, title, ...more }) => open(more.picture ? 'full' : 'talk', ({ draw, close, acts }) => {
      let i = 0;
      const line = () => draw(`${over(more)}${title ? `<h1 class="st-title">${esc(title)}</h1>` : ''}${talkbox(lines[i])}${foot(i === lines.length - 1, 'Go on')}`, spoken(lines[i]));
      acts.next = () => (++i < lines.length ? line() : close());
      acts.skip = () => close();
      line();
    }),
    comic: ({ panels }) => open('comic', ({ draw, close, acts }) => {
      const all = panels.flatMap((p, panel) => p.lines.map((l) => ({ ...l, panel })));
      let i = 0;
      const page = () => {
        const now = all[i].panel;
        const figures = panels.map((p, n) => {
          if (n > now) return '<figure class="st-later"></figure>';
          const said = all.slice(0, i + 1).filter((l) => l.panel === n);
          return `<figure class="${n === now ? 'st-now' : ''}">${picture(p.picture, esc(p.alt))}<div class="st-texts">${said.map((l, k) => `<div class="${place(k, p.lines.length, n)}">${words(l)}</div>`).join('')}</div></figure>`;
        });
        draw(`<div class="st-strip st-of${panels.length}">${figures.join('')}</div><p class="st-count">${now + 1}/${panels.length}</p>${foot(i === all.length - 1, 'Go on')}`, spoken(all[i]));
      };
      acts.next = () => (++i < all.length ? page() : close());
      acts.skip = () => close();
      page();
    }),
    // Lines, then the choices. Resolves to the number of the choice, from 0. Skip goes straight to the choices.
    choose: ({ lines, choices, title, big, ...more }) => open(more.picture ? 'full' : 'talk', ({ draw, close, acts }) => {
      let i = 0;
      const head = title ? `<h1 class="st-title">${esc(title)}</h1>` : '';
      const pick = (n) => { if (choices[n] && !choices[n].disabled) close(n); };
      const line = () => {
        const last = i >= lines.length - 1;
        const l = lines[Math.min(i, lines.length - 1)];
        const cards = choices.map((c, n) => `<button type="button" data-pick="${n}" ${c.disabled ? 'disabled' : ''}><b>${esc(c.text)}</b>${big ? '' : `${c.gain ? `<span class="st-gain">${esc(c.gain)}</span>` : ''}${c.risk && c.risk !== 'None' ? `<span class="st-risk">${esc(c.risk)}</span>` : ''}`}</button>`);
        draw(`${over(more)}${head}${talkbox(l)}${last ? `<div class="st-choices">${cards.join('')}</div>` : foot(false)}`, spoken(l));
        acts.pick = last ? pick : null;
        acts.next = last ? null : () => { i++; line(); };
        acts.skip = last ? null : () => { i = lines.length - 1; line(); };
      };
      line();
    }),
  };
}
