// Stand-in art until the real pictures are ready: upright figures seen from a little above, facing right.
// Feet at 0,0 and up is negative. A figure of size 1 stands about 1.6 tall.
const HERO = { light: '#35dccb', dark: '#137a71' };
const ENEMY = { light: '#ff6a4d', dark: '#a02f18' };
const SKIN = '#f6e2cf';
const INK = '#1c2529';
const STEEL = '#dfe9ea';
const WOOD = '#8a5a33';

const at = (x, y, sx, sy, parts) => parts.map((p) => ({ x, y, sx, sy, ...p }));
const fill = (d, color) => ({ path: new Path2D(d), color });
const line = (d, color, width) => ({ path: new Path2D(d), color, width });

const BODY = at(0, 0, 0.95, 0.62, [
  line('M-.3-.75Q-.36-1.3 0-1.34Q.36-1.3 .3-.75L.42-.32L.16-.28L.2 0H.02L0-.3L-.04 0H-.22L-.18-.28L-.46-.3Z', INK, 0.12),
  fill('M-.3-.75Q-.36-1.3 0-1.34Q.36-1.3 .3-.75L.42-.32L.16-.28L.2 0H.02L0-.3L-.04 0H-.22L-.18-.28L-.46-.3Z', HERO.dark),
  fill('M-.3-.75Q-.36-1.3 0-1.34L0-.3L-.18-.28L-.46-.3Z', HERO.light),
]);
const head = (behind, front) => at(0, -1.13, 0.38, 0.38, [
  line('M-1.08 0A1.08 1.08 0 1 1 1.08 0A1.08 1.08 0 1 1-1.08 0', INK, 0.2),
  ...behind,
  fill('M-1 0A1 1 0 1 1 1 0A1 1 0 1 1-1 0', SKIN),
  line('M-.32.05V.42M.42.05V.42', INK, 0.2),
  ...front,
]);
const hero = (behind, front, gear) => [...BODY, ...head(behind, front), ...at(0, 0, 0.95, 0.85, gear)];

const claw = [
  line('M-.5 0Q-.62-1.1-.2-1.2L-.36-1.62L0-1.3L.3-1.6L.24-1.18Q.62-1 .5 0L.22-.1L0 0L-.24-.1Z', INK, 0.09),
  fill('M-.5 0Q-.62-1.1-.2-1.2L-.36-1.62L0-1.3L.3-1.6L.24-1.18Q.62-1 .5 0L.22-.1L0 0L-.24-.1Z', ENEMY.light),
  fill('M0-1.28L.3-1.6L.24-1.18Q.62-1 .5 0L.22-.1L0 0Z', ENEMY.dark),
  fill('M-.28-.95L-.05-.85L-.26-.78ZM.26-.95L.05-.85L.24-.78Z', '#ffe9c9'),
];

const FIGURES = {
  sword: hero([], [fill('M-1.08.2Q-1.2-1.2 0-1.15Q1.2-1.2 1.08.2L.7-.35L.3-.05L-.1-.45L-.6 0Z', '#7a3b22')], [
    line('M.34-.62L1.1-1.42', INK, 0.18), line('M.34-.62L1.1-1.42', STEEL, 0.1), line('M.32-.82L.54-.6', WOOD, 0.08),
  ]),
  shield: hero([], [fill('M-1.07.1Q-1.15-1.15 0-1.15Q1.15-1.15 1.07.1Q0-.7-1.07.1Z', '#3a3f46'), fill('M-1.1-.3Q0-1 1.1-.3L1-.65Q0-1.3-1-.65Z', STEEL)], [
    line('M.08-.95L.66-1L.74-.5L.44-.05L.1-.35Z', INK, 0.12), fill('M.08-.95L.66-1L.74-.5L.44-.05L.1-.35Z', STEEL), fill('M.38-.97L.66-1L.74-.5L.44-.05Z', '#8fa1a6'),
  ]),
  staff: hero([fill('M-1.05-.2Q-1.3 1.5-.8 1.7L-.5.6H.5L.8 1.7Q1.3 1.5 1.05-.2Z', '#c9a24a')], [fill('M-1.05.15Q-1.1-1.1 0-1.1Q1.1-1.1 1.05.15Q.5-.5 0-.3Q-.6-.5-1.05.15Z', '#c9a24a')], [
    line('M.54.05V-1.45', INK, 0.15), line('M.54.05V-1.45', WOOD, 0.08),
    fill('M.29-1.66A.25.25 0 1 1 .79-1.66A.25.25 0 1 1 .29-1.66', INK), fill('M.35-1.66A.19.19 0 1 1 .73-1.66A.19.19 0 1 1 .35-1.66', '#8ff0a8'), fill('M.54-1.85A.19.19 0 0 1 .54-1.47Z', '#2fa860'),
  ]),
  wand: hero([], [fill('M-1.07.25Q-1.15-1.15 0-1.15Q1.15-1.15 1.07.25L.6-.45L.1-.2L-.5-.5Z', '#e8e4dc')], [
    line('M.36-.55L.68-1.08', INK, 0.15), line('M.36-.55L.68-1.08', WOOD, 0.08),
    line('M.76-1.58Q.8-1.27 1.1-1.24Q.8-1.2 .76-.9Q.72-1.2 .42-1.24Q.72-1.27 .76-1.58Z', INK, 0.12), fill('M.76-1.58Q.8-1.27 1.1-1.24Q.8-1.2 .76-.9Q.72-1.2 .42-1.24Q.72-1.27 .76-1.58Z', '#c39bff'),
  ]),
  claw,
  hammer: [
    ...at(0, 0, 1.12, 0.94, claw),
    line('M.42-.1L.72-1.25', INK, 0.16), line('M.42-.1L.72-1.25', WOOD, 0.09),
    line('M.42-1.5L1.06-1.34L.98-1.04L.34-1.2Z', INK, 0.1), fill('M.42-1.5L1.06-1.34L.98-1.04L.34-1.2Z', '#8d979c'),
  ],
  gun: [
    line('M-.4 0L-.3-1.1Q0-1.75 .3-1.1L.4 0Z', INK, 0.09),
    fill('M-.4 0L-.3-1.1Q0-1.75 .3-1.1L.4 0Z', ENEMY.light),
    fill('M0-1.42Q.2-1.4 .3-1.1L.4 0H0Z', ENEMY.dark),
    fill('M-.13-1.02A.13.13 0 1 1 .13-1.02A.13.13 0 1 1-.13-1.02', '#ffe9c9'),
    fill('M-.1-.85H1V-.68H-.1Z', INK),
  ],
  crown: [
    ...claw,
    line('M-.34-1.3L-.42-1.72L-.16-1.52L0-1.82L.16-1.52L.42-1.72L.34-1.3Z', INK, 0.09),
    fill('M-.34-1.3L-.42-1.72L-.16-1.52L0-1.82L.16-1.52L.42-1.72L.34-1.3Z', '#f2b632'),
    line('M.4-.3L.86-1.25', INK, 0.17), line('M.4-.3L.86-1.25', STEEL, 0.1),
  ],
};

