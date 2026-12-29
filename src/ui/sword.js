// Combat Points: a sword of loose shards lying flat, its tip to the left. One blade part per point, filled from the guard
// to the tip. Each part is cut in half along its length, bright above and darker below.
const EDGE = '#2a190b';
const ON = ['#ffd84f', '#e8930f'];
const OFF = ['#94765a', '#6d5038'];
const START = 66; // where the blade begins and ends, and the tip
const END = 232;
const TIP = 258;
const GAP = 9;
const SLANT = 10; // how far the middle of a part points forward
const width = (x) => 15 - ((x - START) / (END - START)) * 6; // half of the blade's

const shape = (points) => `M${points.map(([x, y]) => `${+x.toFixed(1)} ${+y.toFixed(1)}`).join('L')}Z`;
const path = (points, fill) => `<path d="${shape(points)}"${fill ? ` fill="${fill}"` : ''}/>`;
const mirrored = (points) => points.map(([x, y]) => [x, -y]);

// A piece of the handle, from its lower outline.
function piece(points, bright, dark) {
  const [first, last] = [points[0][0], points.at(-1)[0]];
  return path([...points, ...mirrored(points).reverse()], dark) + path([...mirrored(points), [last, 0], [first, 0]], bright);
}

function handle() {
  let wrap = '';
  for (let x = 16; x < 47; x += 7) wrap += `<path d="M${x} 4.5L${x + 5} -4.5" stroke="${EDGE}" stroke-width="2" opacity=".55"/>`;
  return piece([[14, 4.5], [50, 4.5]], '#8a6bd8', '#5a3fa8') + wrap
    + piece([[2, 4], [8, 8], [14, 4]], '#fff6df', '#d8c39a') + piece([[46, 6], [38, 20], [56, 14], [64, 0]], '#fff6df', '#d8c39a');
}

export function swordHtml(filled, max) {
  const long = (END - START) / max;
  let outline = '';
  let blade = '';
  for (let i = 0; i < max; i++) {
    const last = i === max - 1;
    const from = START + i * long + (i ? GAP / 2 : 0);
    const to = last ? END : START + (i + 1) * long - GAP / 2;
    const back = i ? from + SLANT : from;
    const front = last ? TIP : to + SLANT;
    const side = [from, to].map((x) => [x, width(x)]);
    outline += path([...mirrored(side), [front, 0], ...[...side].reverse(), [back, 0]]);
    const [bright, dark] = i < filled ? ON : OFF;
    blade += path([...mirrored(side), [front, 0], [back, 0]], bright) + path([...side, [front, 0], [back, 0]], dark);
    if (i < filled) blade += path([[from + 3, 1.5 - width(from + 3)], [to - 2, 1.5 - width(to - 2)], [to - 2, 4 - width(to - 2)], [from + 3, 4 - width(from + 3)]], '#fff3b8');
  }
  // Drawn pointing right, then turned around.
  return `<svg viewBox="-4 -26 268 52" aria-hidden="true"><g transform="matrix(-1 0 0 1 260 0)"><g fill="${EDGE}" stroke="${EDGE}" stroke-width="6" stroke-linejoin="round">${outline}</g><g class="edge">${handle()}</g>${blade}${handle()}</g></svg>`;
}
