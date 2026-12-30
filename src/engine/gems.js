// Gems: small stones in a character's slots. Their elements unlock abilities and their stats make the character stronger.
// A party holds { heroes: [{ key, slots, ... }], bag, nextGem }. All numbers are in data/gems.json.

const roundFor = (stat, v) => (stat === 'MOV' ? Math.round(v * 10) / 10 : Math.round(v));

// One random stat for a gem of this level: { stat, v, percent }.
function rollStat({ gems }, stat, level, rng) {
  const [low, high] = gems.percentByLevel[level - 1];
  const v = rng.range(low, high);
  if (stat === 'MOV') return { stat, v: Math.max(0.1, roundFor(stat, Math.round(v) * gems.movePerPercent)), percent: false };
  if (stat === 'SPD') return { stat, v: Math.max(1, Math.round(v * gems.speedShare)), percent: true };
  if (rng.next() < 0.5) return { stat, v: Math.round(v), percent: true };
  return { stat, v: Math.max(1, Math.round(v * gems.flatPerPercent[stat])), percent: false };
}

// A gem's stats are random. A Greater gem gives more of its stat, but another one goes down.
export function makeGem(data, el, level, rng) {
  const { gems } = data;
  const main = rollStat(data, rng.pick(gems.stats), level, rng);
  const greater = rng.next() < gems.greaterChance;
  const limit = el === 'L';
  main.v = roundFor(main.stat, main.v * (greater ? (limit ? gems.greaterLimitTimes : gems.greaterTimes) : limit ? gems.limitTimes : 1));
  if (!greater) return { el, level, greater, stats: [main] };
  const loss = rollStat(data, rng.pick(gems.stats.filter((s) => s !== main.stat)), level, rng);
  return { el, level, greater, stats: [main, { ...loss, v: -loss.v }] };
}

export function addToBag(party, gem) {
  party.nextGem = (party.nextGem ?? 0) + 1;
  const kept = { id: party.nextGem, ...gem };
  party.bag = [...(party.bag ?? []), kept];
  return kept;
}

// The gems found before battle `index`.
export function giveGems(data, party, index, rng) {
  return data.gems.rewards[index].map((level) => addToBag(party, makeGem(data, rng.pick(Object.keys(data.gems.elements)), level, rng)));
}

export const canCombine = (data, a, b) => Boolean(a && b && a.id !== b.id && a.el === b.el && a.level === b.level && a.level < data.gems.maxLevel);

// The stats of two gems together, so that combining never costs anything. The same stat becomes one line. If there are still too
// many lines, the largest losses go first.
export function stackStats({ gems }, a, b) {
  const lines = [];
  for (const { stat, v, percent } of [...a.stats, ...b.stats]) {
    const same = lines.find((l) => l.stat === stat && l.percent === percent);
    if (same) same.v = roundFor(stat, same.v + v);
    else lines.push({ stat, v, percent });
  }
  const gains = lines.filter((l) => l.v > 0);
  const losses = lines.filter((l) => l.v < 0).sort((x, y) => y.v - x.v);
  return [...gains, ...losses].slice(0, gems.maxLines);
}

// One line of a gem drawn again. It keeps the worth that a line of this gem has, so a combined gem gains nothing extra.
export function reforgeLine(data, gem, index, rng) {
  const { gems } = data;
  const gains = gem.stats.filter((l) => l.v > 0).length || 1;
  const old = gem.stats[index];
  const limit = gem.el === 'L';
  // A gem as it was found draws a line as when it was made. A combined one has the lines of level I gems, some of them stacked.
  // Never a stat that the gem also has the other way round, or the two could cancel each other out.
  const against = gem.stats.filter((l, i) => i !== index && l.v < 0 !== old.v < 0).map((l) => l.stat);
  const line = rollStat(data, rng.pick(gems.stats.filter((s) => !against.includes(s))), gem.made ? 1 : gem.level, rng);
  const gain = gem.made ? Math.max(1, 2 ** (gem.level - 1) / gains) * (limit ? gems.limitTimes : 1) : gem.greater ? (limit ? gems.greaterLimitTimes : gems.greaterTimes) : limit ? gems.limitTimes : 1;
  const times = old.v < 0 ? -1 : gain;
  line.v = roundFor(line.stat, line.v * times) || Math.sign(times);
  const rest = gem.stats.filter((_, i) => i !== index);
  return { ...gem, stats: stackStats(data, { stats: rest }, { stats: [line] }) };
}

