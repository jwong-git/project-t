// How a gem looks and reads, on every screen that shows gems. Also the arrow keys for screens made of buttons.
import { signHtml } from './icons.js';

export const SIGN = { P: 'ATK', S: 'MAG', G: 'DEF', T: 'wait', L: 'ult' };
export const LEVEL = ['', 'I', 'II', 'III'];
export const signed = (v) => `${v > 0 ? '+' : '−'}${Math.abs(v)}`;
export const lineOf = (s) => `${signed(s.v)}${s.percent ? '%' : ''} ${s.stat}`;
export const gemName = (data, gem) => `${gem.greater ? 'Greater ' : ''}${data.gems.elements[gem.el]}\u00a0${LEVEL[gem.level]}`;
export const gemLabel = (data, gem) => `${gemName(data, gem)}, ${gem.stats.map(lineOf).join(', ')}`;

export const gemHtml = (gem) => `<svg class="stone ${gem.el}" viewBox="0 0 52 56" aria-hidden="true"><path d="M26 2L49 15V41L26 54L3 41V15Z"/><path class="dark" d="M26 2L49 15V41L26 54Z"/></svg>
      <span class="mark" aria-hidden="true">${signHtml(SIGN[gem.el])}<b>${LEVEL[gem.level]}</b></span>`;
export const linesHtml = (gem) => `<span class="lines ${gem.stats.length > 3 ? 'many' : ''}">${gem.stats.map((s) => `<small class="${s.v < 0 ? 'less' : ''}">${lineOf(s)}</small>`).join('')}</span>`;

// Tab goes through everything. The arrow keys go to the nearest button in that direction.
export function moveFocus(root, e) {
  const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!way || !root.contains(document.activeElement)) return;
  e.preventDefault();
  const middle = (node) => {
    const r = node.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  };
  const [x, y] = middle(document.activeElement);
  let best = null;
  for (const node of root.querySelectorAll('button:not(:disabled)')) {
    if (node === document.activeElement || !node.offsetParent) continue;
    const [dx, dy] = middle(node).map((v, i) => v - [x, y][i]);
    const along = dx * way[0] + dy * way[1];
    if (along < 6) continue;
    const cost = along + 2.5 * Math.abs(dx * way[1] + dy * way[0]);
    if (!best || cost < best.cost) best = { cost, node };
  }
  best?.node.focus();
  best?.node.scrollIntoView({ block: 'nearest' });
}
