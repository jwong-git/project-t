// The four attack shapes. A unit is hit when the shape touches its body.
import { dist } from './geometry.js';

const HALF_PI = Math.PI / 2;

// Turns a pointed-at spot into a legal aim for this ability.
export function aimAt(ability, caster, point) {
  let dx = point.x - caster.x;
  let dy = point.y - caster.y;
  const d = Math.hypot(dx, dy);
  if (ability.shape === 'circle') {
    const k = d > ability.range ? ability.range / d : 1;
    return { x: caster.x + dx * k, y: caster.y + dy * k };
  }
  if (ability.shape === 'single') return { x: point.x, y: point.y };
  if (d < 1e-9) [dx, dy] = [1, 0];
  return { x: caster.x + dx, y: caster.y + dy, angle: Math.atan2(dy, dx) };
}

export function touches(ability, caster, aim, unit) {
  const d = dist(caster, unit);
  if (ability.shape === 'single') return d <= ability.range + caster.r + unit.r;
  if (ability.shape === 'circle') return dist(aim, unit) <= ability.radius + unit.r;
  const turn = Math.atan2(unit.y - caster.y, unit.x - caster.x) - aim.angle;
  const off = Math.atan2(Math.sin(turn), Math.cos(turn));
  if (ability.shape === 'line') {
    const forward = d * Math.cos(off);
    const sideways = Math.abs(d * Math.sin(off));
    return forward > 0 && forward <= ability.length + unit.r && sideways <= ability.width / 2 + unit.r;
  }
  const body = d <= unit.r ? Math.PI : Math.min(HALF_PI, Math.asin(Math.min(1, unit.r / d)));
  return d <= ability.radius + unit.r && Math.abs(off) <= (ability.angle * Math.PI) / 360 + body;
}

const POINTING_SLACK = 0.35; // metres around a body that still count as pointing at it

// Everyone in `foes` that this aim would hit. A single-target shape hits only the unit pointed at.
export function targetsOf(ability, caster, aim, foes) {
  const hit = foes.filter((u) => touches(ability, caster, aim, u));
  if (ability.shape !== 'single') return hit;
  return hit
    .filter((u) => dist(u, aim) <= u.r + POINTING_SLACK)
    .sort((a, b) => dist(a, aim) - dist(b, aim))
    .slice(0, 1);
}
