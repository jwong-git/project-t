// Original stat icons on a 24 x 24 grid. Each one is cut in half by the same 1.2 gap:
// `solid` is the left half in the text colour, `soft` is the right half, dimmed.
const NS = 'http://www.w3.org/2000/svg';

export const STATS = {
  HP: { name: 'Health', color: '#35dccb', solid: 'M11.4 5.4C10.2 3.6 8.5 2.8 6.7 2.8C3.6 2.8 1.4 5.1 1.4 8.2C1.4 13.6 7 17.4 11.4 21.4Z', soft: 'M12.6 5.4C13.8 3.6 15.5 2.8 17.3 2.8C20.4 2.8 22.6 5.1 22.6 8.2C22.6 13.6 17 17.4 12.6 21.4Z' },
  MP: { name: 'Mana', color: '#6db0ff', solid: 'M11.4 1.6C7.6 6.4 4.4 10.6 4.4 14.8C4.4 18.8 7.4 22 11.4 22.4Z', soft: 'M12.6 1.6C16.4 6.4 19.6 10.6 19.6 14.8C19.6 18.8 16.6 22 12.6 22.4Z' },
  ATK: { name: 'Attack', color: '#ff9b63', solid: 'M11.4 23.4L9.6 23.4L9.6 18L3.2 18L3.2 14.6L8 14.6L8 5.4L11.4 1.32Z', soft: 'M12.6 1.32L16 5.4L16 14.6L20.8 14.6L20.8 18L14.4 18L14.4 23.4L12.6 23.4Z' },
  MAG: { name: 'Magic', color: '#c39bff', solid: 'M11.4 .8C10.6 7.8 7.8 10.7 .8 12C7.8 13.3 10.6 16.2 11.4 23.2Z', soft: 'M12.6 .8C13.4 7.8 16.2 10.7 23.2 12C16.2 13.3 13.4 16.2 12.6 23.2Z' },
  DEF: { name: 'Defence', color: '#f2c14e', solid: 'M11.4 1.8V22.2C6 19.8 3 16 3 11V4.6C6 4.5 9 3.6 11.4 1.8Z', soft: 'M12.6 1.8V22.2C18 19.8 21 16 21 11V4.6C18 4.5 15 3.6 12.6 1.8Z' },
  RES: { name: 'Resistance', color: '#f58fc0', solid: 'M11.4 1.8A10.22 10.22 0 0 0 11.4 22.2V19.17C11.1 14.69 9.31 12.83 4.83 12C9.31 11.17 11.1 9.31 11.4 4.83Z', soft: 'M12.6 1.8A10.22 10.22 0 0 1 12.6 22.2V19.17C12.9 14.69 14.69 12.83 19.17 12C14.69 11.17 12.9 9.31 12.6 4.83Z' },
  SPD: { name: 'Speed', color: '#ffe36e', solid: 'M11.4 7.61L2.5 16.6L2.5 11.2L11.4 2.21ZM11.4 16L5.4 22L5.4 16.7L11.4 10.61Z', soft: 'M12.6 2.21L21.5 11.2L21.5 16.6L12.6 7.61ZM12.6 10.61L18.6 16.7L18.6 22L12.6 16Z' },
  MOV: { name: 'Movement', color: '#b9d3cf', solid: 'M11.4 17.51L2.6 22L11.4 2.71Z', soft: 'M12.6 2.71L21.4 22L12.6 17.51Z' },
};

// Effects on a unit. The badge itself points up, so a buff is known by its shape and not only its colour.
export const EFFECTS = {
  shield: { name: 'Shield', color: '#7db8ff', solid: STATS.DEF.solid, soft: STATS.DEF.soft },
  guard: { name: 'Fortress', color: '#b9e27a', solid: 'M11.4 22H2V3H7V6.5H11.4Z', soft: 'M12.6 22H22V3H17V6.5H12.6Z' },
  riposte: { name: 'Riposte', color: '#ff9b63', solid: 'M11.4 3L4 3L4 6L8 6L1.6 13L4 15.4L11.4 8ZM11.4 21L6 21L6 18L11.4 18Z', soft: 'M12.6 21L20 21L20 18L16 18L22.4 11L20 8.6L12.6 16ZM12.6 3L18 3L18 6L12.6 6Z' },
  overload: { name: 'Overload', color: '#c39bff', solid: STATS.MAG.solid, soft: STATS.MAG.soft },
  buff: { name: 'Damage boost', color: '#f2b632', solid: 'M11.4 .9L1.8 7.4L1.8 23L11.4 23ZM11.4 21.67L10.28 21.67L10.28 18.32L6.32 18.32L6.32 16.21L9.29 16.21L9.29 10.51L11.4 7.98ZM5.6 8.63C5.92 10.52 6.68 11.28 8.57 11.6C6.68 11.92 5.92 12.68 5.6 14.57C5.28 12.68 4.52 11.92 2.63 11.6C4.52 11.28 5.28 10.52 5.6 8.63Z', soft: 'M12.6 .9L22.2 7.4L22.2 23L12.6 23ZM12.6 21.67L13.72 21.67L13.72 18.32L17.68 18.32L17.68 16.21L14.71 16.21L14.71 10.51L12.6 7.98ZM18.4 8.63C18.72 10.52 19.48 11.28 21.37 11.6C19.48 11.92 18.72 12.68 18.4 14.57C18.08 12.68 17.32 11.92 15.43 11.6C17.32 11.28 18.08 10.52 18.4 8.63Z' },
};

