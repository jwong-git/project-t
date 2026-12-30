// The last boss moves the obstacles of the board. The new places are announced one turn before they count.
import { createWorld, dist, insidePolygon, pointFree, pointToSegment, setObstacles } from './geometry.js';
import { staysOpen } from './pathing.js';

const middle = (o) => (o.type === 'box' ? { x: o.x + o.w / 2, y: o.y + o.h / 2 } : { x: o.x, y: o.y });
const corners = (o) => [[o.x, o.y], [o.x + o.w, o.y], [o.x + o.w, o.y + o.h], [o.x, o.y + o.h]];

// The gap between an obstacle and a circle.
const gapToCircle = (o, c) => {
  if (o.type === 'circle') return dist(o, c) - o.r - c.r;
  const dx = Math.max(o.x - c.x, 0, c.x - o.x - o.w);
  const dy = Math.max(o.y - c.y, 0, c.y - o.y - o.h);
  return Math.hypot(dx, dy) - c.r;
};
function gapBetween(a, b) {
  if (b.type === 'circle') return gapToCircle(a, b);
  if (a.type === 'circle') return gapToCircle(b, a);
  return Math.hypot(Math.max(a.x - b.x - b.w, 0, b.x - a.x - a.w), Math.max(a.y - b.y - b.h, 0, b.y - a.y - a.h));
}

function insideBoard(world, o, room) {
  if (o.type === 'circle') return pointFree({ ...world, boxes: [], posts: [], walls: world.polygon.map((p, i) => [...p, ...world.polygon[(i + 1) % world.polygon.length]]) }, [], o.x, o.y, o.r + room);
  const edges = world.polygon.map((p, i) => [...p, ...world.polygon[(i + 1) % world.polygon.length]]);
  return corners(o).every(([x, y]) => insidePolygon(world.polygon, x, y) && edges.every((e) => pointToSegment(x, y, ...e) >= room))
    && world.polygon.every(([x, y]) => gapToCircle(o, { x, y, r: 0 }) >= room);
}

// Who stands on, or too close to, an obstacle at this place.
const isClear = (units, o, room) => units.every((u) => gapToCircle(o, u) >= room);

// New places for the arena's own obstacles, or null if none can be found: [{ from, to }]. Raised walls stay.
export function planShuffle(battle) {
  const { world, rng } = battle;
  const { room, least } = battle.data.tricks.shuffle;
  const { bounds } = world;
  const units = battle.alive();
  for (let tries = 0; tries < 12; tries++) {
    const moves = [];
    const placed = world.obstacles.filter((o) => o.raised);
    for (const from of world.obstacles.filter((o) => !o.raised)) {
      let to = null;
      for (let i = 0; i < 60 && !to; i++) {
        const spot = { ...from, x: bounds.x + rng.next() * bounds.w, y: bounds.y + rng.next() * bounds.h };
        if (dist(middle(spot), middle(from)) < least || !insideBoard(world, spot, room)) continue;
        if (placed.every((o) => gapBetween(spot, o) >= room) && isClear(units, spot, 0.3)) to = spot;
      }
      if (!to) break;
      placed.push(to);
      moves.push({ from, to });
    }
    if (moves.length < world.obstacles.filter((o) => !o.raised).length) continue;
    if (staysOpen(world, createWorld({ polygon: world.polygon, obstacles: placed }), units)) return moves;
  }
  return null;
}

// Moves what can move. An obstacle stays where it is if someone stands on its new place, or if it would close a way.
export function runShuffle(battle, plan) {
  const { world } = battle;
  const units = battle.alive();
  const done = [];
  let left = plan.filter(({ from }) => world.obstacles.includes(from));
  const tryAll = (moves) => {
    const obstacles = world.obstacles.map((o) => moves.find((m) => m.from === o)?.to ?? o);
    const fits = moves.every(({ to }) => isClear(units, to, 0) && obstacles.every((o) => o === to || gapBetween(o, to) >= 0));
    return fits && staysOpen(world, createWorld({ polygon: world.polygon, obstacles }), units) ? obstacles : null;
  };
  const go = (moves, obstacles) => {
    setObstacles(world, obstacles);
    done.push(...moves);
    left = left.filter((m) => !moves.includes(m));
  };
  const all = tryAll(left);
  if (all) go(left, all);
  // Otherwise one by one, as long as another one finds its place free.
  for (let again = true; again; ) {
    again = false;
    for (const move of left) {
      const obstacles = tryAll([move]);
      if (!obstacles) continue;
      go([move], obstacles);
      again = true;
      break;
    }
  }
  return done;
}
