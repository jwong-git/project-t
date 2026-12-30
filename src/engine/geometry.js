// Plain geometry. All distances are in metres.
const EPS = 1e-6;

export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function pointToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

const side = (ax, ay, bx, by, px, py) => (bx - ax) * (py - ay) - (by - ay) * (px - ax);

function segmentToSegment(ax, ay, bx, by, cx, cy, dx, dy) {
  const crosses =
    side(ax, ay, bx, by, cx, cy) * side(ax, ay, bx, by, dx, dy) < 0 &&
    side(cx, cy, dx, dy, ax, ay) * side(cx, cy, dx, dy, bx, by) < 0;
  if (crosses) return 0;
  return Math.min(
    pointToSegment(ax, ay, cx, cy, dx, dy),
    pointToSegment(bx, by, cx, cy, dx, dy),
    pointToSegment(cx, cy, ax, ay, bx, by),
    pointToSegment(dx, dy, ax, ay, bx, by),
  );
}

export function insidePolygon(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Turns an arena into wall lines and round posts that a round unit must keep clear of.
export function createWorld(arena) {
  const walls = [];
  const addLoop = (points) =>
    points.forEach((p, i) => walls.push([...p, ...points[(i + 1) % points.length]]));
  addLoop(arena.polygon);
  const boxes = arena.obstacles.filter((o) => o.type === 'box');
  for (const o of boxes) {
    addLoop([[o.x, o.y], [o.x + o.w, o.y], [o.x + o.w, o.y + o.h], [o.x, o.y + o.h]]);
  }
  const xs = arena.polygon.map((p) => p[0]);
  const ys = arena.polygon.map((p) => p[1]);
  return {
    polygon: arena.polygon,
    obstacles: arena.obstacles,
    boxes,
    walls,
    posts: arena.obstacles.filter((o) => o.type === 'circle'),
    bounds: { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) },
  };
}

// Puts other obstacles into the same world object, for everyone who holds it.
export const setObstacles = (world, obstacles) => Object.assign(world, createWorld({ polygon: world.polygon, obstacles }));

// Can a circle of radius r stand at (x, y)? `blockers` are other units.
export function pointFree(world, blockers, x, y, r) {
  if (!insidePolygon(world.polygon, x, y)) return false;
  if (world.boxes.some((b) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h)) return false;
  if (world.walls.some((w) => pointToSegment(x, y, w[0], w[1], w[2], w[3]) < r - EPS)) return false;
  const hitsRound = (c) => Math.hypot(x - c.x, y - c.y) < c.r + r - EPS;
  return !world.posts.some(hitsRound) && !blockers.some(hitsRound);
}

// Room left around a circle of radius r at (x, y). Negative means it does not fit there.
export function clearance(world, blockers, x, y, r) {
  const wall = Math.min(...world.walls.map((w) => pointToSegment(x, y, w[0], w[1], w[2], w[3])));
  const open = insidePolygon(world.polygon, x, y) && !world.boxes.some((b) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h);
  return Math.min(open ? wall : -wall, ...[...world.posts, ...blockers].map((c) => Math.hypot(x - c.x, y - c.y) - c.r)) - r;
}

// Can a circle of radius r slide from a to b? Both ends must already be free.
export function pathFree(world, blockers, a, b, r) {
  for (const w of world.walls) {
    if (segmentToSegment(a.x, a.y, b.x, b.y, w[0], w[1], w[2], w[3]) < r - EPS) return false;
  }
  const hitsRound = (c) => pointToSegment(c.x, c.y, a.x, a.y, b.x, b.y) < c.r + r - EPS;
  return !world.posts.some(hitsRound) && !blockers.some(hitsRound);
}

// How far an attack from `from` travels before an obstacle or an arena wall stops it. Units do not.
function rayLength(world, from, angle) {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  let best = Infinity;
  for (const [ax, ay, bx, by] of world.walls) {
    const ex = bx - ax;
    const ey = by - ay;
    const cross = dx * ey - dy * ex;
    if (Math.abs(cross) < 1e-12) continue;
    const t = ((ax - from.x) * ey - (ay - from.y) * ex) / cross;
    const u = ((ax - from.x) * dy - (ay - from.y) * dx) / cross;
    if (t > 0 && u >= 0 && u <= 1) best = Math.min(best, t);
  }
  for (const p of world.posts) {
    const along = (p.x - from.x) * dx + (p.y - from.y) * dy;
    const gap = p.r ** 2 - ((p.x - from.x) ** 2 + (p.y - from.y) ** 2 - along ** 2);
    if (gap > 0 && along > 0) best = Math.min(best, along - Math.sqrt(gap));
  }
  return best;
}

// How well `unit` can be seen from `from`. `clear`: nothing is near the line between them.
// Otherwise `angles` holds directions that cross its body, close together and right beside every edge,
// and `sight(angle)` tells how far an attack gets in that direction.
export function viewOf(world, from, unit) {
  const clear =
    !world.posts.some((p) => pointToSegment(p.x, p.y, from.x, from.y, unit.x, unit.y) < p.r + unit.r) &&
    !world.walls.some((w) => segmentToSegment(from.x, from.y, unit.x, unit.y, ...w) < unit.r);
  if (clear) return { clear };
  const middle = Math.atan2(unit.y - from.y, unit.x - from.x);
  const half = Math.asin(Math.min(1, unit.r / dist(from, unit)));
  const offs = Array.from({ length: 41 }, (_, i) => (half * (i - 20)) / 20.001);
  const beside = (angle) => {
    const off = Math.atan2(Math.sin(angle - middle), Math.cos(angle - middle));
    for (const o of [off - 1e-4, off + 1e-4]) if (Math.abs(o) < half) offs.push(o);
  };
  for (const [x, y] of world.walls) beside(Math.atan2(y - from.y, x - from.x));
  for (const p of world.posts) {
    const edge = Math.asin(Math.min(1, p.r / dist(p, from)));
    const to = Math.atan2(p.y - from.y, p.x - from.x);
    beside(to - edge);
    beside(to + edge);
  }
  return { clear, angles: offs.sort((a, b) => a - b).map((o) => middle + o), sight: (angle) => rayLength(world, from, angle) };
}

// Where a ray from `from` enters and leaves a circle, as distances, or null if it misses.
export function throughCircle(from, angle, c, r) {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const along = (c.x - from.x) * dx + (c.y - from.y) * dy;
  const gap = r * r - ((c.x - from.x) * dy - (c.y - from.y) * dx) ** 2;
  if (gap < 0 || along + Math.sqrt(gap) < 0) return null;
  return [Math.max(0, along - Math.sqrt(gap)), along + Math.sqrt(gap)];
}

// Outline of everything an attack from this spot can reach, before its own range and shape.
export function sightOutline(world, from) {
  const angles = Array.from({ length: 180 }, (_, i) => (i * Math.PI) / 90 - Math.PI);
  const around = (angle) => angles.push(angle - 1e-4, angle, angle + 1e-4);
  for (const [x, y] of world.walls) around(Math.atan2(y - from.y, x - from.x));
  for (const p of world.posts) {
    const middle = Math.atan2(p.y - from.y, p.x - from.x);
    const half = Math.asin(Math.min(1, p.r / dist(p, from)));
    for (let k = -4; k <= 4; k++) around(middle + (half * k) / 4);
  }
  return angles
    .map((a) => Math.atan2(Math.sin(a), Math.cos(a)))
    .sort((a, b) => a - b)
    .map((a) => {
      const d = rayLength(world, from, a);
      return { x: from.x + Math.cos(a) * d, y: from.y + Math.sin(a) * d };
    });
}