const parts = ({ solid, soft }) => [[solid, 1], [soft, 0.55]].filter(([d]) => d);

// An <svg> element for one stat, for example statIcon('ATK').
export const statIcon = (key) => iconElement(STATS[key]);
export const effectIcon = (key) => iconElement(EFFECTS[key]);

function iconElement(icon) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'stat');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.color = icon.color;
  for (const [d, opacity] of parts(icon)) {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', 'currentColor');
    path.setAttribute('fill-rule', 'evenodd');
    if (opacity < 1) path.setAttribute('opacity', opacity);
    svg.append(path);
  }
  return svg;
}

// The same icon as the text of an .svg file.
export const statSvg = (key) => iconText(STATS[key]);
export const effectSvg = (key) => iconText(EFFECTS[key]);
const iconText = (icon) =>
  `<svg xmlns="${NS}" viewBox="0 0 24 24" fill="${icon.color}" fill-rule="evenodd"><title>${icon.name}</title>${parts(icon).map(([d, o]) => `<path d="${d}"${o < 1 ? ` opacity="${o}"` : ''}/>`).join('')}</svg>\n`;

// The same icon on a canvas, centred on x, y. Set `color` where the usual one would not stand out.
const paths = new Map();
export function drawEffect(g, key, x, y, size, color = EFFECTS[key].color) {
  if (!paths.has(key)) paths.set(key, parts(EFFECTS[key]).map(([d, o]) => [new Path2D(d), o]));
  g.save();
  g.translate(x - size / 2, y - size / 2);
  g.scale(size / 24, size / 24);
  g.fillStyle = color;
  for (const [path, opacity] of paths.get(key)) {
    g.globalAlpha *= opacity;
    g.fill(path, 'evenodd');
  }
  g.restore();
}

// Signs of the action cards, in the same style: one abstract shape, cut in half.
const mirror = (polygons) => polygons.map((points) => points.map(([x, y]) => [24 - x, y]).reverse());
const outline = (polygons) => polygons.map((points) => `M${points.map((p) => p.join(' ')).join('L')}Z`).join('');
const halves = (left) => ({ solid: outline(left), soft: outline(mirror(left)) });
const arc = Array.from({ length: 13 }, (_, i) => {
  const t = Math.PI / 2 + (Math.PI * i) / 12;
  return [11.4 + 10 * Math.cos(t), 12 + 10 * Math.sin(t)].map((n) => Number(n.toFixed(1)));
});
const SIGNS = {
  attack: STATS.ATK,
  magic: STATS.MAG,
  skill: halves([[[1.6, 1.6], [6.6, 3.4], [11.4, 8.4], [11.4, 15.6], [6.6, 20.6], [1.6, 22.4], [3.4, 17.4], [8.6, 12], [3.4, 6.6]]]), // two crossing cuts
  ult: halves([[[11.4, 0.8], [11.4, 23.2], [9.3, 17.2], [4, 20], [6.8, 14.7], [0.8, 12], [6.8, 9.3], [4, 4], [9.3, 6.8]]]), // a burst
  move: STATS.MOV,
  wait: halves([[[3.6, 1.6], [11.4, 1.6], [11.4, 11], [5, 5.4]], [[11.4, 13], [11.4, 22.4], [3.6, 22.4], [5, 18.6]]]), // an hourglass
  field: halves([[[1.6, 3], [9, 3], [9, 6], [4.6, 6], [4.6, 9.6], [1.6, 9.6]], [[1.6, 14.4], [4.6, 14.4], [4.6, 18], [9, 18], [9, 21], [1.6, 21]], [[11.4, 8.8], [11.4, 15.2], [8.2, 12]]]),
  single: halves([[[11.4, 1.6], [11.4, 7.4], [6.8, 12], [11.4, 16.6], [11.4, 22.4], [1.4, 12]]]),
  line: halves([[[11.4, 1.4], [11.4, 22.4], [7.6, 22.4], [7.6, 9], [4, 9]]]),
  fan: halves([[[11.4, 22.4], [1.4, 7.6], [5.6, 3.6], [11.4, 2]]]),
  circle: halves([arc]),
};
// As HTML text, in the colour of the text around it. For the stats: signHtml('ATK').
export const signHtml = (key) => {
  const { solid, soft } = SIGNS[key] || STATS[key];
  return `<svg viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" aria-hidden="true"><path d="${solid}"/><path d="${soft}" opacity=".55"/></svg>`;
};
