// Draws the battlefield in 2.5D and plays battle events as animations.
// Marks on the floor are arena points put through the camera. Figures stand upright and face the screen.
import { insidePolygon, sightOutline } from '../engine/geometry.js';
import { CELL } from '../engine/pathing.js';
import { Camera } from './camera.js';
import { drawContours } from './contours.js';
import { drawFigure, figureCovers, figureHeight, figureSize } from './figures.js';
import { drawBubble } from './sprites.js';

const NUM = '"Share Tech Mono", ui-monospace, Consolas, monospace';
const TEXT = 'Manrope, system-ui, sans-serif';
const HERO_AIM = '#f2b632';
const ENEMY_AIM = '#e5482d';
const BLOCKED = '#a9b4b7';
const BUBBLE_TEXT = { heal: ['HP', '#1c8a4c'], mp: ['MP', '#1f66c4'], buff: ['ATK, MAG +20%', '#b87400'] };
const BLOCK_HEIGHT = 1.3; // metres
const FLOOR_DEPTH = 0.8; // the arena is a slab this thick
const SEE_THROUGH = 0.3;
const circle = (c, r, n = 48) => Array.from({ length: n }, (_, i) => [c.x + r * Math.cos((i / n) * Math.PI * 2), c.y + r * Math.sin((i / n) * Math.PI * 2)]);
const corners = (b) => [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]];

