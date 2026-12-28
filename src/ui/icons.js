// Original stat icons on a 24 x 24 grid. Solid parts use the text colour; `soft` parts are the same colour, dimmed.
const NS = 'http://www.w3.org/2000/svg';

export const STATS = {
  HP: { name: 'Health', color: '#35dccb', solid: 'M12 21.2 3.4 12.6A5.6 5.6 0 0 1 3.2 4.9 5.5 5.5 0 0 1 11 5l1 1V21.2Z', soft: 'M13.2 20 20.6 12.6A5.6 5.6 0 0 0 20.8 4.9 5.5 5.5 0 0 0 13.2 4.8Z' },
  MP: { name: 'Mana', color: '#6db0ff', solid: 'M12 1.8C8 7 5 10.8 5 14.8A7 7 0 0 0 12 22a7 7 0 0 0 7-7.2C19 10.8 16 7 12 1.8ZM8.2 14.2c.3 2.7 1.9 4.3 4.5 4.7-3.9 1-6.5-1.5-4.5-4.7Z', soft: '' },
  ATK: { name: 'Attack', color: '#ff9b63', solid: 'M21.8 2.2 21 7.6 10.8 17.8 6.2 13.2 16.4 3Z', soft: 'M3.9 11.9 5.5 10.3 13.7 18.5 12.1 20.1 9.4 17.4 5.3 21.5A1.98 1.98 0 0 1 2.5 18.7L6.6 14.6Z' },
  MAG: { name: 'Magic', color: '#c39bff', solid: 'M10.5 4 12.7 11.3 20 13.5 12.7 15.7 10.5 23 8.3 15.7 1 13.5 8.3 11.3Z', soft: 'M18.5 1 19.5 4.5 23 5.5 19.5 6.5 18.5 10 17.5 6.5 14 5.5 17.5 4.5Z' },
  DEF: { name: 'Defence', color: '#f2c14e', solid: 'M11.4 1.8V22.2C6 19.8 3 16 3 11V4.6C6 4.5 9 3.6 11.4 1.8Z', soft: 'M12.6 1.8V22.2C18 19.8 21 16 21 11V4.6C18 4.5 15 3.6 12.6 1.8Z' },
  RES: { name: 'Resistance', color: '#f58fc0', solid: 'M12 6.5 16.2 12 12 17.5 7.8 12Z', soft: 'M10.8 1.6V4.4A7.7 7.7 0 0 0 4.4 10.8H1.6A10.5 10.5 0 0 1 10.8 1.6ZM13.2 1.6A10.5 10.5 0 0 1 22.4 10.8H19.6A7.7 7.7 0 0 0 13.2 4.4ZM22.4 13.2A10.5 10.5 0 0 1 13.2 22.4V19.6A7.7 7.7 0 0 0 19.6 13.2ZM10.8 22.4A10.5 10.5 0 0 1 1.6 13.2H4.4A7.7 7.7 0 0 0 10.8 19.6Z' },
  SPD: { name: 'Speed', color: '#ffe36e', solid: 'M14.5 1.5 5 13.5H10.8L8.8 22.5 19 9.8H13Z', soft: '' },
  MOV: { name: 'Movement', color: '#b9d3cf', solid: 'M8 2H15.5V11.5C16.5 13.3 21.5 13.6 21.5 17.5H6.5C6.5 13 8 10 8 2Z', soft: 'M6.5 19H21.5V21.8H6.5ZM1.5 5H6V7H1.5ZM2.8 9.2H5.8V11.2H2.8Z' },
};

const parts = ({ solid, soft }) => [[solid, 1], [soft, 0.55]].filter(([d]) => d);

// An <svg> element for one stat, for example statIcon('ATK').
export function statIcon(key) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'stat');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.color = STATS[key].color;
  for (const [d, opacity] of parts(STATS[key])) {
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
export const statSvg = (key) =>
  `<svg xmlns="${NS}" viewBox="0 0 24 24" fill="${STATS[key].color}" fill-rule="evenodd"><title>${STATS[key].name}</title>${parts(STATS[key]).map(([d, o]) => `<path d="${d}"${o < 1 ? ` opacity="${o}"` : ''}/>`).join('')}</svg>\n`;
