// Draws the battlefield in 2.5D and plays battle events as animations.
// Marks on the floor are arena points put through the camera. Figures stand upright and face the screen.
import { insidePolygon, sightOutline } from '../engine/geometry.js';
import { CELL } from '../engine/pathing.js';
import { Board, BLOCK_HEIGHT, INK, LAYERS } from './board.js';
import { Camera, between } from './camera.js';
import { drawFigure, figureCovers, figureHeight, figureSize } from './figures.js';
import { drawBubble } from './sprites.js';

const FONT = '"Lilita One", Nunito, system-ui, sans-serif';
const PAPER = '#fffdf6';
const HERO_AIM = '#f0a91b';
const ENEMY_AIM = '#e5482d';
const HEAL_AIM = '#2fb86a';
const BLOCKED = '#a9b4b7';
const HERO = { foot: '#1fb3a2', rim: '#0c6d62', glow: '#35dccb', hp: '#1fb3a2' };
const ENEMY = { foot: '#e0523a', rim: '#8f2614', glow: '#ff8a6d', hp: '#e0523a' };
const BUBBLE_TEXT = { heal: ['HP', '#1c8a4c'], mp: ['MP', '#1f66c4'], buff: ['ATK, MAG +20%', '#b87400'] };
const SEE_THROUGH = 0.3; // an obstacle that hides someone
const PEEK = 0.45; // a figure that hides another one
const GLIDE = 0.38; // seconds for a zoom
const FOOT = 0.12; // metres: the plastic foot under a figure
const aimColor = (caster, ability) => (ability.target === 'ally' ? HEAL_AIM : caster.side === 'hero' ? HERO_AIM : ENEMY_AIM);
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
const smooth = (t) => t * t * (3 - 2 * t);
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
  focus = null; // the unit in close-up, by id; null shows the whole arena
  gliding = false; // the camera is on its way
  dim = 0; // how dark the arena is around the acting character, and how dark it should be
  dimGoal = 0;
  covers = []; // places on the screen where buttons lie over the arena: left, right, top, bottom
  clock = 0;

  constructor(canvas) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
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
    this.board = new Board(battle.world, battle.index);
    this.focus = null;
    this.lookId = (this.lookId || 0) + 1;
    this.gliding = false;
    this.dim = this.dimGoal = 0;
    this.units = battle.units.map((u) => ({
      id: u.id, stats: u.stats, name: u.name, r: u.r, x: u.x, y: u.y, hp: u.hp, shownHp: u.hp, buff: 0, shield: u.shield, alpha: 1,
      facing: u.side === 'hero' ? 0 : Math.PI, flash: 0, fade: u.hp > 0 ? 1 : 0,
    }));
    this.guard = battle.guard;
    this.bombs = [];
    this.coming = null; // where obstacles will move
    this.bubbles = [];
    this.texts = [];
    this.effects = [];
    this.setReach(null);
    this.aim = this.path = this.activeId = null;
    if (this.place) this.layout(this.place);
  }

  // ---- Layout ----

  // `place`: the screen (w, h), the part left free for the whole arena (safe), where a character in close-up stands and
  // how many pixels a metre is there (near), and whether the field stands upright (turned).
  // `jump`: false leaves the camera where it is, for a glide to the new place.
  layout(place, jump = true) {
    this.place = place;
    const { w, h } = place;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    if (this.w !== w || this.h !== h || this.canvas.width !== Math.round(w * this.dpr)) {
      this.w = w;
      this.h = h;
      this.canvas.width = Math.round(w * this.dpr);
      this.canvas.height = Math.round(h * this.dpr);
    }
    if (!this.battle) return;
    this.camera.turned = place.turned;
    const tall = Math.min(2.4, Math.max(...this.units.map(figureHeight)));
    this.wide = this.camera.wide(this.battle.world, place.safe, tall);
    if (jump && !this.gliding) this.#point(this.#goal());
  }

  // The shot that belongs to the current focus.
  #goal() {
    if (this.focus === null) return this.wide;
    const { near } = this.place;
    const shot = this.camera.near(this.units[this.focus], near, near.scale);
    // The middle of the figure lands on the spot, not its feet.
    return { ...shot, atY: near.y + 0.8 * Math.sin(shot.tilt) * near.scale };
  }

  #point(shot) {
    this.camera.set(shot);
    this.moving = true; // for this frame: paint directly, keep no pictures
    this.ground = this.reachLayer = null;
    this.scale = this.camera.project(shot.x, shot.y).s;
    this.#buildBlocks();
  }

  // Zooms in on a unit, or out to the whole arena (null). Clicks count while it moves.
  look(focus, seconds = GLIDE) {
    const id = ++this.lookId;
    this.focus = focus;
    const from = this.camera.shot;
    const goal = this.#goal();
    const still = Object.keys(goal).every((key) => typeof goal[key] !== 'number' || Math.abs(goal[key] - from[key]) < 1e-3);
    if (still || this.calm || !seconds) {
      this.gliding = false;
      if (!still) this.#point(goal);
      this.onSettled?.();
      return Promise.resolve();
    }
    this.gliding = true;
    return this.tween(seconds, (t) => {
      if (id !== this.lookId) return; // another look has taken over
      this.#point(between(from, this.#goal(), t));
      if (t < 1) return;
      this.gliding = false;
      this.onSettled?.();
    }, smooth);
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

  // Where a figure's head is on the screen, and how close a press has to be to mean it.
  #headOf(u) {
    const feet = this.toClient(u);
    const { s } = this.camera.project(u.x, u.y);
    return { x: feet.x, y: feet.y - 0.68 * figureHeight(u) * s, r: Math.max(14, 0.45 * s) };
  }

  // The unit of this side behind a larger one that a press on this spot means. Someone hidden can be picked by the head, which shows
  // through the figure in front.
  peekAt(clientX, clientY, side = 'enemy') {
    return this.units.find((u) => {
      if (!u.hidden || u.hp <= 0 || u.stats.side !== side) return false;
      const head = this.#headOf(u);
      return Math.hypot(clientX - head.x, clientY - head.y) <= head.r;
    })?.id;
  }

  // Finds figures that others hide almost completely. The ones in front turn see-through.
  #findHidden(dt) {
    const living = this.units.filter((u) => u.hp > 0).map((u) => {
      const { x, y, s } = this.camera.project(u.x, u.y);
      return { u, x, y, size: figureSize(u) * s, h: figureHeight(u) * s, w: u.r * 1.3 * s, depth: this.camera.depth(u.x, u.y) };
    });
    const infront = new Set();
    for (const a of living) {
      const over = living.filter((b) => b.depth > a.depth && Math.abs(a.x - b.x) < a.w + b.w && a.y > b.y - b.h && a.y - a.h < b.y);
      a.u.hidden = false;
      if (!over.length) continue;
      let seen = 0;
      let all = 0;
      const by = new Set();
      for (let i = -2; i <= 2; i++) {
        for (let k = 0.08; k < 1; k += 0.12) {
          const [px, py] = [a.x + i * 0.4 * a.w, a.y - k * a.h];
          if (!figureCovers(a.u.stats.icon, (px - a.x) / a.size, (py - a.y) / a.size, a.u.left)) continue;
          all++;
          const b = over.find((c) => figureCovers(c.u.stats.icon, (px - c.x) / c.size, (py - c.y) / c.size, c.u.left));
          if (b) by.add(b.u);
          else seen++;
        }
      }
      a.u.hidden = seen < all * 0.4;
      if (a.u.hidden) by.forEach((u) => infront.add(u));
    }
    for (const u of this.units) u.alpha += ((infront.has(u) ? PEEK : 1) - u.alpha) * Math.min(1, dt * 10);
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
      sides.push({ path, depth: camera.depth(ax, ay) + camera.depth(bx, by), front: Math.abs(b.x - a.x) / (Math.hypot(b.x - a.x, b.y - a.y) || 1) });
    });
    return sides.sort((a, b) => a.depth - b.depth);
  }

  #paintGround(g) {
    const corner = [[0, 0], [this.w, 0], [this.w, this.h], [0, this.h]].map(([x, y]) => this.camera.unproject(x, y));
    const range = (key) => [Math.min(...corner.map((p) => p[key])) - 3, Math.max(...corner.map((p) => p[key])) + 3];
    const [left, right] = range('x');
    const [top, bottom] = range('y');
    this.board.paint(g, {
      onFloor: (...args) => this.#onFloor(...args),
      sides: (...args) => this.#sides(...args),
      seen: { left, right, top, bottom },
      w: this.w, h: this.h,
    });
    // Shadows of the obstacles.
    const { world } = this.battle;
    g.fillStyle = 'rgba(30,14,4,.25)';
    for (const base of [...world.boxes.map(corners), ...world.posts.map((p) => circle(p, p.r))]) {
      g.fill(this.#onFloor(hull([...base, ...base.map(([x, y]) => [x + 0.3, y + 0.2])])));
    }
  }

  // The obstacles, drawn between the figures so that each can stand in front or behind.
  #buildBlocks() {
    const { world } = this.battle;
    const { camera } = this;
    const front = (points) => Math.max(...points.map((p) => camera.depth(...p)));
    const shapes = [
      // A unit beside a box is drawn first: only the side of the box that leans over it can cover it.
      ...world.boxes.map((b) => ({ base: corners(b), middle: [b.x + b.w / 2, b.y + b.h / 2], kind: 'box' })),
      ...world.posts.map((p) => ({ base: circle(p, p.r, 28), middle: [p.x, p.y], kind: 'post' })),
    ];
    this.blocks = shapes.map(({ base, middle: [cx, cy], kind }, i) => {
      const outlineOf = (points, low, high) => hull(points.flatMap(([bx, by]) => [low, high].map((z) => {
        const p = camera.project(bx, by, z);
        return [p.x, p.y];
      })));
      const outline = outlineOf(base, 0, BLOCK_HEIGHT);
      const step = BLOCK_HEIGHT / LAYERS[kind].length;
      const layers = LAYERS[kind].map(({ colors, inset }, n) => {
        const points = base.map(([x, y]) => {
          const k = 1 + inset / Math.hypot(x - cx, y - cy);
          return [cx + (x - cx) * k, cy + (y - cy) * k];
        });
        const whole = new Path2D();
        // A round side in one piece, because many narrow ones would show seams.
        if (kind === 'post') {
          for (const p of outlineOf(points, n * step, (n + 1) * step)) whole.lineTo(...p);
          whole.closePath();
        }
        return { colors, sides: kind === 'post' ? [{ path: whole, front: 1 }] : this.#sides(points, n * step, (n + 1) * step), top: this.#onFloor(points, true, (n + 1) * step) };
      });
      return { depth: kind === 'box' ? front(base) : camera.depth(cx, cy), outline, layers, alpha: this.blocks?.[i]?.alpha ?? 1 };
    });
  }

  // Shows where the active unit can still walk.
  setReach(reach) {
    this.reach = null;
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
    const areas = [];
    const edges = [];
    const { cols } = reach;
    const spot = (col, row) => [bounds.x + (col + 0.5) * CELL, bounds.y + (row + 0.5) * CELL];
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
        if (shape.length > 2) areas.push(shape);
        for (let k = 0; k + 1 < cuts.length; k += 2) edges.push([cuts[k], cuts[k + 1]]);
      }
    }
    this.reach = { areas, edges };
  }

  #paintReach(g) {
    const area = new Path2D();
    const edge = new Path2D();
    const place = (path, points, closed) => {
      points.forEach(([x, y], k) => {
        const p = this.camera.project(x, y);
        if (k) path.lineTo(p.x, p.y);
        else path.moveTo(p.x, p.y);
      });
      if (closed) path.closePath();
    };
    for (const shape of this.reach.areas) place(area, shape, true);
    for (const line of this.reach.edges) place(edge, line);
    g.save();
    g.fillStyle = 'rgba(38,178,160,.34)';
    g.fill(area);
    g.strokeStyle = '#0e7f72';
    g.lineWidth = 3;
    g.lineCap = 'round';
    g.stroke(edge);
    g.restore();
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
    this.moving = false;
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
      // The fallen show faintly while someone can be brought back.
      const least = this.aim?.ability.revive && u.stats.side === this.aim.caster.side ? 0.45 : 0;
      if (u.hp <= 0) u.fade = u.fade < least ? least : Math.max(least, u.fade - dt * 2);
    }
    for (const t of this.texts) t.age += dt;
    this.texts = this.texts.filter((t) => t.age < 1.2);
    this.effects = this.effects.filter((e) => (e.age += dt) < e.life);
    this.shake = Math.max(0, this.shake - dt * 3);
    this.dim += (this.dimGoal - this.dim) * (this.calm ? 1 : Math.min(1, dt * 12));
    if (!this.battle || !this.camera.shot) return;
    // A close-up follows its character.
    if (this.focus !== null && !this.gliding) {
      const { x, y } = this.units[this.focus];
      const { shot } = this.camera;
      if (Math.abs(x - shot.x) + Math.abs(y - shot.y) > 1e-4) this.#point(this.#goal());
    }
    this.#findHidden(dt);
    this.#fadeBlocks(dt);
    this.draw();
  }

  // Plays events in order. `onEvent` runs as each one lands, so the panels stay in step.
  async play(events, onEvent) {
    let hitDelay = 0;
    for (const e of events) {
      const u = this.units[e.id];
      if (e.type === 'turn') {
        this.activeId = e.id;
        for (const v of this.units) {
          const { buff, riposte, overload, taunt } = this.battle.units[v.id]; // these can end between turns
          Object.assign(v, { buff, riposte, overload, taunt });
        }
        this.guard = this.battle.guard;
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
        u.shield = e.shield;
        u.flash = 1;
        this.say(u, e.absorbed && !e.damage ? 'Shield' : String(e.damage), u.stats.side === 'hero' ? '#c22b14' : INK, 0.85);
        if (e.hp <= 0) this.say(u, u.stats.falls ?? 'KO', '#c22b14', 0.7, 1.25);
        if (e.hp > 0) u.facing = angleTo(u, by);
        if (!this.calm) this.shake = Math.min(1, 0.25 + e.damage / 500);
        onEvent(e);
      } else if (e.type === 'heal') {
        u.hp = e.hp;
        this.say(u, `+${e.amount} HP`, BUBBLE_TEXT.heal[1], 0.75);
        onEvent(e);
      } else if (e.type === 'shield') {
        u.shield = e.shield;
        this.say(u, `Shield ${e.shield}`, '#1f66c4', 0.7);
        onEvent(e);
      } else if (e.type === 'guard') {
        this.guard = e.id;
        for (const v of this.units) if (v.hp > 0 && v.stats.side === u.stats.side) this.say(v, 'Cannot fall', '#4d7a12', 0.6);
        onEvent(e);
      } else if (e.type === 'stance') {
        u[e.stance] = true;
        this.effects.push({ kind: 'charge', x: u.x, y: u.y, r: u.r, color: '#f2b632', age: 0, life: 0.5 });
        onEvent(e);
      } else if (e.type === 'taunt') {
        u.taunt = e.by;
        this.say(u, 'Taunted', '#b84a12', 0.6, 0.8);
        onEvent(e);
      } else if (e.type === 'riposte') {
        await this.wait(0.3);
        u.riposte = false;
        const foe = this.units[e.by];
        u.facing = angleTo(u, foe);
        this.say(u, 'Riposte', INK, 0.6, 0.8);
        this.effects.push({ kind: 'slash', x: foe.x, y: foe.y, angle: u.facing, color: '#fff', age: 0, life: 0.25 });
        hitDelay = 0.1;
        onEvent(e);
      } else if (e.type === 'blink') await this.#playBlink(u, e, onEvent);
      else if (e.type === 'swap') {
        const v = this.units[e.with];
        await this.tween(0.4, (t) => {
          for (const [w, a, b] of [[u, e.from, e.to], [v, e.to, e.from]]) Object.assign(w, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
        });
        onEvent(e);
      } else if (e.type === 'revive') {
        Object.assign(u, { x: e.x, y: e.y, hp: e.hp, shownHp: 0, shield: 0 });
        this.effects.push({ kind: 'charge', x: e.x, y: e.y, r: u.r, color: HEAL_AIM, age: 0, life: 0.6 });
        this.say(u, `Back with ${e.hp} HP`, BUBBLE_TEXT.heal[1], 0.65);
        const from = u.fade;
        await this.tween(0.5, (t) => (u.fade = from + (1 - from) * t));
        onEvent(e);
      } else if (e.type === 'wall') {
        this.#newBoard();
        this.effects.push({ kind: 'charge', x: e.wall.x, y: e.wall.y, r: e.wall.r, color: '#e9c998', age: 0, life: 0.5 });
        onEvent(e);
      } else if (e.type === 'bomb') {
        this.bombs.push(e.bomb);
        onEvent(e);
      } else if (e.type === 'explode' || e.type === 'burst') {
        if (e.type === 'explode') this.bombs = this.bombs.filter((b) => b.id !== e.bomb);
        else await this.wait(0.3);
        // A bomb ignores obstacles, a falling unit does not.
        const around = circle(e.aim, 99, 24).map(([x, y]) => ({ x, y }));
        this.effects.push({ kind: 'area', ability: e.ability, caster: e.aim, aim: e.aim, color: e.type === 'burst' ? ENEMY_AIM : '#9a78e8', sight: e.type === 'burst' ? sightOutline(this.battle.world, e.aim) : around, age: 0, life: 0.6 });
        if (!this.calm) this.shake = 0.8;
        await this.wait(0.16);
        hitDelay = 0;
        onEvent(e);
      } else if (e.type === 'shuffleSoon') {
        this.coming = e.moves;
        const by = this.units.find((v) => v.stats.shuffles);
        this.say(by, 'The board will change', '#c22b14', 0.6, 0.9);
        onEvent(e);
        await this.wait(0.9);
      } else if (e.type === 'shuffle') {
        this.coming = null;
        this.#newBoard();
        for (const { to } of e.moves) this.effects.push({ kind: 'charge', x: to.x + (to.w ?? 0) / 2, y: to.y + (to.h ?? 0) / 2, r: to.r ?? to.w / 2, color: '#e9c998', age: 0, life: 0.6 });
        if (!this.calm) this.shake = 0.7;
        onEvent(e);
        await this.wait(0.7);
      } else if (e.type === 'rule') {
        const by = this.units.find((v) => v.stats.writesRules && v.hp > 0);
        if (by && e.key) this.say(by, e.active ? 'The rule counts now' : 'New rule', '#c22b14', 0.55, 0.9);
        onEvent(e);
        if (by) await this.wait(0.6);
      } else if (e.type === 'push') {
        // All pushes of one action happen together.
        const by = this.tween(0.22, (t) => {
          u.x = e.from.x + (e.to.x - e.from.x) * t;
          u.y = e.from.y + (e.to.y - e.from.y) * t;
        });
        if (events[events.indexOf(e) + 1]?.type !== 'push') await by;
        onEvent(e);
      } else if (e.type === 'shift') {
        this.say(u, `Turn ${e.by < 0 ? 'sooner' : 'later'}`, e.by < 0 ? '#0e7f72' : '#7a4fc0', 0.62, 1.05);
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
    if (events.some((e) => ['hit', 'heal', 'wait', 'shield', 'shift', 'guard', 'stance', 'taunt', 'swap', 'blink', 'wall', 'bomb', 'revive'].includes(e.type))) await this.wait(0.45);
  }

  // Obstacles have changed: the floor with their shadows and the blocks are built again.
  #newBoard() {
    this.blocks = null;
    this.ground = this.reachLayer = null;
    this.#buildBlocks();
  }

  async #playBlink(u, e, onEvent) {
    const [from, to] = e.points;
    this.effects.push({ kind: 'charge', x: from.x, y: from.y, r: u.r, color: '#c39bff', age: 0, life: 0.3 });
    await this.tween(0.18, (t) => (u.fade = 1 - t));
    Object.assign(u, to);
    this.effects.push({ kind: 'charge', x: to.x, y: to.y, r: u.r, color: '#c39bff', age: 0, life: 0.4 });
    await this.tween(0.18, (t) => (u.fade = t));
    await this.#playMove(u, { ...e, points: [to, to], length: 0.05 }, onEvent);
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
    this.say(u, ability.name, INK, ability.kind === 'ult' ? 0.62 : 0.46, 0.8);
    const color = u.stats.side === 'hero' ? (ability.kind === 'ult' ? '#f2b632' : '#12b8aa') : ENEMY_AIM;
    // The next event shows what happens.
    if (['self', 'spot'].includes(ability.shape) || ability.fuse || ability.swap || ability.revive) return void (await this.wait(0.25));
    if (ability.kind === 'ult') {
      this.effects.push({ kind: 'charge', x: u.x, y: u.y, r: u.r, color, age: 0, life: 0.55 });
      await this.wait(0.5);
    }
    const { x, y } = u;
    if (ability.target === 'ally') {
      const all = e.targets.map((id) => this.units[id]);
      for (const t of all) if (t !== u) this.effects.push({ kind: 'shot', from: { x, y }, to: { x: t.x, y: t.y }, color: HEAL_AIM, age: 0, life: 0.17 });
      if (all.some((t) => t !== u)) await this.wait(0.16);
      for (const t of all) this.effects.push({ kind: 'charge', x: t.x, y: t.y, r: t.r, color: HEAL_AIM, age: 0, life: 0.5 });
      return;
    }
    const lunge = ability.shape === 'single' && ability.range > 3 ? -0.18 : 0.4;
    this.tween(0.24, (t) => {
      const k = Math.sin(t * Math.PI) * lunge;
      u.x = x + Math.cos(u.facing) * k;
      u.y = y + Math.sin(u.facing) * k;
    });
    if (ability.shape === 'single') {
      if (ability.range > 3) {
        const shot = { kind: 'shot', from: { x, y }, to: { x: target.x, y: target.y }, color, age: 0, life: ability.ignoresCover ? 0.34 : 0.17, high: ability.ignoresCover ? 3 : 0 };
        this.effects.push(shot);
        await this.wait(shot.life - 0.01);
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
        if (this.camera.depth(u.x, u.y) >= block.depth) return false;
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
    const { ability, caster, aim, sight, landing, allowed } = this.aim;
    g.save();
    if (ability.shape === 'party' || ability.shape === 'self') return g.restore();
    if (ability.range) {
      g.strokeStyle = '#5a4a35';
      g.lineWidth = 2;
      g.setLineDash([9, 7]);
      g.save();
      g.clip(this.#onFloor(this.battle.world.polygon));
      g.stroke(this.#onFloor(circle(caster, ability.range + (ability.shape === 'single' ? caster.r : 0), 96)));
      g.restore();
      g.setLineDash([]);
    }
    // Where someone will stand, or a wall: red if it cannot be there.
    const place = ability.shape === 'spot' ? { ...aim, r: ability.r ?? caster.r } : landing && { ...landing, r: caster.r };
    const mark = () => {
      const spot = this.#onFloor(circle(place, place.r));
      g.fillStyle = allowed === false ? 'rgba(229,72,45,.55)' : 'rgba(53,220,203,.65)';
      g.fill(spot);
      g.strokeStyle = INK;
      g.lineWidth = 2.5;
      g.stroke(spot);
    };
    if (ability.shape === 'spot') mark();
    else if (ability.shape !== 'single') {
      const area = this.#areaPath(ability, caster, aim);
      // The whole shape in grey, then the part that is not behind cover in colour.
      g.fillStyle = 'rgba(51,33,15,.2)';
      g.fill(area);
      g.save();
      g.clip(this.#outlinePath(sight));
      g.globalAlpha = 0.6;
      g.fillStyle = aimColor(caster, ability);
      g.fill(area);
      g.restore();
      g.strokeStyle = INK;
      g.lineWidth = 2.5;
      g.stroke(area);
      if (place) mark();
    }
    g.restore();
  }

  // Things on the floor that will happen: an explosion around whoever is marked for it, time bombs, and new places of obstacles.
  #drawWarnings(g) {
    g.save();
    g.lineWidth = 2.5;
    for (const u of this.units) {
      if (!u.stats.burst || u.hp <= 0) continue;
      const area = this.#onFloor(circle(u, this.battle.data.abilities[u.stats.burst].radius));
      g.fillStyle = 'rgba(229,72,45,.13)';
      g.fill(area);
      g.setLineDash([7, 7]);
      g.strokeStyle = '#c22b14';
      g.stroke(area);
    }
    for (const b of this.bombs) {
      const area = this.#onFloor(circle(b, b.radius));
      g.fillStyle = 'rgba(154,120,232,.28)';
      g.fill(area);
      g.setLineDash([10, 5]);
      g.strokeStyle = '#6b46c4';
      g.stroke(area);
    }
    g.setLineDash([10, 6]);
    for (const { from, to } of this.coming ?? []) {
      const area = this.#onFloor(to.type === 'box' ? corners(to) : circle(to, to.r));
      g.fillStyle = 'rgba(194,43,20,.25)';
      g.fill(area);
      g.strokeStyle = '#c22b14';
      g.stroke(area);
      const middle = (o) => [o.x + (o.w ?? 0) / 2, o.y + (o.h ?? 0) / 2];
      g.globalAlpha = 0.5;
      g.stroke(this.#onFloor([middle(from), middle(to)], false));
      g.globalAlpha = 1;
    }
    g.restore();
  }

  #drawBomb(g, b) {
    const { x, y, s } = this.camera.project(b.x, b.y);
    const beat = this.calm ? 0 : Math.sin(this.clock * 9) * 0.03;
    g.save();
    g.translate(x, y);
    g.scale(s, s);
    g.fillStyle = INK;
    g.beginPath();
    g.arc(0, -0.36, 0.36 + beat, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#9a78e8';
    g.beginPath();
    g.arc(0, -0.36, 0.28 + beat, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = INK;
    g.lineWidth = 0.07;
    g.beginPath();
    g.moveTo(0.1, -0.7);
    g.quadraticCurveTo(0.16, -0.95, 0.36, -0.92);
    g.stroke();
    g.fillStyle = '#ffd84a';
    g.beginPath();
    g.arc(0.38, -0.92, 0.09 + beat, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  // The marks around figures, on top of everything.
  #drawAimMarks(g) {
    const { ability, caster, targets, shielded, blocked } = this.aim;
    for (const t of targets) this.#bracket(g, t, aimColor(caster, ability));
    for (const t of shielded) this.#blockedMark(g, caster, t);
    for (const t of blocked) {
      this.#bracket(g, t, BLOCKED, true);
      this.#text(g, 'Blocked', t.x, t.y, figureHeight(t) + 0.55, 0.36, '#3b474f');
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
    for (const [color, width] of [[PAPER, 0.2], [INK, 0.09]]) {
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
    const bottom = y + (u.r * this.camera.cos + room) * s + 14; // below the HP bar
    const arm = 0.3 * s;
    g.save();
    for (const [stroke, width] of [[INK, 0.17], [color, 0.09]]) {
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
        return [p.x, p.y - (0.8 + (e.high ?? 0) * 4 * k * (1 - k)) * p.s];
      };
      g.lineCap = 'round';
      for (const [color, width] of [[INK, 0.2], [e.color, 0.12]]) {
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
      g.rotate(this.camera.turned ? e.angle - Math.PI / 2 : e.angle);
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

  // The plastic foot of a figure. It is exactly the round space a unit takes, and what the rules use.
  #drawFeet(g, u) {
    const active = u.id === this.activeId && u.hp > 0;
    const color = u.stats.side === 'hero' ? HERO : ENEMY;
    g.save();
    g.globalAlpha = u.fade * this.#veil(u);
    if (u.shield > 0 || (this.guard !== null && u.stats.side === 'hero')) {
      const ring = this.#onFloor(circle(u, u.r + (u.buff > 0 ? 0.36 : 0.25)));
      g.fillStyle = this.guard !== null ? 'rgba(170,220,90,.75)' : 'rgba(110,175,255,.8)';
      g.fill(ring);
    }
    if (u.buff > 0) {
      g.fillStyle = 'rgba(242,182,50,.7)';
      g.fill(this.#onFloor(circle(u, u.r + 0.25)));
    }
    if (active) {
      const pulse = this.calm ? 0.05 : 0.06 * Math.sin(this.clock * 4);
      const glow = this.#onFloor(circle(u, u.r + 0.19 + pulse));
      g.fillStyle = 'rgba(255,253,246,.55)';
      g.strokeStyle = color.glow;
      g.lineWidth = 3;
      g.fill(glow);
      g.stroke(glow);
    }
    const base = circle(u, u.r, 28);
    const foot = new Path2D();
    for (const p of hull(base.flatMap(([x, y]) => [0, FOOT].map((z) => {
      const q = this.camera.project(x, y, z);
      return [q.x, q.y];
    })))) foot.lineTo(...p);
    foot.closePath();
    g.fillStyle = g.strokeStyle = color.rim;
    g.lineWidth = 1.5;
    g.fill(foot);
    g.stroke(foot);
    const top = this.#onFloor(base, true, FOOT);
    g.fillStyle = color.foot;
    g.fill(top);
    g.stroke(top);
    g.restore();
  }

  // Anyone behind a button of the menu turns see-through, so the buttons stay easy to read.
  #veil(u) {
    if (!this.covers.length || u.id === this.activeId) return 1;
    const { x, y, s } = this.camera.project(u.x, u.y);
    const [w, h] = [u.r * 1.3 * s, figureHeight(u) * s];
    return this.covers.some((c) => x - w < c.right && x + w > c.left && y - h < c.bottom && y + 0.4 * s > c.top) ? SEE_THROUGH : 1;
  }

  #drawFigure(g, u) {
    const { x, y, s } = this.camera.project(u.x, u.y);
    // Facing straight up or down the screen keeps the side it had.
    const across = this.camera.turned ? Math.sin(u.facing) : Math.cos(u.facing);
    if (Math.abs(across) > 0.1) u.left = across < 0;
    g.save();
    g.globalAlpha = u.fade * u.alpha * this.#veil(u);
    drawFigure(g, u.stats.icon, x, y, figureSize(u) * s, { left: u.left, flash: u.flash, density: this.dpr });
    g.restore();
    this.#drawHp(g, u);
  }

  // Under the feet, so it never hides a face.
  #drawHp(g, u) {
    if (u.hp <= 0) return;
    const { x, y, s } = this.camera.project(u.x, u.y);
    const wide = u.r / 0.45;
    const w = Math.max(28 * wide, Math.min(72 * wide, s * 0.95 * wide));
    const top = y + u.r * this.camera.cos * s + 4;
    g.save();
    g.globalAlpha = this.#veil(u);
    g.fillStyle = INK;
    g.fillRect(x - w / 2 - 2, top - 2, w + 4, 10);
    g.fillStyle = u.stats.side === 'hero' ? HERO.hp : ENEMY.hp;
    g.fillRect(x - w / 2, top, (w * Math.max(0, u.shownHp)) / u.stats.HP, 6);
    g.restore();
  }

  // Text `up` metres above a floor point, centred, and always inside the canvas.
  #text(g, text, x, y, up, size, color) {
    const spot = this.camera.project(x, y);
    const px = Math.max(15, 24 * size, Math.min(size * this.scale, size * 44));
    g.save();
    g.font = `400 ${px}px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = Math.max(4, px * 0.24);
    g.strokeStyle = PAPER;
    const half = g.measureText(text).width / 2 + 4;
    const sx = Math.max(half, Math.min(this.w - half, spot.x));
    const sy = Math.max(this.place.safe.y - 8, Math.min(this.h - 12, spot.y - up * spot.s));
    g.strokeText(text, sx, sy);
    g.fillStyle = color;
    g.fillText(text, sx, sy);
    g.restore();
  }

  draw() {
    const { g } = this;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#7a4a2c';
    g.fillRect(0, 0, this.canvas.width, this.canvas.height);
    if (this.shake > 0) g.translate(Math.sin(this.clock * 90) * this.shake * 5, Math.cos(this.clock * 70) * this.shake * 4);
    const showReach = this.reach && !this.aim;
    if (this.moving) {
      g.scale(this.dpr, this.dpr);
      this.#paintGround(g);
      if (showReach) this.#paintReach(g);
    } else {
      // While the camera rests, the floor is painted once and kept.
      if (!this.ground) {
        const [canvas, layer] = this.#layer();
        this.#paintGround(layer);
        this.ground = canvas;
      }
      g.drawImage(this.ground, 0, 0);
      if (showReach && !this.reachLayer) {
        const [canvas, layer] = this.#layer();
        this.#paintReach(layer);
        this.reachLayer = canvas;
      }
      if (showReach) g.drawImage(this.reachLayer, 0, 0);
      g.scale(this.dpr, this.dpr);
    }

    this.#drawWarnings(g);
    if (this.aim) this.#drawAimFloor(g);
    if (this.path) this.#drawPath(g);
    const units = this.units.filter((u) => u.fade > 0);
    for (const u of units) this.#drawFeet(g, u);
    for (const e of this.effects) if (e.kind === 'area' || e.kind === 'charge') this.#drawEffect(g, e);

    // Everything that stands up, far to near.
    const standing = [
      ...this.blocks.map((b) => ({ depth: b.depth, draw: () => this.#drawBlock(g, b) })),
      ...this.bubbles.map((b) => ({ depth: this.camera.depth(b.x, b.y), draw: () => this.#drawBubble(g, b) })),
      ...this.bombs.map((b) => ({ depth: this.camera.depth(b.x, b.y), draw: () => this.#drawBomb(g, b) })),
      ...units.map((u) => ({ depth: this.camera.depth(u.x, u.y), draw: () => this.#drawFigure(g, u) })),
    ];
    for (const { draw } of standing.sort((a, b) => a.depth - b.depth)) draw();

    // While the cards are out the arena is darker, and the acting character stays bright.
    if (this.dim > 0.01) {
      g.fillStyle = `rgba(40,22,10,${this.dim})`;
      g.fillRect(-10, -10, this.w + 20, this.h + 20);
      const acting = units.find((u) => u.id === this.activeId);
      if (acting) {
        this.#drawFeet(g, acting);
        this.#drawFigure(g, acting);
      }
    }

    for (const e of this.effects) if (e.kind === 'shot' || e.kind === 'slash') this.#drawEffect(g, e);
    if (this.aim) this.#drawAimMarks(g);
    // The same count as in the turn order.
    for (const b of this.bombs) this.#text(g, `+${Math.max(0, Math.round(b.at - this.battle.time))}`, b.x, b.y, 1.25, 0.5, '#6b46c4');
    if (this.path) {
      const end = this.path.points.at(-1);
      // Once more, faintly, in case a figure stands in front of it.
      g.save();
      g.globalAlpha = 0.5;
      g.strokeStyle = '#065e56';
      g.lineWidth = Math.max(1.5, 0.09 * this.scale);
      g.stroke(this.#onFloor(circle(end, this.path.r)));
      g.restore();
      this.#text(g, `${this.path.length.toFixed(1)} m`, end.x, end.y, 0.75, 0.44, '#065e56');
    }
    for (const t of this.texts) {
      g.globalAlpha = Math.min(1, (1.2 - t.age) * 3);
      this.#text(g, t.text, t.x, t.y, t.up + (this.calm ? 0.3 : Math.min(0.7, t.age * 2.4)), t.size, t.color);
      g.globalAlpha = 1;
    }
  }

  #drawBlock(g, block) {
    if (block.alpha > 0.99) return this.#paintBlock(g, block);
    // See-through as a whole: painted aside first, so its layers do not show through each other.
    this.aside ??= document.createElement('canvas');
    const xs = block.outline.map((p) => p[0]);
    const ys = block.outline.map((p) => p[1]);
    const x = Math.max(0, Math.floor(Math.min(...xs)) - 4);
    const y = Math.max(0, Math.floor(Math.min(...ys)) - 4);
    const w = Math.min(this.w, Math.ceil(Math.max(...xs)) + 4) - x;
    const h = Math.min(this.h, Math.ceil(Math.max(...ys)) + 4) - y;
    if (w <= 0 || h <= 0) return;
    this.aside.width = w * this.dpr;
    this.aside.height = h * this.dpr;
    const side = this.aside.getContext('2d');
    side.scale(this.dpr, this.dpr);
    side.translate(-x, -y);
    this.#paintBlock(side, block);
    g.save();
    g.globalAlpha = block.alpha;
    g.drawImage(this.aside, x, y, w, h);
    g.restore();
  }

  #paintBlock(g, { layers }) {
    g.save();
    g.lineJoin = 'round';
    g.lineWidth = 1;
    for (const { colors: [top, light, dark, rim], sides, top: lid } of layers) {
      for (const { path, front } of sides) {
        g.fillStyle = g.strokeStyle = front > 0.5 ? light : dark;
        g.fill(path);
        g.stroke(path);
      }
      g.fillStyle = top;
      g.fill(lid);
      g.strokeStyle = rim;
      g.lineWidth = 2;
      g.stroke(lid);
      g.lineWidth = 1;
    }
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
    for (const [color, width, dash] of [[PAPER, 0.2, []], ['#065e56', 0.09, [0.2, 0.2]]]) {
      g.strokeStyle = color;
      g.lineWidth = Math.max(width * 14, Math.min(width * 60, width * px));
      g.setLineDash(dash.map((d) => d * Math.min(60, px)));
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
