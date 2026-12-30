// How an automatic player uses gems. 'plain': a beginner, who combines pairs and fills slots by simple taste.
// 'smart': tries many ways to fill the slots and keeps the best one it finds.
import { canCombine, combine, missing, placeGem, pointsOf, statsWith } from '../src/engine/gems.js';

const TASTE = {
  melee: { stats: { ATK: 3, HP: 1, SPD: 3, DEF: 1, RES: 0.6, MOV: 0.4, MAG: 0.2, MP: 0.2 }, els: ['P', 'L', 'T'] },
  tank: { stats: { ATK: 1.5, HP: 1.5, SPD: 2.5, DEF: 1.5, RES: 1, MOV: 0.5, MAG: 0.2, MP: 0.2 }, els: ['G', 'P', 'L'] },
  shouta: { stats: { MAG: 3, HP: 1.5, SPD: 3, DEF: 1.2, RES: 0.8, MOV: 0.4, MP: 1, ATK: 0 }, els: ['G', 'S', 'L'] },
  nana: { stats: { MAG: 3.5, HP: 1.5, SPD: 3, DEF: 1.2, RES: 0.8, MOV: 0.4, MP: 1, ATK: 0 }, els: ['S', 'P', 'L'] },
};
// Rough worth of each ability on top of the four that everyone has.
const WORTH = {
  bolt: { melee: 3, tank: 3, shouta: 14, nana: 12 },
  shelter: { melee: 5, tank: 12, shouta: 8, nana: 5 },
  quicken: { melee: 5, tank: 12, shouta: 10, nana: 4 },
  mend: { melee: 7, tank: 14, nana: 9 },
  blast_wave: { melee: 5, tank: 5, shouta: 8, nana: 9 },
  slow_field: { melee: 7, tank: 9, shouta: 9, nana: 8 },
  stagger: { melee: 13 }, drag_in: { tank: 9 }, field_kit: { shouta: 12 }, arc_bolt: { nana: 14 },
  star_fall: { melee: 5, tank: 5, shouta: 12 }, mend_circle: { melee: 7, tank: 12, shouta: 14, nana: 9 },
  standstill: { melee: 9, tank: 10, shouta: 13, nana: 12 }, nova: { melee: 7, tank: 7, shouta: 20, nana: 22 },
  riposte: { melee: 9 }, dash_cut: { melee: 14 }, swap: { shouta: 4 }, jolt: { shouta: 13 }, second_chance: { shouta: 12 },
  overload: { nana: 9 }, blink: { nana: 4 }, time_bomb: { nana: 15 }, taunt: { tank: 9 }, raise_wall: { tank: 6 }, guardian_light: { tank: 18 },
  thousand_cuts: { melee: 45 }, rewind: { shouta: 45 }, falling_sky: { nana: 45 }, fortress: { tank: 40 },
  mend_circle: { melee: 9, tank: 16, shouta: 16, nana: 12 }, star_fall: { melee: 5, tank: 5, shouta: 11 }, standstill: { melee: 6, tank: 8, shouta: 8, nana: 6 },
  nova: { melee: 8, tank: 8, shouta: 20, nana: 24 }, riposte: { melee: 9 }, dash_cut: { melee: 14 }, swap: { shouta: 3 }, jolt: { shouta: 13 }, second_chance: { shouta: 18 },
  overload: { nana: 10 }, blink: { nana: 4 }, time_bomb: { nana: 12 }, taunt: { tank: 10 }, raise_wall: { tank: 5 }, guardian_light: { tank: 14 },
};

function worth(data, key, slots) {
  const unit = data.units[key];
  const points = pointsOf(data, key, slots);
  const stats = statsWith(data, key, slots);
  let sum = 0;
  for (const [stat, w] of Object.entries(TASTE[key].stats)) sum += (w * 100 * (stats[stat] - unit[stat])) / unit[stat] / 3;
  for (const id of unit.gemAbilities) {
    const gap = missing(points, data.abilities[id].needs);
    if (!gap) sum += WORTH[id]?.[key] ?? 0;
  }
  return sum;
}

function emptySlots(party) {
  for (const h of party.heroes) h.slots.forEach((gem, i) => gem && placeGem(party, h.key, i));
}

// `merge: false`: gems are not combined here, because a run allows that only in a shop or a forge.
export function fillSlots(data, party, rng, style, { merge = true } = {}) {
  emptySlots(party);
  const room = party.heroes.length * data.gems.slots;
  // With more gems than slots, pairs are combined, the weakest first.
  const pair = () => {
    const bag = [...party.bag].sort((a, b) => a.level - b.level);
    for (const a of bag) for (const b of bag) if (canCombine(data, a, b)) return [a, b];
    return null;
  };
  for (let two = merge && pair(); two && party.bag.length > room; two = pair()) combine(data, party, two[0].id, two[1].id);
  const keys = party.heroes.map((h) => h.key);
  if (style === 'plain') {
    for (const gem of [...party.bag].sort((a, b) => b.level - a.level)) {
      const free = party.heroes.filter((h) => h.slots.includes(null));
      if (!free.length) break;
      const likes = (h) => TASTE[h.key].els.indexOf(gem.el);
      const hero = free.filter((h) => likes(h) >= 0).sort((a, b) => likes(a) - likes(b))[0] ?? rng.pick(free);
      placeGem(party, hero.key, hero.slots.indexOf(null), gem.id);
    }
    return;
  }
  // Swap things around as long as it helps, from several random starts.
  const { slots: size } = data.gems;
  let best = null;
  for (let start = 0; start < 6; start++) {
    const places = [...party.bag, ...Array(Math.max(0, room - party.bag.length)).fill(null)];
    for (let i = places.length - 1; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1));
      [places[i], places[j]] = [places[j], places[i]];
    }
    const of = (k) => (k < keys.length ? worth(data, keys[k], places.slice(k * size, k * size + size)) : 0);
    const owner = (i) => Math.min(keys.length, Math.floor(i / size));
    for (let tries = 0; tries < 900; tries++) {
      const [i, j] = [Math.floor(rng.next() * room), Math.floor(rng.next() * places.length)];
      const [a, b] = [owner(i), owner(j)];
      if (a === b) continue;
      const before = of(a) + of(b);
      [places[i], places[j]] = [places[j], places[i]];
      if (of(a) + of(b) < before) [places[i], places[j]] = [places[j], places[i]];
    }
    const total = keys.reduce((s, _, k) => s + of(k), 0);
    if (!best || total > best.total) best = { total, places: [...places] };
  }
  best.places.slice(0, room).forEach((gem, i) => gem && placeGem(party, keys[Math.floor(i / size)], i % size, gem.id));
}
