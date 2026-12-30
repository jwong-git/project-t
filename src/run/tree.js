// The skill tree: lasting upgrades bought with the points that every run gives. Numbers and texts are in data/run.json.
// `progress` is what stays between runs: { exp, points, tree: [ids], story, runs, wins }.
export const newProgress = () => ({ exp: 0, points: 0, tree: [], story: {}, runs: 0, wins: 0 });

const everything = (data) => data.run.tree.tiers.flatMap((tier) => [...tier.upgrades, tier.milestone]);
export const owned = (data, progress) => everything(data).filter((u) => progress.tree.includes(u.id));

// How far each tier is: { open, have, need, ready (the milestone can be bought), done }.
export function tiersOf(data, progress) {
  const { tiers, need } = data.run.tree;
  let open = true;
  return tiers.map((tier) => {
    const have = tier.upgrades.filter((u) => progress.tree.includes(u.id)).length;
    const done = progress.tree.includes(tier.milestone.id);
    const now = { open, have, need, ready: open && have >= need && !done, done };
    open = open && done;
    return now;
  });
}

export const milestones = (data, progress) => tiersOf(data, progress).filter((t) => t.done).length;

// Why something cannot be bought now, or '' if it can.
export function whyNot(data, progress, id) {
  const { tiers, milestoneCost } = data.run.tree;
  const at = tiers.findIndex((tier) => tier.milestone.id === id || tier.upgrades.some((u) => u.id === id));
  const tier = tiersOf(data, progress)[at];
  const milestone = tiers[at].milestone.id === id;
  if (progress.tree.includes(id)) return 'Unlocked';
  if (!tier.open) return 'Unlock the milestone before it first';
  if (milestone && !tier.ready) return `Needs ${tier.need - tier.have} more upgrades`;
  const cost = milestone ? milestoneCost : 1;
  return progress.points < cost ? `Needs ${cost} point${cost > 1 ? 's' : ''}` : '';
}

export function buy(data, progress, id) {
  if (whyNot(data, progress, id)) return null;
  const cost = data.run.tree.tiers.some((t) => t.milestone.id === id) ? data.run.tree.milestoneCost : 1;
  return { ...progress, points: progress.points - cost, tree: [...progress.tree, id] };
}

// What to aim for next: { text, missing } with the points still missing.
export function nextGoal(data, progress) {
  const { tiers, milestoneCost } = data.run.tree;
  const at = tiersOf(data, progress).findIndex((t) => !t.done);
  if (at < 0) return null;
  const tier = tiersOf(data, progress)[at];
  const missing = Math.max(0, tier.need - tier.have) + milestoneCost - progress.points;
  return { text: tiers[at].milestone.text, missing: Math.max(0, missing) };
}

// EXP for a finished run. Every run gives at least one point, and what is left over is kept.
export function expOf(data, { battle = 0, elite = 0, boss = 0 }, won, least = data.run.exp.least) {
  const { exp } = data.run;
  return Math.max(least, battle * exp.battle + elite * exp.elite + boss * exp.boss + (won ? exp.win : 0));
}

export function addExp(data, progress, exp) {
  const sum = progress.exp + exp;
  const { perPoint } = data.run.exp;
  return { ...progress, exp: sum % perPoint, points: progress.points + Math.floor(sum / perPoint) };
}

// The game's data with the unlocked upgrades in it. Battles and gems then need to know nothing about the tree.
export function withTree(data, progress) {
  const mine = owned(data, progress);
  if (!mine.length) return data;
  const units = { ...data.units };
  const abilities = { ...data.abilities };
  const gems = { ...data.gems };
  const percent = {}; // summed first, so the order of buying does not matter
  for (const u of mine) {
    for (const [stat, v] of Object.entries(u.stats ?? {})) (percent[u.who] ??= {})[stat] = (percent[u.who]?.[stat] ?? 0) + v;
    if (u.points) units[u.who] = { ...units[u.who], morePoints: (units[u.who].morePoints ?? 0) + u.points };
    if (u.slots) gems.slots += u.slots;
    if (!u.ability) continue;
    const a = { ...abilities[u.ability] };
    for (const [key, v] of Object.entries(u.add ?? {})) a[key] = Math.round((a[key] + v) * 100) / 100;
    for (const [key, v] of Object.entries(u.times ?? {})) a[key] = Math.round(a[key] * v);
    for (const [el, v] of Object.entries(u.needsLess ?? {})) a.needs = { ...a.needs, [el]: a.needs[el] - v };
    abilities[u.ability] = a;
  }
  for (const [key, stats] of Object.entries(percent)) {
    units[key] = { ...units[key] };
    for (const [stat, v] of Object.entries(stats)) units[key][stat] = Math.round(data.units[key][stat] * (1 + v / 100));
  }
  return { ...data, units, abilities, gems };
}
