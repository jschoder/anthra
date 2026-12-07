import { describe, expect, test } from 'vitest';
import { TRAIT_MAX, rollTrait } from '../../src/sim/traits';

describe('trait roll', () => {
  test('T42.1 fixed draws give min + floor((max − min) · (d1 + d2 + d3) / 3000)', () => {
    expect(rollTrait({ min: 100, max: 400 }, [0, 0, 0])).toBe(100);
    expect(rollTrait({ min: 100, max: 400 }, [TRAIT_MAX, TRAIT_MAX, TRAIT_MAX])).toBe(400);
    // 300 · 1500 / 3000 = 150; 300 · 1001 / 3000 = 100.1 → 100; 7 · 2999 / 3000 = 6.99… → 6.
    expect(rollTrait({ min: 100, max: 400 }, [500, 500, 500])).toBe(250);
    expect(rollTrait({ min: 100, max: 400 }, [1, 0, 1000])).toBe(200);
    expect(rollTrait({ min: 0, max: 7 }, [999, 1000, 1000])).toBe(6);
  });

  test('T42.1 min = max always gives that value', () => {
    for (const draws of [[0, 0, 0], [1000, 1000, 1000], [3, 777, 512]] as const) {
      expect(rollTrait({ min: 640, max: 640 }, draws)).toBe(640);
    }
  });
});
