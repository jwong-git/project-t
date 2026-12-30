// Everything that happens in a battle follows from its start and the list of its actions. So the list is all that has to be saved
// to open a battle again at the same turn, with the same luck ahead.

// Does something in the battle and writes it down: 'nextTurn', 'move', 'act' or 'wait'. Returns the events.
export function step(battle, what, ...args) {
  const events = battle[what](...args);
  if (events) (battle.log ??= []).push([what, ...args]);
  return events;
}

// A short sum of where a battle stands, to notice a list that no longer fits the rules of this version.
export const stamp = (battle) => JSON.stringify([battle.time, battle.turns, battle.cp, battle.units.map((u) => [u.hp, u.mp, u.x, u.y, u.counter])]);

// Repeats a list in a fresh battle. Returns whether it led to the same place.
export function replay(battle, { log, stamp: expected }) {
  try {
    for (const [what, ...args] of log) if (!['nextTurn', 'move', 'act', 'wait'].includes(what) || !step(battle, what, ...args)) return false;
  } catch {
    return false;
  }
  return stamp(battle) === expected;
}
