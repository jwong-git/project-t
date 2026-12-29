// The board game look: a printed board on a wooden table, books and wooden counters as obstacles.
// Everything is given in arena metres and goes through the camera.
const INK = '#33210f';
export const BLOCK_HEIGHT = 1.29; // metres; only drawn, the rules do not use it
const TABLE = -0.5; // the table lies this far below the board
const ring = (x, y, r, n) => Array.from({ length: n }, (_, i) => [x + r * Math.cos((i / n) * Math.PI * 2), y + r * Math.sin((i / n) * Math.PI * 2)]);

// Colours of one obstacle, from the bottom up: top, front, side, rim. `inset`: metres wider or narrower.
export const LAYERS = {
  box: [
    { colors: ['#2f6f8f', '#20516a', '#1a4458', '#4b8cad'], inset: 0 },
    { colors: ['#b8452f', '#8c2f1e', '#762617', '#d2644d'], inset: -0.12 },
    { colors: ['#e0a93a', '#b38223', '#99701c', '#f0c266'], inset: -0.04 },
  ],
  post: [
    { colors: ['#d9b27c', '#a97f4a', '#956e3e', '#e9c998'], inset: 0 },
    { colors: ['#8a5c34', '#694322', '#5a391c', '#a77648'], inset: 0 },
    { colors: ['#d9b27c', '#a97f4a', '#956e3e', '#e9c998'], inset: 0 },
  ],
};

// The outline moved outwards by `d` metres. The arena's corners run clockwise on the screen.
function grow(polygon, d) {
  const n = polygon.length;
  const sides = polygon.map(([ax, ay], i) => {
    const [bx, by] = polygon[(i + 1) % n];
    const long = Math.hypot(bx - ax, by - ay);
    return [(by - ay) / long, (ax - bx) / long];
  });
  return polygon.map(([x, y], i) => {
    const [ax, ay] = sides[(i + n - 1) % n];
    const [bx, by] = sides[i];
    const k = d / (1 + ax * bx + ay * by);
    return [x + (ax + bx) * k, y + (ay + by) * k];
  });
}

// Height lines printed on the board, a different piece of land for every battle.
const height = (x, y) => Math.sin(x * 0.23 + 1.3) + Math.cos(y * 0.31 - 0.4) + 0.7 * Math.sin((x + y) * 0.17) + 0.45 * Math.cos((x - 1.6 * y) * 0.34);
function contours({ x: left, y: top, w, h }, seed) {
  const lines = [];
  const d = 0.8;
  const at = (x, y) => height(x + seed * 13, y + seed * 7);
  for (let x = left; x < left + w; x += d) {
    for (let y = top; y < top + h; y += d) {
      const square = [[x, y], [x + d, y], [x + d, y + d], [x, y + d]].map((p) => [p, at(...p)]);
      for (let level = -2.8; level < 3.2; level += 0.4) {
        const cut = [];
        square.forEach(([p, a], i) => {
          const [q, b] = square[(i + 1) % 4];
          if (a < level === b < level) return;
          const t = (level - a) / (b - a);
          cut.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
        });
        for (let i = 0; i + 1 < cut.length; i += 2) lines.push([cut[i], cut[i + 1]]);
      }
    }
  }
  return lines;
}

export class Board {
  constructor(world, index) {
    this.world = world;
    const { bounds: o, polygon } = world;
    this.rim = grow(polygon, 0.75);
    this.gold = grow(polygon, 0.38);
    this.lines = contours(o, index);
    this.crosses = [];
    for (let x = o.x + 2; x < o.x + o.w; x += 2) {
      for (let y = o.y + 2; y < o.y + o.h; y += 2) this.crosses.push([[x - 0.12, y], [x + 0.12, y]], [[x, y - 0.12], [x, y + 0.12]]);
    }
    const middle = o.x + o.w / 2;
    this.folds = [[-0.05, '#c9b68e'], [0.05, '#fbf3df']].map(([d, color]) => ({ color, line: [[middle + d, o.y], [middle + d, o.y + o.h]] }));
    this.dice = [[o.x - 2.1, o.y + 3.6, 0.5, 2], [o.x - 1.9, o.y + 5.2, 1.1, 4], [o.x + o.w + 2.2, o.y + 7.4, 0.3, 2]];
  }

  // `onFloor(points, closed, height)` makes a path, `sides(points, low, high)` the upright sides that can be seen.
  // `seen`: the part of the table on the screen, in metres.
  paint(g, { onFloor, sides, seen, w, h }) {
    const fill = (path, color, line, width = 1) => {
      g.fillStyle = color;
      g.fill(path);
      if (!line) return;
      g.strokeStyle = line;
      g.lineWidth = width;
      g.stroke(path);
    };
    const lines = (list, color, width) => {
      const all = new Path2D();
      for (const line of list) all.addPath(onFloor(line, false));
      g.strokeStyle = color;
      g.lineWidth = width;
      g.stroke(all);
    };
    g.save();
    g.lineJoin = g.lineCap = 'round';
    g.fillStyle = '#7a4a2c';
    g.fillRect(0, 0, w, h);
    const plank = 2.2;
    for (let i = Math.floor(seen.top / plank); i * plank < seen.bottom; i++) {
      const y = i * plank;
      fill(onFloor([[seen.left, y], [seen.right, y], [seen.right, y + plank], [seen.left, y + plank]], true, TABLE), ['#80502f', '#774829', '#865533'][((i % 3) + 3) % 3], '#5e371e', 2);
    }
    const shadow = 'rgba(30,14,4,.4)';
    fill(onFloor(this.rim.map(([x, y]) => [x + 0.35, y + 0.45]), true, TABLE), shadow);
    for (const { path } of sides(this.rim, TABLE, 0)) fill(path, '#c9b68e', '#c9b68e');
    fill(onFloor(this.rim), '#1d5a57', '#123f3d', 2);
    g.strokeStyle = '#e6c76a';
    g.lineWidth = 2.5;
    g.stroke(onFloor(this.gold));
    const floor = onFloor(this.world.polygon);
    fill(floor, '#efe3c6', '#123f3d', 2);
    for (const [x, y, angle, pips] of this.dice) {
      const base = [0, 1, 2, 3].map((i) => [x + 0.5 * Math.cos(angle + (i * Math.PI) / 2), y + 0.5 * Math.sin(angle + (i * Math.PI) / 2)]);
      fill(onFloor(base.map(([a, b]) => [a + 0.2, b + 0.2]), true, TABLE), shadow);
      for (const { path, front } of sides(base, TABLE, 0.2)) fill(path, front > 0.5 ? '#dccfb4' : '#c9ba9c');
      fill(onFloor(base, true, 0.2), '#fffaf0');
      for (const [a, b] of [[-0.2, 0], [0.2, 0], [0, -0.2], [0, 0.2]].slice(0, pips)) fill(onFloor(ring(x + a, y + b, 0.065, 12), true, 0.2), '#a52f1c');
    }
    g.clip(floor);
    lines(this.lines, '#d8c69d', 2);
    lines(this.crosses, '#b59f70', 1.6);
    for (const { line, color } of this.folds) lines([line], color, 2.5);
    g.restore();
  }
}
export { INK };
