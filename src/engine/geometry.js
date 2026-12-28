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
    boxes,
    walls,
    posts: arena.obstacles.filter((o) => o.type === 'circle'),
    bounds: { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) },
  };
}

// Can a circle of radius r stand at (x, y)? `blockers` are other units.
export function pointFree(world, blockers, x, y, r) {
  if (!insidePolygon(world.polygon, x, y)) return false;
  if (world.boxes.some((b) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h)) return false;
  if (world.walls.some((w) => pointToSegment(x, y, w[0], w[1], w[2], w[3]) < r - EPS)) return false;
  const hitsRound = (c) => Math.hypot(x - c.x, y - c.y) < c.r + r - EPS;
  return !world.posts.some(hitsRound) && !blockers.some(hitsRound);
}

// Can a circle of radius r slide from a to b? Both ends must already be free.
export function pathFree(world, blockers, a, b, r) {
  for (const w of world.walls) {
    if (segmentToSegment(a.x, a.y, b.x, b.y, w[0], w[1], w[2], w[3]) < r - EPS) return false;
  }
  const hitsRound = (c) => pointToSegment(c.x, c.y, a.x, a.y, b.x, b.y) < c.r + r - EPS;
  return !world.posts.some(hitsRound) && !blockers.some(hitsRound);
}
