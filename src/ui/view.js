// Draws the battlefield and plays battle events as animations.
import { sightOutline } from '../engine/geometry.js';
import { CELL } from '../engine/pathing.js';
import { drawContours } from './contours.js';
import { drawBubble, drawSprite } from './sprites.js';

const NUM = '"Share Tech Mono", ui-monospace, Consolas, monospace';
const TEXT = 'Manrope, system-ui, sans-serif';
const HERO_AIM = '#f2b632';
const ENEMY_AIM = '#e5482d';
const BLOCKED = '#a9b4b7';
const BUBBLE_TEXT = { heal: ['HP', '#1c8a4c'], mp: ['MP', '#1f66c4'], buff: ['ATK, MAG +20%', '#b87400'] };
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
    const { bounds } = this.battle.world;
    const pad = Math.min(28, box.width * 0.03);
    this.scale = Math.min((box.width - pad * 2) / bounds.w, (box.height - pad * 2) / bounds.h);
    this.ox = (box.width - bounds.w * this.scale) / 2 - bounds.x * this.scale;
    this.oy = (box.height - bounds.h * this.scale) / 2 - bounds.y * this.scale;
    this.#paintGround();
    if (this.reach) this.setReach(this.reach);
  }

  toWorld(clientX, clientY) {
    const box = this.canvas.getBoundingClientRect();
    return { x: (clientX - box.left - this.ox) / this.scale, y: (clientY - box.top - this.oy) / this.scale };
  }

  toClient(p) {
    const box = this.canvas.getBoundingClientRect();
    return { x: box.left + this.ox + p.x * this.scale, y: box.top + this.oy + p.y * this.scale };
  }

  #layer() {
    const c = document.createElement('canvas');
    c.width = this.canvas.width;
    c.height = this.canvas.height;
    const g = c.getContext('2d');
    g.scale(this.dpr, this.dpr);
    return [c, g];
  }

  #enterWorld(g) {
    g.translate(this.ox, this.oy);
    g.scale(this.scale, this.scale);
  }

  #floorPath() {
    const p = new Path2D();
    this.battle.world.polygon.forEach(([x, y]) => p.lineTo(x, y));
    p.closePath();
    return p;
  }

  #paintGround() {
    const [canvas, g] = this.#layer();
    const { world, index } = this.battle;
    drawContours(g, this.w, this.h, 4 + index, 'rgba(143,233,224,.13)');
    const floor = this.#floorPath();
    g.save();
    this.#enterWorld(g);
    g.save();
    g.translate(0.22, 0.3);
    g.fillStyle = '#05080a';
    g.fill(floor);
    g.restore();
    g.fillStyle = '#dde2df';
    g.fill(floor);
    g.clip(floor);
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    drawContours(g, this.w, this.h, 31 + index, 'rgba(16,20,24,.10)', 0.05);
    this.#enterWorld(g);
    // One small cross per 2 metres, to judge distance by eye.
    g.strokeStyle = 'rgba(16,20,24,.28)';
    g.lineWidth = 0.03;
    g.beginPath();
    const { bounds } = world;
    for (let x = bounds.x + 2; x < bounds.x + bounds.w; x += 2) {
      for (let y = bounds.y + 2; y < bounds.y + bounds.h; y += 2) {
        g.moveTo(x - 0.1, y);
        g.lineTo(x + 0.1, y);
        g.moveTo(x, y - 0.1);
        g.lineTo(x, y + 0.1);
      }
    }
    g.stroke();
    g.restore();

    g.save();
    this.#enterWorld(g);
    g.lineJoin = 'round';
    g.lineWidth = 0.1;
    g.strokeStyle = '#35dccb';
    g.stroke(floor);
    // Obstacles: raised blocks with a shadow and a lit top face.
    const block = (draw) => {
      for (const [dx, dy, color] of [[0.18, 0.24, 'rgba(10,16,20,.28)'], [0, 0, '#1a2228'], [-0.06, -0.1, '#3b474f']]) {
        g.save();
        g.translate(dx, dy);
        g.fillStyle = color;
        g.beginPath();
        draw(dx < 0 ? 0.09 : 0);
        g.fill();
        g.restore();
      }
    };
    for (const b of world.boxes) block((inset) => g.rect(b.x + inset, b.y + inset, b.w - inset * 2, b.h - inset * 2));
    for (const p of world.posts) block((inset) => g.arc(p.x, p.y, p.r - inset, 0, Math.PI * 2));
    g.restore();
    this.ground = canvas;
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
    const spot = (col, row) => [bounds.x + (col + 0.5) * CELL, bounds.y + (row + 0.5) * CELL];
    const seen = new Set();
    for (const { i } of reach.cells) {
      for (const n of [i, i - 1, i - cols, i - cols - 1]) {
        if (seen.has(n)) continue;
        seen.add(n);
        const col = ((n % cols) + cols) % cols;
        const row = Math.floor(n / cols);
        const corners = [[0, 0, n], [1, 0, n + 1], [1, 1, n + cols + 1], [0, 1, n + cols]].map(([dc, dr, id]) => ({ at: spot(col + dc, row + dr), v: inside.has(id) ? Math.max(1e-6, depth(id)) : Math.min(-1e-6, depth(id)) }));
        const cuts = [];
        const shape = [];
        corners.forEach((c, k) => {
          const d = corners[(k + 1) % 4];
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
    this.#enterWorld(g);
    g.fillStyle = 'rgba(53,220,203,.36)';
    g.fill(area);
    g.strokeStyle = '#078277';
    g.lineWidth = 0.08;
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

  say(x, y, text, color, size = 0.62) {
    this.texts.push({ x, y, text, color, size, age: 0 });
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
        this.say(u.x, u.y - u.r - 0.2, String(e.damage), u.stats.side === 'hero' ? '#c22b14' : '#101418', 0.85);
        if (e.hp <= 0) this.say(u.x, u.y - u.r - 1.0, 'KO', '#c22b14', 0.7);
        if (e.hp > 0) u.facing = angleTo(u, by);
        if (!this.calm) this.shake = Math.min(1, 0.25 + e.damage / 500);
        onEvent(e);
      } else if (e.type === 'bubble') {
        const b = { ...e.bubble, grow: 0 };
        this.bubbles.push(b);
        this.tween(0.35, (t) => (b.grow = t));
      } else if (e.type === 'bubbleGone') this.bubbles = this.bubbles.filter((b) => b.id !== e.bubble);
      else {
        if (e.type === 'wait') this.say(u.x, u.y - u.r - 0.2, 'Wait', '#3b474f', 0.5);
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
      this.say(u.x, u.y - u.r - 0.2, p.kind === 'buff' ? label : `+${p.amount} ${label}`, color, 0.6);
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
    this.say(u.x, u.y - u.r - 0.75, ability.name, '#101418', ability.kind === 'ult' ? 0.62 : 0.46);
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

  // ---- Drawing ----

  #areaPath(ability, caster, aim) {
    const p = new Path2D();
    if (ability.shape === 'circle') p.arc(aim.x, aim.y, ability.radius, 0, Math.PI * 2);
    else if (ability.shape === 'fan') {
      const half = (ability.angle * Math.PI) / 360;
      p.moveTo(caster.x, caster.y);
      p.arc(caster.x, caster.y, ability.radius, aim.angle - half, aim.angle + half);
      p.closePath();
    } else if (ability.shape === 'line') {
      const c = Math.cos(aim.angle);
      const s = Math.sin(aim.angle);
      const w = ability.width / 2;
      const L = ability.length;
      for (const [f, d] of [[0, -w], [L, -w], [L, w], [0, w]]) p.lineTo(caster.x + c * f - s * d, caster.y + s * f + c * d);
      p.closePath();
    }
    return p;
  }

  #drawAim(g) {
    const { ability, caster, aim, targets, shielded, blocked, sight } = this.aim;
    const color = caster.side === 'hero' ? HERO_AIM : ENEMY_AIM;
    g.save();
    g.lineWidth = 0.05;
    if (ability.range !== undefined) {
      g.strokeStyle = 'rgba(16,20,24,.55)';
      g.setLineDash([0.22, 0.16]);
      g.beginPath();
      g.arc(caster.x, caster.y, ability.range + (ability.shape === 'single' ? caster.r : 0), 0, Math.PI * 2);
      g.stroke();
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
      g.fillStyle = color;
      g.fill(area);
      g.restore();
      g.strokeStyle = '#101418';
      g.lineWidth = 0.06;
      g.stroke(area);
    }
    g.restore();
    for (const t of targets) this.#bracket(g, t, color);
    for (const t of shielded) this.#blockedMark(g, caster, t);
    for (const t of blocked) {
      this.#bracket(g, t, BLOCKED, true);
      this.pendingLabels.push({ x: t.x, y: t.y - t.r - 0.55, text: 'Blocked' });
    }
  }

  #outlinePath(points) {
    const p = new Path2D();
    points.forEach((q) => p.lineTo(q.x, q.y));
    p.closePath();
    return p;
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
    const x = caster.x + (u.x - caster.x) * stop;
    const y = caster.y + (u.y - caster.y) * stop;
    g.save();
    g.lineCap = 'round';
    for (const [color, width] of [['#f4f7f5', 0.2], ['#101418', 0.09]]) {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.setLineDash([0.18, 0.2]);
      g.beginPath();
      g.moveTo(caster.x, caster.y);
      g.lineTo(x, y);
      g.stroke();
      g.setLineDash([]);
      if (stop === 1) continue;
      g.beginPath();
      for (const s of [-1, 1]) {
        g.moveTo(x - 0.24, y - 0.24 * s);
        g.lineTo(x + 0.24, y + 0.24 * s);
      }
      g.stroke();
    }
    g.restore();
  }

  // Corner brackets around a targeted unit.
  #bracket(g, u, color, still = this.calm) {
    const s = u.r + 0.22 + (still ? 0 : Math.sin(this.clock * 6) * 0.04);
    g.save();
    g.translate(u.x, u.y);
    for (const [stroke, width] of [['#101418', 0.17], [color, 0.09]]) {
      g.strokeStyle = stroke;
      g.lineWidth = width;
      g.beginPath();
      for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        g.moveTo(sx * s, sy * (s - 0.28));
        g.lineTo(sx * s, sy * s);
        g.lineTo(sx * (s - 0.28), sy * s);
      }
      g.stroke();
    }
    g.restore();
  }

  #drawEffect(g, e) {
    const t = e.age / e.life;
    g.save();
    if (e.kind === 'area') {
      const area = this.#areaPath(e.ability, e.caster, e.aim);
      g.clip(this.#outlinePath(e.sight));
      g.globalAlpha = (1 - t) * 0.85;
      g.fillStyle = e.color;
      g.fill(area);
      g.strokeStyle = '#fff';
      g.lineWidth = 0.16 * (1 - t) + 0.02;
      g.stroke(area);
      g.clip(area);
      g.lineWidth = 0.3 * (1 - t);
      const c = e.ability.shape === 'circle' ? e.aim : e.caster;
      const reach = e.ability.radius || e.ability.length;
      for (const k of [0, 0.25]) {
        g.beginPath();
        g.arc(c.x, c.y, reach * Math.min(1.1, Math.max(0, t * 1.6 - k)), 0, Math.PI * 2);
        g.stroke();
      }
    } else if (e.kind === 'shot') {
      const x = e.from.x + (e.to.x - e.from.x) * t;
      const y = e.from.y + (e.to.y - e.from.y) * t;
      const back = Math.max(0, t - 0.3);
      g.lineCap = 'round';
      for (const [color, width] of [['#101418', 0.2], [e.color, 0.12]]) {
        g.strokeStyle = color;
        g.lineWidth = width;
        g.beginPath();
        g.moveTo(e.from.x + (e.to.x - e.from.x) * back, e.from.y + (e.to.y - e.from.y) * back);
        g.lineTo(x, y);
        g.stroke();
      }
    } else if (e.kind === 'slash') {
      g.translate(e.x, e.y);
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
      g.lineWidth = 0.12;
      for (const k of [0, 0.5]) {
        g.beginPath();
        g.arc(e.x, e.y, e.r + (1 - ((t + k) % 1)) * 1.6, 0, Math.PI * 2);
        g.stroke();
      }
    }
    g.restore();
  }

  #drawUnit(g, u) {
    const active = u.id === this.activeId && u.hp > 0;
    if (active) {
      const pulse = this.calm ? 0.5 : 0.5 + Math.sin(this.clock * 4) * 0.5;
      g.strokeStyle = u.stats.side === 'hero' ? '#0fa89c' : ENEMY_AIM;
      g.lineWidth = 0.08;
      g.beginPath();
      g.arc(u.x, u.y, u.r + 0.14 + pulse * 0.1, 0, Math.PI * 2);
      g.stroke();
    }
    if (u.buff > 0) {
      g.fillStyle = 'rgba(242,182,50,.45)';
      g.beginPath();
      g.arc(u.x, u.y, u.r + 0.2, 0, Math.PI * 2);
      g.fill();
    }
    drawSprite(g, u.stats, u.x, u.y, u.r, u.facing, { flash: u.flash, fade: u.fade });
    if (u.hp <= 0) return;
    const w = Math.max(1.1, u.r * 2);
    const y = u.y + u.r + 0.16;
    g.fillStyle = '#101418';
    g.fillRect(u.x - w / 2 - 0.04, y - 0.04, w + 0.08, 0.2);
    g.fillStyle = u.stats.side === 'hero' ? '#35dccb' : '#ff6a4d';
    g.fillRect(u.x - w / 2, y, (w * Math.max(0, u.shownHp)) / u.stats.HP, 0.12);
  }

  #text(g, text, x, y, size, color, font, halo = '#f4f7f5') {
    // Drawn in pixels, because very small fonts scale badly.
    const px = Math.max(11, size * this.scale);
    g.save();
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.font = `${font === NUM ? 400 : 800} ${px}px ${font}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = Math.max(3, px * 0.22);
    g.strokeStyle = halo;
    const sx = Math.max(30, Math.min(this.w - 30, this.ox + x * this.scale));
    const sy = Math.max(12, Math.min(this.h - 12, this.oy + y * this.scale));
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
    this.#enterWorld(g);
    this.pendingLabels = [];

    for (const b of this.bubbles) {
      const bob = this.calm ? 0 : Math.sin(this.clock * 2.5 + b.id) * 0.04;
      const ending = b.until - this.battle.time < 100;
      g.globalAlpha = ending && !this.calm ? 0.55 + Math.sin(this.clock * 7) * 0.35 : 1;
      drawBubble(g, b.kind, b.x, b.y + bob, 0.4 * b.grow + 0.001);
      g.globalAlpha = 1;
    }
    if (this.aim) this.#drawAim(g);
    if (this.path) this.#drawPath(g);
    for (const u of this.units) if (u.fade > 0) this.#drawUnit(g, u);
    for (const e of this.effects) this.#drawEffect(g, e);
    for (const u of this.units) {
      if (u.stats.side === 'enemy' && u.hp > 0) this.#text(g, `${u.name} ${Math.round(u.shownHp)}`, u.x, u.y + u.r + 0.56, 0.34, '#101418', TEXT);
    }
    for (const l of this.pendingLabels) this.#text(g, l.text, l.x, l.y + 0.05, 0.36, '#3b474f', TEXT);
    if (this.path) {
      const end = this.path.points.at(-1);
      this.#text(g, `${this.path.length.toFixed(1)} m`, end.x, end.y - 0.85, 0.44, '#065e56', NUM);
    }
    for (const t of this.texts) {
      g.globalAlpha = Math.min(1, (1.2 - t.age) * 3);
      this.#text(g, t.text, t.x, t.y - (this.calm ? 0.3 : Math.min(0.7, t.age * 2.4)), t.size, t.color, /^[+\d]/.test(t.text) ? NUM : TEXT);
      g.globalAlpha = 1;
    }
  }

  #drawPath(g) {
    const { points, r } = this.path;
    g.save();
    g.lineCap = g.lineJoin = 'round';
    for (const [color, width, dash] of [['#e9f7f4', 0.2, []], ['#065e56', 0.09, [0.2, 0.2]]]) {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.setLineDash(dash);
      g.beginPath();
      points.forEach((p) => g.lineTo(p.x, p.y));
      g.stroke();
    }
    g.setLineDash([]);
    const end = points.at(-1);
    g.fillStyle = 'rgba(53,220,203,.55)';
    g.beginPath();
    g.arc(end.x, end.y, r, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.restore();
  }
}
