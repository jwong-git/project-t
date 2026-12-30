// The four attack shapes. A unit is hit when some of its body is inside the shape and visible from the attacker.
// That is the area the screen colours. Three more need no such area: 'party' reaches everyone of the own side,
// 'self' only the caster, and 'spot' is a place on the ground that hits nobody.
import { dist, throughCircle } from './geometry.js';

const EPS = 1e-6;
const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
const turnBetween = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

// Turns a pointed-at spot into a legal aim for this ability.
export function aimAt(ability, caster, point) {
  let dx = point.x - caster.x;
  let dy = point.y - caster.y;
  const d = Math.hypot(dx, dy);
  if (ability.shape === 'circle' || ability.shape === 'spot') {
    const k = d > ability.range ? ability.range / d : 1;
    return { x: caster.x + dx * k, y: caster.y + dy * k };
  }
  if (ability.shape === 'party' || ability.shape === 'self') return { x: caster.x, y: caster.y };
  if (ability.shape === 'single') return { x: point.x, y: point.y };
  if (d < 1e-9) [dx, dy] = [1, 0];
  return { x: caster.x + dx, y: caster.y + dy, angle: Math.atan2(dy, dx) };
}

// The point of an area shape closest to `p`.
function closestPoint(ability, caster, aim, p) {
  if (ability.shape === 'circle') {
    const d = dist(aim, p);
    const s = d > ability.radius ? ability.radius / d : 1;
    return { x: aim.x + (p.x - aim.x) * s, y: aim.y + (p.y - aim.y) * s };
  }
  const d = dist(caster, p);
  const off = turnBetween(Math.atan2(p.y - caster.y, p.x - caster.x), aim.angle);
  const place = (angle, forward, sideways = 0) => ({
    x: caster.x + Math.cos(angle) * forward - Math.sin(angle) * sideways,
    y: caster.y + Math.sin(angle) * forward + Math.cos(angle) * sideways,
  });
  if (ability.shape === 'line') {
    const w = ability.width / 2;
    return place(aim.angle, clamp(d * Math.cos(off), 0, ability.length), clamp(d * Math.sin(off), -w, w));
  }
  const half = (ability.angle * Math.PI) / 360;
  if (Math.abs(off) <= half) return place(aim.angle + off, Math.min(d, ability.radius));
  const edge = Math.sign(off) * half;
  return place(aim.angle + edge, clamp(d * Math.cos(off - edge), 0, ability.radius));
}

// The stretch of a ray from the caster that lies inside the shape, as distances, or null.
function stretch(ability, caster, aim, angle) {
  if (ability.shape === 'single') return [0, Infinity];
  if (ability.shape === 'circle') return throughCircle(caster, angle, aim, ability.radius);
  const off = Math.abs(turnBetween(angle, aim.angle));
  if (ability.shape === 'fan') return off <= (ability.angle * Math.PI) / 360 + EPS ? [0, ability.radius] : null;
  if (Math.cos(off) <= 0) return null;
  return [0, Math.min(ability.length / Math.cos(off), ability.width / 2 / Math.max(EPS, Math.sin(off)))];
}

// Whether the shape reaches the unit's body. With a `view` of the unit, only what the caster sees of it counts.
export function touches(ability, caster, aim, unit, view = { clear: true }) {
  if (ability.shape === 'party') return true;
  if (ability.shape === 'self') return unit.id === caster.id;
  if (ability.shape === 'spot') return false;
  let closest = unit;
  if (ability.shape === 'single') {
    if (dist(caster, unit) > ability.range + caster.r + unit.r) return false;
  } else {
    closest = closestPoint(ability, caster, aim, unit);
    if (dist(closest, unit) > unit.r) return false;
  }
  if (view.clear) return true;
  const shows = (angle) => {
    const body = throughCircle(caster, angle, unit, unit.r);
    const area = body && stretch(ability, caster, aim, angle);
    return Boolean(area) && Math.max(body[0], area[0]) <= Math.min(body[1], area[1], view.sight(angle)) + EPS;
  };
  return shows(Math.atan2(closest.y - caster.y, closest.x - caster.x)) || view.angles.some(shows);
}

// Points on a unit worth aiming at: its centre, then the middle of what shows of it, then every other visible part.
export function aimPoints(caster, unit, view) {
  const centre = { x: unit.x, y: unit.y };
  if (view.clear) return [centre];
  const seen = [];
  for (const angle of view.angles) {
    const body = throughCircle(caster, angle, unit, unit.r);
    if (!body) continue;
    const end = Math.min(body[1], view.sight(angle));
    if (end < body[0]) continue;
    const d = (body[0] + end) / 2;
    seen.push({ x: caster.x + Math.cos(angle) * d, y: caster.y + Math.sin(angle) * d });
  }
  return seen.length ? [centre, seen[seen.length >> 1], ...seen] : [];
}

const POINTING_SLACK = 0.35; // metres around a body that still count as pointing at it

// Everyone in `foes` that this aim would hit. A single-target shape hits only the unit pointed at.
// `viewOn(foe)` tells what the caster sees of each foe.
export function targetsOf(ability, caster, aim, foes, viewOn) {
  if (ability.shape !== 'single') return foes.filter((u) => touches(ability, caster, aim, u, viewOn(u)));
  return foes
    .filter((u) => dist(u, aim) <= u.r + POINTING_SLACK && touches(ability, caster, aim, u, viewOn(u)))
    .sort((a, b) => dist(a, aim) - dist(b, aim))
    .slice(0, 1);
}
