// Simple AI: find the spot and action worth the most damage or healing for the time it costs.
import { crowdTimes, isHeal, isStrike } from './battle.js';
import { dist } from './geometry.js';
import { aimAt, touches } from './shapes.js';
import { trimPath } from './pathing.js';

const KO_BONUS = 120;

// What the target would do to the other side with one plain attack, roughly. Moving a turn is worth a share of that.
function turnWorth(battle, unit) {
  const foes = battle.foesOf(unit);
  return foes.reduce((sum, f) => sum + battle.expectedDamage(unit, unit.abilities[0], f), 0) / Math.max(1, foes.length);
}

// Pulling a hurt friend away from the enemies, if the one who swaps can take more.
function swapWorth(battle, unit, friend) {
  const share = (u) => u.hp / u.stats.HP;
  if (share(friend) > 0.4 || share(unit) < share(friend) + 0.2) return 0;
  const near = (spot) => battle.foesOf(unit).filter((f) => dist(f, spot) < 3).length;
  return 45 * Math.max(0, near(friend) - near(unit));
}

// What an explosion of this unit is worth, if it falls with everyone where they stand and the attacker at `spot`.
function burstWorth(battle, unit, popper, spot) {
  const ability = battle.data.abilities[popper.stats.burst];
  let value = 0;
  for (const u of battle.alive()) {
    if (u.id === popper.id) continue;
    const at = u.id === unit.id ? spot : u;
    if (dist(at, popper) > ability.radius + u.r) continue;
    value += Math.min(u.hp, battle.expectedDamage(popper, ability, u)) * (u.side === unit.side ? -1 : 1);
  }
  return value;
}

// Spots on the ground worth trying: a place to get away to, or a wall between a shooter and a hurt friend.
function groundIdeas(battle, unit, ability) {
  const foes = battle.foesOf(unit);
  const ideas = [];
  if (ability.blink) {
    const gap = (p) => Math.min(...foes.map((f) => dist(f, p)));
    const now = gap(unit);
    if (now > 2.4 || unit.hp / unit.stats.HP > 0.6) return ideas;
    for (let i = 0; i < 12; i++) {
      const point = { x: unit.x + ability.range * Math.cos((i * Math.PI) / 6), y: unit.y + ability.range * Math.sin((i * Math.PI) / 6) };
      ideas.push({ point, value: 12 * (gap(point) - now) });
    }
  } else {
    const friend = battle.alive(unit.side).reduce((a, b) => (a.hp / a.stats.HP < b.hp / b.stats.HP ? a : b));
    for (const f of foes) {
      const shots = f.abilities.filter((a) => (a.range ?? a.length ?? 0) > 3 && isStrike(a));
      const d = dist(f, friend);
      if (!shots.length || d < 4 || !battle.sightOf(f)(friend).clear) continue;
      const damage = Math.max(...shots.map((a) => battle.expectedDamage(f, a, friend)));
      const k = (friend.r + ability.r + 0.35) / d;
      ideas.push({ point: { x: friend.x + (f.x - friend.x) * k, y: friend.y + (f.y - friend.y) * k }, value: damage * (1.1 - friend.hp / friend.stats.HP) });
    }
  }
  return ideas.sort((a, b) => b.value - a.value).slice(0, 4);
}

// The worth of an ability's side effects: shields, moved turns, pushes and Fortress.
export function extraValue(battle, unit, ability, targets) {
  let value = 0;
  if (ability.shield) {
    const amount = battle.healPower(unit, ability);
    // Worth more for someone who is hurt.
    for (const t of targets) value += Math.max(0, amount - t.shield) * (1.05 - (0.6 * t.hp) / t.stats.HP);
  }
  for (const [id, counter] of battle.shiftsOf(ability, targets)) {
    const u = battle.units[id];
    value += (Math.abs(u.counter - counter) / battle.delayFor(u, 100)) * turnWorth(battle, u) * (u.side === unit.side ? 1 : 1.2);
  }
  if (ability.stance === 'riposte') {
    // Worth it with someone close who can hit back at her.
    const near = battle.foesOf(unit).filter((f) => dist(f, unit) < f.stats.MOV + 2.5);
    if (near.length) value += near.reduce((sum, f) => sum + battle.expectedDamage(unit, ability, f), 0) / near.length * Math.min(0.75, 0.3 + 0.15 * near.length);
  }
  if (ability.stance === 'overload') {
    const magic = unit.abilities.filter((a) => a.kind === 'magic' && isStrike(a) && unit.mp + battle.rules.mpPerTurn >= battle.mpCost(a));
    const foes = battle.foesOf(unit);
    const hit = (a) => foes.reduce((sum, f) => sum + Math.min(f.hp, battle.expectedDamage(unit, a, f)), 0) / foes.length;
    if (magic.length) value += 0.5 * Math.max(...magic.map(hit));
  }
  if (ability.revive) for (const t of targets) value += 180 + turnWorth(battle, t);
  if (ability.taunt) for (const t of targets) value += turnWorth(battle, t) * 0.6 * Math.max(0, unit.hp / unit.stats.HP - 0.25);
  if (ability.swap) for (const t of targets) value += swapWorth(battle, unit, t);
  if (ability.push) for (const t of targets) value += 12 * (t.stats.steady ?? 1);
  // Nobody can fall: worth it when someone is close to it.
  if (ability.guard) for (const t of targets) value += 260 * Math.max(0, 0.55 - t.hp / t.stats.HP) * 2;
  return value;
}

