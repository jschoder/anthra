import { describe, expect, test } from 'vitest';
import { type CorpseVariation, corpseVariation } from '../../src/renderer/corpse';

const IDS = Array.from({ length: 500 }, (_, k) => k + 1);
const TURN = 2 * Math.PI;
/** Each per-Corpse value's range, from engine ticket 28. */
const RANGES: Record<keyof CorpseVariation, readonly [number, number]> = {
  durR: [-1, 1],
  waitR: [-1, 1],
  hR: [-1, 1],
  stR: [-1, 1],
  spin: [-1, 1],
  tiltR: [-1, 1],
  driftA: [0, TURN],
  swayP: [0, TURN],
  driftR: [0, 1],
  seed: [0, 1],
  swayF: [1, 2.5],
  swayR: [0.3, 1],
};

describe('Corpse variation', () => {
  test("T55.2 a Corpse's per-unit values depend only on its UnitId: the same UnitId gives the same values, and over UnitIds they are not all equal", () => {
    const first = IDS.map((id) => corpseVariation(id));
    // Asked again, in the other order: nothing but the UnitId goes in.
    expect([...IDS].reverse().map((id) => corpseVariation(id)).reverse()).toEqual(first);
    expect(Object.keys(first[0]!).sort()).toEqual(Object.keys(RANGES).sort());
    for (const [name, [lo, hi]] of Object.entries(RANGES)) {
      const values = first.map((v) => v[name as keyof CorpseVariation]);
      expect(values.filter((x) => !(x >= lo && x <= hi)), `${name} outside [${lo}, ${hi}]`).toEqual([]);
      // Spread over the whole range, not all equal.
      expect(Math.min(...values), `${name} reaches low`).toBeLessThan(lo + 0.05 * (hi - lo));
      expect(Math.max(...values), `${name} reaches high`).toBeGreaterThan(hi - 0.05 * (hi - lo));
    }
  });
});
