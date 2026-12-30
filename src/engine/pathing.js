// Free movement: finds every spot a unit can walk to within a distance budget.
// It is a shortest-path search on a fine grid, where each step may cut straight
// back to an earlier corner. Paths are therefore straight lines around obstacles,
// and their real length is what counts against MOV.
import { clearance, dist, pathFree, pointFree } from './geometry.js';

export const CELL = 0.25;

class Heap {
  items = [];
  push(cost, node) {
    const a = this.items;
    let i = a.push([cost, node]) - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.items;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      for (let i = 0; ; ) {
        const l = 2 * i + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (l + 1 < a.length && a[l + 1][0] < a[m][0]) m = l + 1;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

// `margin` searches a little past the budget, so that a drawing can place the edge exactly.
export function reachField(world, blockers, start, radius, budget, margin = 0) {
  const limit = budget + margin;
  const { bounds } = world;
  const cols = Math.round(bounds.w / CELL);
  const rows = Math.round(bounds.h / CELL);
  const cost = new Float64Array(cols * rows).fill(Infinity);
  const parent = new Int32Array(cols * rows).fill(-1); // -1 = the start point
  const free = new Int8Array(cols * rows); // 0 = unknown, 1 = free, -1 = blocked
  const done = new Uint8Array(cols * rows);
  const at = (i) => ({ x: bounds.x + ((i % cols) + 0.5) * CELL, y: bounds.y + (Math.floor(i / cols) + 0.5) * CELL });
  const isFree = (i) => {
    if (!free[i]) {
      const p = at(i);
      free[i] = pointFree(world, blockers, p.x, p.y, radius) ? 1 : -1;
    }
    return free[i] === 1;
  };
  const clear = (a, b) => pathFree(world, blockers, a, b, radius);
  const heap = new Heap();
  const offer = (i, c, from) => {
    if (c <= limit && c < cost[i] - 1e-9) {
      cost[i] = c;
      parent[i] = from;
      heap.push(c, i);
    }
  };

  const sc = Math.floor((start.x - bounds.x) / CELL);
  const sr = Math.floor((start.y - bounds.y) / CELL);
  for (let r = Math.max(0, sr - 3); r <= Math.min(rows - 1, sr + 3); r++) {
    for (let c = Math.max(0, sc - 3); c <= Math.min(cols - 1, sc + 3); c++) {
      const i = r * cols + c;
      if (isFree(i) && clear(start, at(i))) offer(i, dist(start, at(i)), -1);
    }
  }

  while (heap.items.length) {
    const [, i] = heap.pop();
    if (done[i]) continue;
    done[i] = 1;
    const here = at(i);
    const from = parent[i];
    const corner = from < 0 ? start : at(from);
    const cornerCost = from < 0 ? 0 : cost[from];
    const col = i % cols;
    const row = Math.floor(i / cols);
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const c = col + dc;
        const r = row + dr;
        if ((!dr && !dc) || c < 0 || r < 0 || c >= cols || r >= rows) continue;
        const n = r * cols + c;
        if (done[n] || !isFree(n)) continue;
        const p = at(n);
        const direct = cornerCost + dist(corner, p);
        if (direct < cost[n] - 1e-9 && direct <= limit && clear(corner, p)) offer(n, direct, from);
        else {
          const step = cost[i] + dist(here, p);
          if (step < cost[n] - 1e-9 && step <= limit && clear(here, p)) offer(n, step, i);
        }
      }
    }
  }

  const cells = [];
  for (let i = 0; i < cost.length; i++) if (cost[i] <= budget) cells.push({ ...at(i), cost: cost[i], i });

  const trace = (i) => {
    const points = [];
    for (let k = i; k >= 0; k = parent[k]) points.unshift(at(k));
    return [{ x: start.x, y: start.y }, ...points];
  };

  // Path to an exact point. Outside the reachable area it stops at the closest reachable spot.
  const pathTo = (target) => {
    if (!cells.length) return null;
    const point = { x: target.x, y: target.y };
    if (pointFree(world, blockers, point.x, point.y, radius)) {
      const straight = dist(start, point);
      if (straight <= budget && clear(start, point)) return { points: [{ x: start.x, y: start.y }, point], length: straight };
      let best = null;
      for (const cell of cells) {
        if (Math.abs(cell.x - point.x) > 0.5 || Math.abs(cell.y - point.y) > 0.5) continue;
        for (const via of [parent[cell.i], cell.i]) {
          if (via < 0) continue;
          const v = at(via);
          const length = cost[via] + dist(v, point);
          if (length <= budget && (!best || length < best.length) && clear(v, point)) best = { via, length };
        }
      }
      if (best) return { points: [...trace(best.via), point], length: best.length };
    }
    let near = cells[0];
    for (const cell of cells) if (dist(cell, point) < dist(near, point)) near = cell;
    return { points: trace(near.i), length: near.cost };
  };

  // How far inside the area a cell is, in metres. Negative means outside it.
  const depth = (i) => {
    const p = at(i);
    const room = clearance(world, blockers, p.x, p.y, radius);
    return room < 0 ? room : Math.min(room, Math.max(budget - cost[i], -CELL));
  };

  return { cells, cols, budget, pathTo, depth };
}

// Cuts a path short once it reaches `length` metres.
export function trimPath(points, length) {
  const out = [points[0]];
  let left = length;
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const d = dist(a, b);
    if (d >= left) {
      const t = d === 0 ? 0 : left / d;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      return { points: out, length: total + left };
    }
    out.push(b);
    left -= d;
    total += d;
  }
  return { points: out, length: total };
}