// The outline around a set of points.
function hull(points) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list) => {
    const out = [];
    for (const p of list) {
      while (out.length > 1) {
        const [a, b] = out.slice(-2);
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const angleTo = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);

export class View {
  speed = 1;
  units = [];
  bubbles = [];
  texts = [];
  effects = [];
  tweens = new Set();
  aim = null;
  path = null;
  activeId = null;
  shake = 0;
  camera = new Camera();
  clock = 0;

  constructor(canvas) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.resizer = new ResizeObserver(() => this.resize());
    this.resizer.observe(canvas.parentElement);
    let last = performance.now();
    const frame = (now) => {
      this.step(Math.min(0.05, (now - last) / 1000) * this.speed);
      last = now;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  setBattle(battle) {
    this.battle = battle;
    this.blocks = null;
    this.units = battle.units.map((u) => ({
      id: u.id, stats: u.stats, name: u.name, r: u.r, x: u.x, y: u.y, hp: u.hp, shownHp: u.hp, buff: 0,
      facing: u.side === 'hero' ? 0 : Math.PI, flash: 0, fade: u.hp > 0 ? 1 : 0,
    }));
    this.bubbles = [];
    this.texts = [];
    this.effects = [];
    this.setReach(null);
    this.aim = this.path = this.activeId = null;
    this.resize();
  }

  // ---- Layout ----

  resize() {
    const box = this.canvas.parentElement.getBoundingClientRect();
    if (!box.width || !box.height) return;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = box.width;
    this.h = box.height;
    this.canvas.width = Math.round(box.width * this.dpr);
    this.canvas.height = Math.round(box.height * this.dpr);
    if (!this.battle) return;
    const tall = Math.max(...this.units.map(figureHeight));
    this.camera.fit(this.battle.world, box.width, box.height, Math.min(28, box.width * 0.03), tall, FLOOR_DEPTH);
    this.refreshCamera();
  }

  // Repaints everything that is kept as a picture. Call it after the camera has moved.
  refreshCamera() {
    const { middle } = this.camera;
    this.scale = this.camera.project(middle.x, middle.y).s;
    this.#paintGround();
    this.#buildBlocks();
    if (this.reach) this.setReach(this.reach);
  }

  // The floor point under the pointer.
  toWorld(clientX, clientY) {
    const box = this.canvas.getBoundingClientRect();
    return this.camera.unproject(clientX - box.left, clientY - box.top);
  }

  toClient(p) {
    const box = this.canvas.getBoundingClientRect();
    const { x, y } = this.camera.project(p.x, p.y);
    return { x: box.left + x, y: box.top + y };
  }

  // Where a unit's upright figure is on the screen: the middle, and half its width and height, in client pixels.
  figureBox(u, room = 0) {
    const feet = this.toClient(u);
    const { s } = this.camera.project(u.x, u.y);
    const half = (figureHeight(u) * s) / 2;
    return { x: feet.x, y: feet.y - half, r: (u.r + room) * s, h: half + room * s };
  }

  // How far the pointer is from a unit, in metres: from its figure or from the round space it takes on the floor.
  // Zero or less: the pointer is on it.
  distanceTo(u, clientX, clientY) {
    const floor = this.toWorld(clientX, clientY);
    const feet = this.toClient(u);
    const { s } = this.camera.project(u.x, u.y);
    const up = (feet.y - clientY) / s;
    const body = Math.hypot((clientX - feet.x) / s, up - Math.max(u.r, Math.min(figureHeight(u) - u.r, up))) - u.r;
    return Math.min(body, Math.hypot(floor.x - u.x, floor.y - u.y) - u.r);
  }

  // Whether the unit's drawing itself is under the pointer, not only the space around it.
  isDrawnAt(u, clientX, clientY) {
    const feet = this.toClient(u);
    const size = figureSize(u) * this.camera.project(u.x, u.y).s;
    return figureCovers(u.stats.icon, (clientX - feet.x) / size, (clientY - feet.y) / size, this.units[u.id].left);
  }

  #layer() {
    const c = document.createElement('canvas');
    c.width = this.canvas.width;
    c.height = this.canvas.height;
    const g = c.getContext('2d');
    g.scale(this.dpr, this.dpr);
    return [c, g];
  }

  // A line or shape on the floor, from arena points.
  #onFloor(points, closed = true, height = 0) {
    const path = new Path2D();
    for (const [x, y] of points) {
      const p = this.camera.project(x, y, height);
      path.lineTo(p.x, p.y);
    }
    if (closed) path.closePath();
    return path;
  }

  // The upright sides of a prism that face the camera, back to front.
  #sides(points, low, high) {
    const { camera } = this;
    const sides = [];
    points.forEach(([ax, ay], i) => {
      const [bx, by] = points[(i + 1) % points.length];
      const a = camera.project(ax, ay, low);
      const b = camera.project(bx, by, low);
      const c = camera.project(bx, by, high);
      const d = camera.project(ax, ay, high);
      if ((b.x - a.x) * (d.y - a.y) - (b.y - a.y) * (d.x - a.x) <= 0) return;
      const path = new Path2D();
      for (const p of [a, b, c, d]) path.lineTo(p.x, p.y);
      path.closePath();
      sides.push({ path, depth: ay + by, front: Math.abs(bx - ax) / (Math.hypot(bx - ax, by - ay) || 1) });
    });
    return sides.sort((a, b) => a.depth - b.depth);
  }

  #paintGround() {
    const [canvas, g] = this.#layer();
    const { world, index } = this.battle;
    const { bounds } = world;
    const px = this.scale;
    drawContours(g, this.w, this.h, 4 + index, 'rgba(143,233,224,.13)');
    for (const { path, front } of this.#sides(world.polygon, -FLOOR_DEPTH, 0)) {
      g.fillStyle = g.strokeStyle = front > 0.5 ? '#6f8784' : '#5a706d';
      g.lineWidth = 1;
      g.fill(path);
      g.stroke(path);
    }
    const floor = this.#onFloor(world.polygon);
    g.fillStyle = '#dde2df';
    g.fill(floor);
    g.save();
    g.clip(floor);
    const metre = 41; // the contour pattern is made for this many pixels
    const place = (x, y) => {
      const p = this.camera.project(bounds.x + x / metre, bounds.y + y / metre);
      return [p.x, p.y];
    };
    drawContours(g, bounds.w * metre, bounds.h * metre, 31 + index, 'rgba(16,20,24,.10)', 0.05, place);
    // One small cross per 2 metres, to judge distance by eye.
    g.strokeStyle = 'rgba(16,20,24,.28)';
    g.lineWidth = Math.max(0.8, 0.03 * px);
    for (let x = bounds.x + 2; x < bounds.x + bounds.w; x += 2) {
      for (let y = bounds.y + 2; y < bounds.y + bounds.h; y += 2) {
        g.stroke(this.#onFloor([[x - 0.12, y], [x + 0.12, y]], false));
        g.stroke(this.#onFloor([[x, y - 0.12], [x, y + 0.12]], false));
      }
    }
    // Shadows of the obstacles.
    g.fillStyle = 'rgba(12,15,18,.26)';
    for (const base of [...world.boxes.map(corners), ...world.posts.map((p) => circle(p, p.r))]) {
      g.fill(this.#onFloor(hull([...base, ...base.map(([x, y]) => [x + 0.55, y + 0.35])])));
    }
    g.restore();
    g.lineJoin = 'round';
    g.lineWidth = Math.max(2, 0.1 * px);
    g.strokeStyle = '#35dccb';
    g.stroke(floor);
    this.ground = canvas;
  }

  // The obstacles, drawn between the figures so that each can stand in front or behind.
  #buildBlocks() {
    const { world } = this.battle;
    const shapes = [
      // A unit beside a box is drawn first: only the side of the box that leans over it can cover it.
      ...world.boxes.map((b) => ({ base: corners(b), y: b.y + b.h })),
      ...world.posts.map((p) => ({ base: circle(p, p.r, 28), y: p.y, round: true })),
    ];
    this.blocks = shapes.map(({ base, y, round }, i) => {
      const outline = hull(base.flatMap(([bx, by]) => [0, BLOCK_HEIGHT].map((z) => {
        const p = this.camera.project(bx, by, z);
        return [p.x, p.y];
      })));
      const whole = new Path2D();
      outline.forEach((p) => whole.lineTo(...p));
      whole.closePath();
      return {
        y,
        outline,
        alpha: this.blocks?.[i]?.alpha ?? 1,
        // A round side in one piece, because many narrow ones would show seams.
        sides: round ? [{ path: whole, front: 1 }] : this.#sides(base, 0, BLOCK_HEIGHT),
        top: this.#onFloor(base, true, BLOCK_HEIGHT),
      };
    });
  }

  // Shows where the active unit can still walk.
  setReach(reach) {
    this.reach = reach;
    this.reachLayer = null;
    if (!reach?.cells.length) return;
    // Each square between four neighbouring cells gets the part that is inside the area.
    const depths = new Map();
    const depth = (i) => {
      if (!depths.has(i)) depths.set(i, reach.depth(i) || 1e-6);
      return depths.get(i);
    };
    const inside = new Set(reach.cells.map((c) => c.i));
    // Lone cells in a tight gap would only show as specks.
    for (const { i } of reach.cells) {
      if (![i - 1, i + 1, i - reach.cols, i + reach.cols].some((n) => inside.has(n))) inside.delete(i);
    }
    const { bounds } = this.battle.world;
    const area = new Path2D();
    const edge = new Path2D();
    const { cols } = reach;
    const spot = (col, row) => {
      const p = this.camera.project(bounds.x + (col + 0.5) * CELL, bounds.y + (row + 0.5) * CELL);
      return [p.x, p.y];
    };
    const seen = new Set();
    for (const { i } of reach.cells) {
      for (const n of [i, i - 1, i - cols, i - cols - 1]) {
        if (seen.has(n)) continue;
        seen.add(n);
        const col = ((n % cols) + cols) % cols;
        const row = Math.floor(n / cols);
        const square = [[0, 0, n], [1, 0, n + 1], [1, 1, n + cols + 1], [0, 1, n + cols]].map(([dc, dr, id]) => ({ at: spot(col + dc, row + dr), v: inside.has(id) ? Math.max(1e-6, depth(id)) : Math.min(-1e-6, depth(id)) }));
        const cuts = [];
        const shape = [];
        square.forEach((c, k) => {
          const d = square[(k + 1) % 4];
          if (c.v > 0) shape.push(c.at);
          if (c.v > 0 !== d.v > 0) {
            const t = c.v / (c.v - d.v);
            const cut = [c.at[0] + (d.at[0] - c.at[0]) * t, c.at[1] + (d.at[1] - c.at[1]) * t];
            shape.push(cut);
            cuts.push(cut);
          }
        });
        shape.forEach((p, k) => (k ? area.lineTo(...p) : area.moveTo(...p)));
        area.closePath();
        for (let k = 0; k + 1 < cuts.length; k += 2) {
          edge.moveTo(...cuts[k]);
          edge.lineTo(...cuts[k + 1]);
        }
      }
    }
    const [canvas, g] = this.#layer();
    g.fillStyle = 'rgba(53,220,203,.36)';
    g.fill(area);
    g.strokeStyle = '#078277';
    g.lineWidth = Math.max(1.5, 0.08 * this.scale);
    g.lineCap = 'round';
    g.stroke(edge);
    this.reachLayer = canvas;
  }

  // ---- Animation helpers ----

  tween(seconds, update, curve = ease) {
    return new Promise((resolve) => this.tweens.add({ t: 0, seconds, update, curve, resolve }));
  }

  wait(seconds) {
    return this.tween(seconds, () => {});
  }

  // Words that rise from above a unit's head.
  say(u, text, color, size = 0.62, up = 0.45) {
    this.texts.push({ x: u.x, y: u.y, up: figureHeight(u) + up, text, color, size, age: 0 });
  }

  step(dt) {
    this.clock += dt;
    for (const tw of [...this.tweens]) {
      tw.t = Math.min(1, tw.t + dt / tw.seconds);
      tw.update(tw.curve(tw.t));
      if (tw.t === 1) {
        this.tweens.delete(tw);
        tw.resolve();
      }
    }
    for (const u of this.units) {
      u.flash = Math.max(0, u.flash - dt * 5);
      u.shownHp += (u.hp - u.shownHp) * Math.min(1, dt * 7);
      if (u.hp <= 0) u.fade = Math.max(0, u.fade - dt * 2);
    }
    for (const t of this.texts) t.age += dt;
    this.texts = this.texts.filter((t) => t.age < 1.2);
    this.effects = this.effects.filter((e) => (e.age += dt) < e.life);
    this.shake = Math.max(0, this.shake - dt * 3);
    if (this.battle && this.ground) this.#fadeBlocks(dt);
    if (this.battle && this.ground) this.draw();
  }

  // Plays events in order. `onEvent` runs as each one lands, so the panels stay in step.
  async play(events, onEvent) {
    let hitDelay = 0;
    for (const e of events) {
      const u = this.units[e.id];
      if (e.type === 'turn') {
        this.activeId = e.id;
        for (const v of this.units) v.buff = this.battle.units[v.id].buff; // boosts run out between turns
        onEvent(e);
      } else if (e.type === 'move') await this.#playMove(u, e, onEvent);
      else if (e.type === 'cast') {
        await this.#playCast(u, e);
        onEvent(e);
        hitDelay = 0;
      } else if (e.type === 'hit') {
        if (hitDelay) await this.wait(hitDelay);
        hitDelay = 0.09;
        const by = this.units[e.by];
        u.hp = e.hp;
        u.flash = 1;
        this.say(u, String(e.damage), u.stats.side === 'hero' ? '#c22b14' : '#101418', 0.85);
        if (e.hp <= 0) this.say(u, 'KO', '#c22b14', 0.7, 1.25);
        if (e.hp > 0) u.facing = angleTo(u, by);
        if (!this.calm) this.shake = Math.min(1, 0.25 + e.damage / 500);
        onEvent(e);
      } else if (e.type === 'bubble') {
        const b = { ...e.bubble, grow: 0 };
        this.bubbles.push(b);
        this.tween(0.35, (t) => (b.grow = t));
      } else if (e.type === 'bubbleGone') this.bubbles = this.bubbles.filter((b) => b.id !== e.bubble);
      else {
        if (e.type === 'wait') this.say(u, 'Wait', '#3b474f', 0.5);
        onEvent(e);
      }
    }
    if (events.some((e) => e.type === 'hit' || e.type === 'wait')) await this.wait(0.45);
  }

  async #playMove(u, e, onEvent) {
    const pickups = [...e.pickups].sort((a, b) => a.at - b.at);
    const take = (p) => {
      this.bubbles = this.bubbles.filter((b) => b.id !== p.bubble);
      const [label, color] = BUBBLE_TEXT[p.kind];
      this.say(u, p.kind === 'buff' ? label : `+${p.amount} ${label}`, color, 0.6);
      u.hp = p.hp;
      u.buff = p.buff;
      onEvent({ type: 'pickup', id: u.id, ...p });
    };
    await this.tween(Math.max(0.18, e.length * 0.13), (t) => {
      let left = t * e.length;
      while (pickups.length && pickups[0].at <= left + 0.05) take(pickups.shift());
      for (let i = 1; i < e.points.length; i++) {
        const a = e.points[i - 1];
        const b = e.points[i];
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        if (left <= d || i === e.points.length - 1) {
          const k = d ? Math.min(1, left / d) : 1;
          u.x = a.x + (b.x - a.x) * k;
          u.y = a.y + (b.y - a.y) * k;
          if (d > 0.01) u.facing = angleTo(a, b);
          break;
        }
        left -= d;
      }
    });
    pickups.forEach(take);
    onEvent(e);
  }

  async #playCast(u, e) {
    const { ability, aim } = e;
    const target = this.units[e.targets[0]];
    const look = ability.shape === 'single' ? target : aim;
    if (Math.hypot(look.x - u.x, look.y - u.y) > 0.05) u.facing = angleTo(u, look);
    this.say(u, ability.name, '#101418', ability.kind === 'ult' ? 0.62 : 0.46, 0.8);
    const color = u.stats.side === 'hero' ? (ability.kind === 'ult' ? '#f2b632' : '#12b8aa') : ENEMY_AIM;
    if (ability.kind === 'ult') {
      this.effects.push({ kind: 'charge', x: u.x, y: u.y, r: u.r, color, age: 0, life: 0.55 });
      await this.wait(0.5);
    }
    const { x, y } = u;
    const lunge = ability.shape === 'single' && ability.range > 3 ? -0.18 : 0.4;
    this.tween(0.24, (t) => {
      const k = Math.sin(t * Math.PI) * lunge;
      u.x = x + Math.cos(u.facing) * k;
      u.y = y + Math.sin(u.facing) * k;
    });
    if (ability.shape === 'single') {
      if (ability.range > 3) {
        const shot = { kind: 'shot', from: { x, y }, to: { x: target.x, y: target.y }, color, age: 0, life: 0.17 };
        this.effects.push(shot);
        await this.wait(0.16);
      } else await this.wait(0.1);
      this.effects.push({ kind: 'slash', x: target.x, y: target.y, angle: u.facing, color, age: 0, life: 0.25 });
    } else {
      this.effects.push({ kind: 'area', ability, caster: { x, y }, aim, color, sight: sightOutline(this.battle.world, { x, y }), age: 0, life: 0.55 });
      await this.wait(0.14);
    }
  }

  // An obstacle turns see-through while it hides a unit, a bubble or the end of the planned path.
  #fadeBlocks(dt) {
    const hiding = [
      ...this.units.filter((u) => u.fade > 0).map((u) => ({ u, w: u.r * 0.8, h: figureHeight(u) })),
      ...this.bubbles.map((b) => ({ u: b, w: 0.3, h: 0.6 })),
      ...(this.path ? [{ u: this.path.points.at(-1), w: this.path.r, h: 0 }] : []),
    ];
    for (const block of this.blocks) {
      const hides = hiding.some(({ u, w, h }) => {
        if (u.y >= block.y) return false;
        const { x, y, s } = this.camera.project(u.x, u.y);
        return [0, 0.33, 0.66, 1].some((k) => [-1, 0, 1].some((side) => insidePolygon(block.outline, x + side * w * s, y - k * h * s)));
      });
      const goal = hides ? SEE_THROUGH : 1;
      block.alpha += (goal - block.alpha) * Math.min(1, dt * 10);
    }
  }

  // ---- Drawing ----

  #areaPath(ability, caster, aim) {
    if (ability.shape === 'circle') return this.#onFloor(circle(aim, ability.radius));
    const at = (angle, forward, sideways = 0) => [
      caster.x + Math.cos(angle) * forward - Math.sin(angle) * sideways,
      caster.y + Math.sin(angle) * forward + Math.cos(angle) * sideways,
    ];
    if (ability.shape === 'fan') {
      const half = (ability.angle * Math.PI) / 360;
      return this.#onFloor([[caster.x, caster.y], ...Array.from({ length: 33 }, (_, i) => at(aim.angle + half * (i / 16 - 1), ability.radius))]);
    }
    const w = ability.width / 2;
    return this.#onFloor([at(aim.angle, 0, -w), at(aim.angle, ability.length, -w), at(aim.angle, ability.length, w), at(aim.angle, 0, w)]);
  }

  // The part of the aim that lies on the floor, under the figures.
  #drawAimFloor(g) {
    const { ability, caster, aim, sight } = this.aim;
    const px = this.scale;
    g.save();
    if (ability.range !== undefined) {
      g.strokeStyle = 'rgba(16,20,24,.55)';
      g.lineWidth = Math.max(1, 0.05 * px);
      g.setLineDash([0.22 * px, 0.16 * px]);
      g.save();
      g.clip(this.#onFloor(this.battle.world.polygon));
      g.stroke(this.#onFloor(circle(caster, ability.range + (ability.shape === 'single' ? caster.r : 0), 96)));
      g.restore();
      g.setLineDash([]);
    }
    if (ability.shape !== 'single') {
      const area = this.#areaPath(ability, caster, aim);
      // The whole shape in grey, then the part that is not behind cover in colour.
      g.fillStyle = 'rgba(16,20,24,.2)';
      g.fill(area);
      g.save();
      g.clip(this.#outlinePath(sight));
      g.globalAlpha = 0.55;
      g.fillStyle = caster.side === 'hero' ? HERO_AIM : ENEMY_AIM;
      g.fill(area);
      g.restore();
      g.strokeStyle = '#101418';
      g.lineWidth = Math.max(1.2, 0.06 * px);
      g.stroke(area);
    }
    g.restore();
  }

  // The marks around figures, on top of everything.
  #drawAimMarks(g) {
    const { caster, targets, shielded, blocked } = this.aim;
    for (const t of targets) this.#bracket(g, t, caster.side === 'hero' ? HERO_AIM : ENEMY_AIM);
    for (const t of shielded) this.#blockedMark(g, caster, t);
    for (const t of blocked) {
      this.#bracket(g, t, BLOCKED, true);
      this.#text(g, 'Blocked', t.x, t.y, figureHeight(t) + 0.85, 0.36, '#3b474f', TEXT);
    }
  }

  #outlinePath(points) {
    return this.#onFloor(points.map((p) => [p.x, p.y]));
  }

  // A dashed line to a unit behind cover, with a cross where the obstacle stops it.
  #blockedMark(g, caster, u) {
    const { posts, boxes } = this.battle.world;
    let stop = 1;
    const inside = (x, y) => posts.some((p) => Math.hypot(p.x - x, p.y - y) < p.r) || boxes.some((b) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h);
    for (let t = 0; t < 1; t += 0.01) {
      if (inside(caster.x + (u.x - caster.x) * t, caster.y + (u.y - caster.y) * t)) {
        stop = t;
        break;
      }
    }
    const end = [caster.x + (u.x - caster.x) * stop, caster.y + (u.y - caster.y) * stop];
    const path = this.#onFloor([[caster.x, caster.y], end], false);
    const { x, y, s } = this.camera.project(...end);
    const arm = 0.24 * s;
    g.save();
    g.lineCap = 'round';
    for (const [color, width] of [['#f4f7f5', 0.2], ['#101418', 0.09]]) {
      g.strokeStyle = color;
      g.lineWidth = width * s;
      g.setLineDash([0.18 * s, 0.2 * s]);
      g.stroke(path);
      g.setLineDash([]);
      if (stop === 1) continue;
      g.beginPath();
      for (const k of [-1, 1]) {
        g.moveTo(x - arm, y - arm * k);
        g.lineTo(x + arm, y + arm * k);
      }
      g.stroke();
    }
    g.restore();
  }

  // Corner brackets around a targeted figure.
  #bracket(g, u, color, still = this.calm) {
    const { x, y, s } = this.camera.project(u.x, u.y);
    const room = 0.14 + (still ? 0 : Math.sin(this.clock * 6) * 0.04);
    const w = (u.r + 0.1 + room) * s;
    const top = y - (figureHeight(u) + room) * s;
    const bottom = y + (u.r * 0.65 + room) * s;
    const arm = 0.3 * s;
    g.save();
    for (const [stroke, width] of [['#101418', 0.17], [color, 0.09]]) {
      g.strokeStyle = stroke;
      g.lineWidth = Math.max(width > 0.1 ? 3.5 : 1.8, width * s);
      g.beginPath();
      for (const side of [-1, 1]) {
        for (const [edge, down] of [[top, 1], [bottom, -1]]) {
          g.moveTo(x + side * w, edge + down * arm);
          g.lineTo(x + side * w, edge);
          g.lineTo(x + side * (w - arm), edge);
        }
      }
      g.stroke();
    }
    g.restore();
  }

  #drawEffect(g, e) {
    const t = e.age / e.life;
    const px = this.scale;
    g.save();
    if (e.kind === 'area') {
      const area = this.#areaPath(e.ability, e.caster, e.aim);
      g.clip(this.#outlinePath(e.sight));
      g.globalAlpha = (1 - t) * 0.85;
      g.fillStyle = e.color;
      g.fill(area);
      g.strokeStyle = '#fff';
      g.lineWidth = (0.16 * (1 - t) + 0.02) * px;
      g.stroke(area);
      g.clip(area);
      g.lineWidth = 0.3 * (1 - t) * px;
      const c = e.ability.shape === 'circle' ? e.aim : e.caster;
      const reach = e.ability.radius || e.ability.length;
      for (const k of [0, 0.25]) g.stroke(this.#onFloor(circle(c, reach * Math.min(1.1, Math.max(0, t * 1.6 - k)))));
    } else if (e.kind === 'shot') {
      const spot = (k) => {
        const p = this.camera.project(e.from.x + (e.to.x - e.from.x) * k, e.from.y + (e.to.y - e.from.y) * k);
        return [p.x, p.y - 0.8 * p.s];
      };
      g.lineCap = 'round';
      for (const [color, width] of [['#101418', 0.2], [e.color, 0.12]]) {
        g.strokeStyle = color;
        g.lineWidth = width * px;
        g.beginPath();
        g.moveTo(...spot(Math.max(0, t - 0.3)));
        g.lineTo(...spot(t));
        g.stroke();
      }
    } else if (e.kind === 'slash') {
      const { x, y, s } = this.camera.project(e.x, e.y);
      g.translate(x, y - 0.8 * s);
      g.scale(s, s);
      g.rotate(e.angle);
      g.globalAlpha = 1 - t;
      g.strokeStyle = '#fff';
      g.lineCap = 'round';
      g.lineWidth = 0.2 * (1 - t) + 0.03;
      g.beginPath();
      g.arc(-0.5, 0, 0.85, -1 + t * 0.4, -1 + t * 0.4 + 1.8 * Math.min(1, t * 2.5));
      g.stroke();
    } else {
      g.globalAlpha = t;
      g.strokeStyle = e.color;
      g.lineWidth = 0.12 * px;
      for (const k of [0, 0.5]) g.stroke(this.#onFloor(circle(e, e.r + (1 - ((t + k) % 1)) * 1.6)));
    }
    g.restore();
  }

  // The round space a unit takes on the floor. This circle, not the figure, is what the rules use.
  #drawFeet(g, u) {
    const active = u.id === this.activeId && u.hp > 0;
    const hero = u.stats.side === 'hero';
    const { s } = this.camera.project(u.x, u.y);
    g.save();
    g.globalAlpha = u.fade;
    if (u.buff > 0) {
      g.fillStyle = 'rgba(242,182,50,.55)';
      g.fill(this.#onFloor(circle(u, u.r + 0.25)));
    }
    g.fillStyle = 'rgba(12,15,18,.3)';
    g.fill(this.#onFloor(circle({ x: u.x + 0.12, y: u.y + 0.06 }, u.r)));
    g.fillStyle = hero ? 'rgba(53,220,203,.35)' : 'rgba(255,106,77,.35)';
    g.strokeStyle = hero ? '#0d8d81' : '#d23f20';
    g.lineWidth = Math.max(1.5, 0.08 * s);
    const space = this.#onFloor(circle(u, u.r - 0.04));
    g.fill(space);
    g.stroke(space);
    if (active) {
      const pulse = this.calm ? 0.5 : 0.5 + Math.sin(this.clock * 4) * 0.5;
      g.lineWidth = Math.max(2, 0.1 * s);
      g.stroke(this.#onFloor(circle(u, u.r + 0.16 + pulse * 0.1)));
    }
    g.restore();
  }

  #drawFigure(g, u) {
    const { x, y, s } = this.camera.project(u.x, u.y);
    // Facing straight up or down the screen keeps the side it had.
    const across = Math.cos(u.facing);
    if (Math.abs(across) > 0.1) u.left = across < 0;
    g.save();
    g.globalAlpha = u.fade;
    drawFigure(g, u.stats.icon, x, y, figureSize(u) * s, { left: u.left, flash: u.flash });
    g.restore();
  }

  #drawHp(g, u) {
    if (u.hp <= 0) return;
    const { x, y, s } = this.camera.project(u.x, u.y);
    const w = Math.max(22, Math.max(1.1, u.r * 2) * s);
    const h = Math.max(3, 0.12 * s);
    const top = Math.max(2, y - (figureHeight(u) + 0.38) * s);
    g.fillStyle = '#101418';
    g.fillRect(x - w / 2 - 1, top - 1, w + 2, h + 2);
    g.fillStyle = u.stats.side === 'hero' ? '#35dccb' : '#ff6a4d';
    g.fillRect(x - w / 2, top, (w * Math.max(0, u.shownHp)) / u.stats.HP, h);
  }

  // Text `up` metres above a floor point, centred, and always inside the canvas.
  #text(g, text, x, y, up, size, color, font, halo = '#f4f7f5') {
    const spot = this.camera.project(x, y);
    const px = Math.max(11, size * this.scale);
    g.save();
    g.font = `${font === NUM ? 400 : 800} ${px}px ${font}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = Math.max(3, px * 0.22);
    g.strokeStyle = halo;
    const sx = Math.max(30, Math.min(this.w - 30, spot.x));
    const sy = Math.max(12, Math.min(this.h - 12, spot.y - up * spot.s));
    g.strokeText(text, sx, sy);
    g.fillStyle = color;
    g.fillText(text, sx, sy);
    g.restore();
  }

  draw() {
    const { g } = this;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (this.shake > 0) g.translate(Math.sin(this.clock * 90) * this.shake * 5, Math.cos(this.clock * 70) * this.shake * 4);
    g.drawImage(this.ground, 0, 0);
    if (this.reachLayer && !this.aim) g.drawImage(this.reachLayer, 0, 0);
    g.scale(this.dpr, this.dpr);

    if (this.aim) this.#drawAimFloor(g);
    if (this.path) this.#drawPath(g);
    const units = this.units.filter((u) => u.fade > 0);
    for (const u of units) this.#drawFeet(g, u);
    for (const e of this.effects) if (e.kind === 'area' || e.kind === 'charge') this.#drawEffect(g, e);

    // Everything that stands up, far to near.
    const standing = [
      ...this.blocks.map((b) => ({ y: b.y, draw: () => this.#drawBlock(g, b) })),
      ...this.bubbles.map((b) => ({ y: b.y, draw: () => this.#drawBubble(g, b) })),
      ...units.map((u) => ({ y: u.y, draw: () => this.#drawFigure(g, u) })),
    ];
    for (const { draw } of standing.sort((a, b) => a.y - b.y)) draw();

    for (const e of this.effects) if (e.kind === 'shot' || e.kind === 'slash') this.#drawEffect(g, e);
    for (const u of units) this.#drawHp(g, u);
    if (this.aim) this.#drawAimMarks(g);
    if (this.path) {
      const end = this.path.points.at(-1);
      // Once more, faintly, in case a figure stands in front of it.
      g.save();
      g.globalAlpha = 0.5;
      g.strokeStyle = '#065e56';
      g.lineWidth = Math.max(1.5, 0.09 * this.scale);
      g.stroke(this.#onFloor(circle(end, this.path.r)));
      g.restore();
      this.#text(g, `${this.path.length.toFixed(1)} m`, end.x, end.y, 0.75, 0.44, '#065e56', NUM);
    }
    for (const t of this.texts) {
      g.globalAlpha = Math.min(1, (1.2 - t.age) * 3);
      this.#text(g, t.text, t.x, t.y, t.up + (this.calm ? 0.3 : Math.min(0.7, t.age * 2.4)), t.size, t.color, /^[+\d]/.test(t.text) ? NUM : TEXT);
      g.globalAlpha = 1;
    }
  }

  #drawBlock(g, block) {
    g.save();
    g.globalAlpha = block.alpha;
    g.lineJoin = 'round';
    for (const { path, front } of block.sides) {
      g.fillStyle = front > 0.5 ? '#2c383e' : '#222c31';
      g.fill(path);
    }
    g.fillStyle = '#5a6b73';
    g.fill(block.top);
    g.strokeStyle = '#75888f';
    g.lineWidth = 1.5;
    g.stroke(block.top);
    g.restore();
  }

  #drawBubble(g, b) {
    const { x, y, s } = this.camera.project(b.x, b.y);
    const bob = this.calm ? 0 : Math.sin(this.clock * 2.5 + b.id) * 0.05;
    const ending = b.until - this.battle.time < 100;
    g.save();
    g.globalAlpha = ending && !this.calm ? 0.55 + Math.sin(this.clock * 7) * 0.35 : 1;
    drawBubble(g, b.kind, x, y - (0.45 + bob) * s, (0.45 * b.grow + 0.001) * s);
    g.restore();
  }

  #drawPath(g) {
    const { points, r } = this.path;
    g.save();
    g.lineCap = g.lineJoin = 'round';
    const px = this.scale;
    const line = this.#onFloor(points.map((p) => [p.x, p.y]), false);
    for (const [color, width, dash] of [['#e9f7f4', 0.2, []], ['#065e56', 0.09, [0.2, 0.2]]]) {
      g.strokeStyle = color;
      g.lineWidth = Math.max(width * 10, width * px);
      g.setLineDash(dash.map((d) => d * px));
      g.stroke(line);
    }
    g.setLineDash([]);
    const end = this.#onFloor(circle(points.at(-1), r));
    g.fillStyle = 'rgba(53,220,203,.55)';
    g.fill(end);
    g.stroke(end);
    g.restore();
  }
}
