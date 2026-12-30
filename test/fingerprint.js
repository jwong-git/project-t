// A short code for everything that happens in a run, to compare rules between versions.
import { createHash } from 'node:crypto';

const round = (v) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v);

// Call `see(battle)` after every turn, then read `code()`.
export function fingerprint() {
  const hash = createHash('sha256');
  return {
    see(battle) {
      const units = battle.units.map((u) => [u.x, u.y, u.hp, u.mp, u.ult, u.buff, u.counter].map(round));
      hash.update(JSON.stringify([battle.index, battle.turns, battle.activeId, round(battle.time), battle.cp, battle.result, units, battle.bubbles.map((b) => [b.kind, round(b.x), round(b.y)])]));
    },
    code: () => hash.digest('hex').slice(0, 16),
  };
}