// ---- Is the ground still in one piece? For obstacles that appear or move during a battle ----

// Numbers every connected piece of ground for units of this radius, without looking at units. 0: no room there.
function pieces(world, radius) {
  const { bounds } = world;
  const cols = Math.round(bounds.w / CELL);
  const rows = Math.round(bounds.h / CELL);
  const at = (i) => ({ x: bounds.x + ((i % cols) + 0.5) * CELL, y: bounds.y + (Math.floor(i / cols) + 0.5) * CELL });
  const label = new Int32Array(cols * rows).fill(-1);
  // A little extra room makes every step between two neighbouring cells a legal walk.
  for (let i = 0; i < label.length; i++) if (!pointFree(world, [], at(i).x, at(i).y, radius + 0.04)) label[i] = 0;
  let count = 0;
  for (let i = 0; i < label.length; i++) {
    if (label[i] >= 0) continue;
    label[i] = ++count;
    const todo = [i];
    while (todo.length) {
      const k = todo.pop();
      const [col, row] = [k % cols, Math.floor(k / cols)];
      for (const [c, r] of [[col - 1, row], [col + 1, row], [col, row - 1], [col, row + 1]]) {
        const n = r * cols + c;
        if (c < 0 || r < 0 || c >= cols || r >= rows || label[n] >= 0) continue;
        label[n] = count;
        todo.push(n);
      }
    }
  }
  return { label, at };
}

// Whether everyone who could walk to each other in `before` still can in `after`, and nobody in `units` is walled in.
export function staysOpen(before, after, units) {
  for (const radius of new Set(units.map((u) => u.r))) {
    const old = pieces(before, radius);
    const now = pieces(after, radius);
    const partner = new Map(); // each old piece must still be one piece
    for (let i = 0; i < now.label.length; i++) {
      if (!old.label[i] || !now.label[i]) continue;
      if (!partner.has(old.label[i])) partner.set(old.label[i], now.label[i]);
      else if (partner.get(old.label[i]) !== now.label[i]) return false;
    }
    for (const u of units) {
      if (u.r !== radius) continue;
      const exit = now.label.some((l, i) => {
        if (!l) return false;
        const p = now.at(i);
        return Math.abs(p.x - u.x) < 0.8 && Math.abs(p.y - u.y) < 0.8 && partner.get(old.label[i]) === l && pathFree(after, [], u, p, radius);
      });
      if (!exit) return false;
    }
  }
  return true;
}
