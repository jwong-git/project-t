// Simple AI: find the spot and action worth the most damage or healing for the time it costs.
import { dist } from './geometry.js';
import { aimAt, touches } from './shapes.js';
import { trimPath } from './pathing.js';

const KO_BONUS = 120;

function bestActionFrom(battle, unit, spot, abilities) {
  let best = null;
  const caster = { ...unit, x: spot.x, y: spot.y };
  const viewOn = battle.sightOf(caster);
  for (const ability of abilities) {
    for (const foe of battle.candidates(caster, ability)) {
      const point = battle.aimPoint(caster, ability, foe, viewOn);
      if (!point) continue;
      const targets = battle.targets(caster, ability, aimAt(ability, caster, point), viewOn);
      let value = 0;
      for (const t of targets) {
        if (ability.target === 'ally') {
          const lost = t.stats.HP - t.hp;
          const heal = battle.healPower(unit, ability);
          // It wastes no MP on scratches. Healed HP counts for more, the more of its HP the ally has lost.
          if (lost >= heal) value += (heal * lost) / t.stats.HP;
          continue;
        }
        const damage = battle.expectedDamage(unit, ability, t);
        value += Math.min(damage, t.hp) + (damage >= t.hp ? KO_BONUS : 0);
      }
      if (!value) continue;
      value *= 100 / ability.delay;
      if (!best || value > best.value) best = { value, ability, point };
    }
  }
  return best;
}

const usable = (battle, unit) => unit.abilities.filter((a) => !battle.blockedReason(unit, a));

// Returns { path, abilityId, point }. No path = stay, no abilityId = wait.
export function planTurn(battle) {
  const unit = battle.active;
  const foes = battle.foesOf(unit);
  const abilities = usable(battle, unit);
  const reach = battle.reach();
  const spots = [{ x: unit.x, y: unit.y, cost: 0, stay: true }, ...reach.cells.filter((c) => c.i % 2 === 0)];
  const ranged = unit.abilities[0].range > 3;
  let best = null;
  for (const spot of spots) {
    const action = bestActionFrom(battle, unit, spot, abilities);
    if (!action) continue;
    // Ties go to the shorter walk. Shooters also like to keep their distance.
    const gap = Math.min(...foes.map((f) => dist(f, spot)));
    const value = action.value - spot.cost * 0.5 + (ranged ? Math.min(gap, 6) * 2 : 0);
    if (!best || value > best.total) best = { ...action, total: value, spot };
  }
  if (best) return { path: best.spot.stay ? null : reach.pathTo(best.spot), abilityId: best.ability.id, point: best.point };

  // Nobody to hit: walk to the nearest spot with a clear basic attack, around any cover.
  // If no such spot can be reached, get as close to a foe as possible.
  const far = battle.reach(1e6);
  const gap = (cell) => Math.min(...foes.map((f) => dist(f, cell) - f.r - unit.r));
  const canAttack = (cell) => {
    const caster = { ...unit, x: cell.x, y: cell.y };
    const viewOn = battle.sightOf(caster);
    return foes.some((f) => touches(unit.abilities[0], caster, f, f) && touches(unit.abilities[0], caster, f, f, viewOn(f)));
  };
  const cells = [...far.cells].sort((x, y) => x.cost - y.cost);
  let goal = cells.find(canAttack);
  if (!goal) for (const cell of cells) if (!goal || gap(cell) < gap(goal)) goal = cell;
  const full = goal && far.pathTo(goal);
  return { path: full && full.length > 0.05 ? trimPath(full.points, Math.min(unit.moveLeft, full.length)) : null };
}

// Any legal turn, picked at random. Used only by the tests.
export function planRandomTurn(battle, rng) {
  const unit = battle.active;
  const reach = battle.reach();
  const plan = {};
  let spot = unit;
  if (reach.cells.length && rng.next() < 0.7) {
    plan.path = reach.pathTo(rng.pick(reach.cells));
    spot = plan.path.points.at(-1);
  }
  const caster = { ...unit, x: spot.x, y: spot.y };
  const options = [];
  for (const ability of usable(battle, unit)) {
    for (const foe of battle.candidates(caster, ability)) {
      const point = battle.aimPoint(caster, ability, foe);
      if (point) options.push({ abilityId: ability.id, point });
    }
  }
  return options.length ? { ...plan, ...rng.pick(options) } : plan;
}

// Plays a plan and always ends the turn, falling back to Wait.
export function runPlan(battle, plan) {
  const events = [];
  if (plan.path) events.push(...battle.move(plan.path));
  const acted = plan.abilityId && battle.act(plan.abilityId, plan.point);
  events.push(...(acted || battle.wait()));
  return events;
}