function bestActionFrom(battle, unit, spot, abilities, must, healWorth) {
  let best = null;
  const caster = { ...unit, x: spot.x, y: spot.y };
  const viewOn = battle.sightOf(caster);
  for (const ability of abilities) {
    const time = 100 / battle.delayOf(ability, unit.moved || !spot.stay);
    if (ability.shape === 'spot') {
      if (!spot.stay || must) continue;
      for (const { point, value } of groundIdeas(battle, unit, ability)) {
        if (value * time <= (best?.value ?? 0) || !battle.canUse(unit, ability, aimAt(ability, unit, point))) continue;
        best = { value: value * time, ability, point };
      }
      continue;
    }
    for (const foe of battle.candidates(caster, ability)) {
      const point = battle.aimPoint(caster, ability, foe, viewOn);
      if (!point) continue;
      const targets = battle.targets(caster, ability, aimAt(ability, caster, point), viewOn);
      if (must && !targets.some((t) => t.id === must.id)) continue;
      let value = 0;
      if (ability.skip || ability.taunt || ability.stance || ability.revive || ability.swap || ability.shield || ability.shift || ability.push || ability.guard) value += extraValue(battle, unit, ability, targets);
      for (const t of targets) {
        if (!isHeal(ability) && !isStrike(ability)) break;
        if (ability.target === 'ally') {
          const lost = t.stats.HP - t.hp;
          const heal = battle.healPower(unit, ability);
          // It wastes no MP on scratches. Healed HP counts for more, the more of its HP the ally has lost.
          if (lost >= heal || (ability.shape === 'party' && lost > 0)) value += Math.min(heal, lost) * healWorth(lost / t.stats.HP);
          continue;
        }
        // Until a bomb goes off, some walk out of its circle.
        const damage = battle.expectedDamage(caster, ability, t) * (ability.hits ?? 1) * crowdTimes(ability, targets.length);
        const worth = Math.min(damage, t.hp) + (damage >= t.hp ? KO_BONUS + (t.stats.burst ? burstWorth(battle, unit, t, spot) : 0) : 0);
        value += ability.fuse ? worth * 0.55 : worth;
      }
      if (!value) continue;
      value *= time;
      if (!best || value > best.value) best = { value, ability, point };
    }
  }
  return best;
}

const usable = (battle, unit) => unit.abilities.filter((a) => !battle.blockedReason(unit, a));

// Returns { path, abilityId, point }. No path = stay, no abilityId = wait.
// `spotWorth(spot)` and `healWorth(share of HP lost)` let the automatic test players judge more carefully than an enemy does.
export function planTurn(battle, { spotWorth = () => 0, healWorth = (lost) => lost } = {}) {
  const unit = battle.active;
  const must = battle.mustHit(unit); // taunted
  const foes = must ? [must] : battle.foesOf(unit);
  const abilities = usable(battle, unit);
  const reach = battle.reach();
  const spots = [{ x: unit.x, y: unit.y, cost: 0, stay: true }, ...reach.cells.filter((c) => c.i % 2 === 0)];
  const ranged = unit.abilities[0].range > 3;
  let best = null;
  for (const spot of spots) {
    const action = bestActionFrom(battle, unit, spot, abilities, must, healWorth);
    if (!action) continue;
    // Ties go to the shorter walk. Shooters also like to keep their distance.
    const gap = Math.min(...foes.map((f) => dist(f, spot)));
    const value = action.value - spot.cost * 0.5 + (ranged ? Math.min(gap, 6) * 2 : 0) + spotWorth(spot);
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
      if (point && battle.canUse(caster, ability, aimAt(ability, caster, point))) options.push({ abilityId: ability.id, point });
    }
    if (ability.shape === 'spot') {
      const point = { x: caster.x + rng.range(-5, 5), y: caster.y + rng.range(-5, 5) };
      if (battle.canUse(caster, ability, aimAt(ability, caster, point))) options.push({ abilityId: ability.id, point });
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
