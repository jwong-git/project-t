// The fights of a run. data/encounters.json holds the arenas, who stands where, and how strong enemies are per stage and kind.
export const encounterIds = (data) => data.encounters.list.map((e) => e.id);

// Ready for `new Battle(data, encounter, party, rng)`. `more`: extra percent on top, for example { HP: 10 } after an event.
export function encounterById(data, id, more = {}) {
  const { list, arenas, grow } = data.encounters;
  const found = list.find((e) => e.id === id);
  if (!found) throw new Error(`Unknown encounter: ${id}`);
  const { heroes, ...arena } = arenas[found.arena];
  const base = grow[found.stage][found.kind];
  const sum = Object.fromEntries([...new Set([...Object.keys(base), ...Object.keys(more)])].map((stat) => [stat, (base[stat] ?? 0) + (more[stat] ?? 0)]));
  return { heroes, ...found, arena, grow: sum };
}

// All fights for one kind of stop: 'battle', 'elite' or 'boss'.
export const encountersFor = (data, stage, kind) => data.encounters.list.filter((e) => e.stage === stage && e.kind === kind);

// Picks one by the run's random numbers. Those already met in this run come only when no other is left.
export function pickEncounter(data, stage, kind, rng, met = []) {
  const all = encountersFor(data, stage, kind);
  const fresh = all.filter((e) => !met.includes(e.id));
  return rng.pick(fresh.length ? fresh : all).id;
}
