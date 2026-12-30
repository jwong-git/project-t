// Random run maps by the Planner (plan/full-game/map2.mjs). On every road the player can still change direction after picking it,
// stage 2 is longer and more complicated than stage 1, and nothing heals just because a battle ended.
// A map is { cols: [[kind, ...], ...], edges: [[column, from, to], ...] }, as in map.mjs.
const FIGHT = (k) => k === 'battle' || k === 'elite';
const pick = (a, r) => a[Math.floor(r() * a.length)];
export const STAGE = {
  1: { start: 'battle', lanes: [2, 3], mid: 4, links: [2, 3], fights: [2, 3], elites: 1, kinds: ['battle', 'battle', 'battle', 'elite', 'shop', 'shop', 'forge', 'event', 'event'] },
  2: { start: 'camp', lanes: [3, 3], mid: 6, links: [4, 6], fights: [3, 4], elites: 2, kinds: ['battle', 'battle', 'battle', 'elite', 'elite', 'shop', 'shop', 'forge', 'event', 'camp'] },
  3: { start: 'camp', lanes: [3, 4], mid: 6, links: [5, 7], fights: [3, 4], elites: 2, kinds: ['battle', 'battle', 'battle', 'elite', 'elite', 'shop', 'shop', 'forge', 'event', 'camp'] },
};
export function paths(m) {
  const out = [], walk = (c, i, p) => { const q = [...p, i]; if (c === m.cols.length - 1) return out.push(q); for (const [a, x, y] of m.edges) if (a === c && x === i) walk(c + 1, y, q); };
  m.cols[0].forEach((_, i) => walk(0, i, [])); return out;
}
const between = ([a, b], r) => a + Math.floor(r() * (b - a + 1));
function draft(stage, r) {
  const s = STAGE[stage], lanes = between(s.lanes, r), cols = [s.start === 'battle' ? ['battle'] : Array(lanes).fill('camp')], edges = [];
  for (let c = 0; c < s.mid; c++) cols.push(Array.from({ length: lanes }, () => pick(s.kinds, r)));
  cols.push(['boss']);
  for (let i = 0; i < lanes; i++) { edges.push([0, s.start === 'battle' ? 0 : i, i]); for (let c = 1; c < s.mid; c++) edges.push([c, i, i]); edges.push([s.mid, i, 0]); }
  const want = between(s.links, r), used = new Set();
  for (let t = 0; used.size < want && t < 60; t++) {
    const c = 1 + Math.floor(r() * (s.mid - 1)), i = Math.floor(r() * lanes), j = i + (r() < 0.5 ? 1 : -1);
    if (j < 0 || j >= lanes || used.has(`${c} ${i} ${j}`) || used.has(`${c} ${j} ${i}`)) continue; // links never cross
    used.add(`${c} ${i} ${j}`); edges.push([c, i, j]);
  }
  return { cols, edges };
}
// How many fairness rules a map breaks, 0 = fair.
export function faults(m, stage, ps = paths(m)) {
  const s = STAGE[stage], out = (c, i) => m.edges.filter(([a, x]) => a === c && x === i).length;
  let bad = m.cols.flat().includes('forge') ? 0 : 1, calm = 0, elite = 0;
  for (const p of ps) {
    const k = p.map((i, c) => m.cols[c][i]), n = (f) => k.filter(f).length, fights = n(FIGHT), e = n((x) => x === 'elite');
    if (e) elite = 1; else calm = 1;
    if (!p.some((i, c) => c > 0 && out(c, i) > 1)) bad += 100; // the road picked at the start can still be left
    bad += Math.max(0, s.fights[0] - fights) + Math.max(0, fights - s.fights[1]) + Math.max(0, e - s.elites);
    if (!k.slice(1).some((x) => x === 'shop' || x === 'camp')) bad++; // somewhere to recover on every road: shops sell HP and MP (Jerry, 30 Dec)
    if (!k.slice(1).some((x) => x === 'shop' || x === 'forge')) bad++;
    k.forEach((x, c) => {
      if (c && !FIGHT(x) && x === k[c - 1]) bad++; // no two of the same in a row, except battles
      if (stage > 1 && c > 2 && FIGHT(x) && FIGHT(k[c - 1]) && FIGHT(k[c - 2])) bad++; // from stage 2, no three fights in a row
    });
  }
  return bad + (calm ? 0 : 1) + (elite ? 0 : 1); // one road without an elite, one with
}
export const fair = (m, stage) => faults(m, stage) === 0;
// Draws the roads, then redraws single stops until no rule is broken. Starts over if it gets stuck.
export function makeMap(stage, r = Math.random) {
  for (let t = 1; ; t++) {
    const m = draft(stage, r), ps = paths(m); let bad = faults(m, stage, ps);
    if (bad >= 100) continue;
    for (let k = 0; bad && k < 400; k++) {
      const c = 1 + Math.floor(r() * STAGE[stage].mid), i = Math.floor(r() * m.cols[c].length), old = m.cols[c][i];
      m.cols[c][i] = pick(STAGE[stage].kinds, r);
      const now = faults(m, stage, ps);
      if (now <= bad) bad = now; else m.cols[c][i] = old;
    }
    if (!bad) { m.tries = t; return m; }
  }
}