// Two matching gems from the bag become one of the next level, which keeps the stats of both.
export function combine(data, party, idA, idB) {
  const [a, b] = [idA, idB].map((id) => party.bag.find((g) => g.id === id));
  if (!canCombine(data, a, b)) return null;
  party.bag = party.bag.filter((g) => g !== a && g !== b);
  return addToBag(party, { made: true, el: a.el, level: a.level + 1, greater: a.greater || b.greater, stats: stackStats(data, a, b) });
}

// Puts a gem from the bag into a slot. What was there goes back to the bag. No gem: only empties the slot.
export function placeGem(party, key, slot, gemId = null) {
  const hero = party.heroes.find((h) => h.key === key);
  const gem = party.bag.find((g) => g.id === gemId) ?? null;
  const old = hero.slots[slot];
  hero.slots = hero.slots.map((g, i) => (i === slot ? gem : g));
  party.bag = [...party.bag.filter((g) => g !== gem), ...(old ? [old] : [])];
}

// Element points of a character: one of its own, plus the level of each gem.
export function pointsOf(data, key, slots = []) {
  const points = Object.fromEntries(Object.keys(data.gems.elements).map((el) => [el, 0]));
  points[data.units[key].core] += 1 + (data.units[key].morePoints ?? 0);
  for (const gem of slots) if (gem) points[gem.el] += gem.level;
  return points;
}

// How many points are still missing for an ability. 0: unlocked.
export const missing = (points, needs) => Object.entries(needs).reduce((sum, [el, n]) => sum + Math.max(0, n - points[el]), 0);

// The ids of the abilities that these gems unlock.
export function unlockedBy(data, key, slots, all = false) {
  const unit = data.units[key];
  if (!unit.gemAbilities) return [];
  const points = pointsOf(data, key, slots);
  return unit.gemAbilities.filter((id) => all || missing(points, data.abilities[id].needs) === 0);
}

// The unit's stats with the gems in its slots. Without gems it is the unit itself.
export function statsWith(data, key, slots = []) {
  const unit = data.units[key];
  const lines = slots.flatMap((gem) => gem?.stats ?? []);
  if (!lines.length) return unit;
  const stats = { ...unit };
  for (const stat of data.gems.stats) {
    const sum = (percent) => lines.filter((l) => l.stat === stat && l.percent === percent).reduce((s, l) => s + l.v, 0);
    stats[stat] = Math.max(stat === 'MOV' ? 0.5 : 1, roundFor(stat, unit[stat] * (1 + sum(true) / 100) + sum(false)));
  }
  return stats;
}

// Keeps the same share of a changed maximum. It never heals, kills or goes past the maximum.
const share = (now, before, after, least) => (now <= 0 ? 0 : now >= before ? after : Math.min(after, Math.max(least, Math.floor((now / before) * after))));

// A character's HP and MP with the gems it has now. `maxHp` and `maxMp` are what they were counted against.
export function fitHero(data, hero) {
  const stats = statsWith(data, hero.key, hero.slots);
  const base = data.units[hero.key];
  const [maxHp, maxMp] = [hero.maxHp ?? base.HP, hero.maxMp ?? base.MP];
  if (stats.HP === maxHp && stats.MP === maxMp) return { ...hero, maxHp, maxMp };
  return { ...hero, hp: share(hero.hp, maxHp, stats.HP, 1), mp: share(hero.mp, maxMp, stats.MP, 0), maxHp: stats.HP, maxMp: stats.MP };
}