const HEROES = new Set(['sword', 'shield', 'staff', 'wand']);

// Metres per figure unit. The boss is wide, so it needs less height to look large.
export const figureSize = (u) => u.r * (u.stats.icon === 'crown' ? 1.9 : 2.5);
export const figureHeight = (u) => figureSize(u) * (u.stats.icon === 'crown' ? 1.82 : 1.6);

// Each figure is a cardboard piece with a white cut edge. It is painted once into a picture, because the edge is slow to draw.
const FRAME = { x: -1.5, y: -2.2, w: 3, h: 2.5 }; // the part of the figure's own units that the picture shows
const EDGE = 0.13;
const pictures = new Map();

function paint(g, icon, { edge = false, color } = {}) {
  for (const p of FIGURES[icon]) {
    g.save();
    if (p.sx) {
      g.translate(p.x, p.y);
      g.scale(p.sx, p.sy);
    }
    g.fillStyle = g.strokeStyle = color || p.color;
    g.lineWidth = (p.width || 0) + (edge ? EDGE / Math.sqrt((p.sx || 1) * (p.sy || 1)) : 0);
    if (p.width || edge) g.stroke(p.path);
    if (!p.width) g.fill(p.path);
    g.restore();
  }
}

// `size`: pixels per figure unit. The picture comes in a few sizes, so small figures stay smooth.
function picture(icon, size, white) {
  const level = 2 ** Math.max(4, Math.min(9, Math.ceil(Math.log2(size))));
  const key = `${icon} ${level} ${white}`;
  if (!pictures.has(key)) {
    const c = document.createElement('canvas');
    c.width = FRAME.w * level;
    c.height = FRAME.h * level;
    const g = c.getContext('2d');
    g.scale(level, level);
    g.translate(-FRAME.x, -FRAME.y);
    g.lineCap = g.lineJoin = 'round';
    paint(g, icon, { edge: true, color: white ? '#fff' : '#fffdf6' });
    if (!white) paint(g, icon);
    pictures.set(key, c);
  }
  return pictures.get(key);
}

// `size`: pixels per figure unit. `density`: device pixels per pixel. `flash`: 0 to 1, turns the figure white for a moment.
export function drawFigure(g, icon, x, y, size, { left = false, flash = 0, density = 1 } = {}) {
  g.save();
  g.translate(x, y);
  g.scale(left ? -size : size, size);
  g.imageSmoothingQuality = 'high';
  g.drawImage(picture(icon, size * density, false), FRAME.x, FRAME.y, FRAME.w, FRAME.h);
  if (flash > 0) {
    g.globalAlpha *= flash;
    g.drawImage(picture(icon, size * density, true), FRAME.x, FRAME.y, FRAME.w, FRAME.h);
  }
  g.restore();
}

// The face, for the party and the turn order: a square picture, `size` pixels wide.
export function faceOf(icon, size) {
  const c = document.createElement('canvas');
  c.className = 'face';
  c.width = c.height = size * 2;
  const g = c.getContext('2d');
  const [y, half] = HEROES.has(icon) ? [-1.12, 0.52] : [-0.92, 0.98];
  g.scale(size / half, size / half);
  g.translate(half, half - y);
  g.lineCap = g.lineJoin = 'round';
  paint(g, icon);
  return c;
}

const probe = document.createElement('canvas').getContext('2d');

// Whether the drawing covers a point, given in figure units from the feet.
export function figureCovers(icon, x, y, left = false) {
  return FIGURES[icon].some((p) => {
    const px = ((left ? -x : x) - (p.x || 0)) / (p.sx || 1);
    const py = (y - (p.y || 0)) / (p.sy || 1);
    probe.lineWidth = p.width || 1;
    return p.width ? probe.isPointInStroke(p.path, px, py) : probe.isPointInPath(p.path, px, py);
  });
}
