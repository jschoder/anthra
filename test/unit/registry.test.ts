import { describe, expect, test } from 'vitest';
import { gameRegistries } from '../../src/game/registries';
import { createMatch } from '../../src/sim/match';
import { ACCEL_K, ALIGN_SAFETY, MAX_STEP, PROBE_STEP, alignOk, checkStepBounds } from '../../src/sim/movement';
import { TRAIT_MAX } from '../../src/sim/traits';
import { MAX_RADIUS, type UnitType, type UnitTypeRegistry } from '../../src/sim/unitType';
import { FULL_TRAIT_RANGES, fixtureRegistry, fixtureType } from '../fixtures/registry';
import { level } from '../fixtures/world';

/** Loads a Match with `registry` and no units: registry asserts run at load whatever the Level places. */
const load = (registry: UnitTypeRegistry) => () => createMatch(registry, level(['.']), { factions: [] }, 0);
const withType = (fields: Partial<Omit<UnitType, 'id'>>) => load({ ...fixtureRegistry, T: fixtureType('T', fields) });

/** The spec's formulas ([19], [34]), from the engine's constants. */
const accelOf = (weight: number) => Math.max(1, Math.floor(ACCEL_K / weight));
const alignBound = (weight: number) => 500 - accelOf(weight) * ALIGN_SAFETY;
/** The smallest radius `MAX_STEP + 1 < 2 · r` allows. */
const smallestRadius = Math.floor((MAX_STEP + 1) / 2) + 1;
/** A weight heavy enough to pass alignment at every legal radius. */
const heavy = ACCEL_K;

describe('UnitType registry asserts at load', () => {
  test('the fixture registry loads', () => {
    expect(load(fixtureRegistry)).not.toThrow();
  });

  describe('T21.6 load fails when collisionRadius < 1 or > MAX_RADIUS', () => {
    for (const r of [0, -1, MAX_RADIUS + 1, 300.5]) {
      test(`radius ${r}`, () => {
        expect(withType({ collisionRadius: r, weight: heavy })).toThrow(/unitTypes\.T\.collisionRadius/);
      });
    }
    test('MAX_RADIUS loads', () => {
      expect(withType({ collisionRadius: MAX_RADIUS, weight: heavy })).not.toThrow();
    });
  });

  test('T21.6 load fails when MAX_STEP + 1 ≥ 2 · min(collisionRadius) over the whole registry', () => {
    expect(withType({ collisionRadius: smallestRadius - 1, weight: heavy })).toThrow(/MAX_STEP/);
    expect(withType({ collisionRadius: smallestRadius, weight: heavy })).not.toThrow();
  });

  test('T20.3 load fails when PROBE_STEP > MAX_STEP', () => {
    expect(() => checkStepBounds(MAX_STEP, MAX_STEP + 1, MAX_RADIUS)).toThrow(/PROBE_STEP/);
    expect(() => checkStepBounds(MAX_STEP, MAX_STEP, MAX_RADIUS)).not.toThrow();
    expect(() => checkStepBounds(MAX_STEP, PROBE_STEP, smallestRadius)).not.toThrow();
  });

  test('T34.4 load fails when a UnitType breaks accel · ALIGN_SAFETY ≤ 500 − collisionRadius, and passes exactly at the bound', () => {
    for (const weight of [1, 2, 3, 7, ACCEL_K - 1, ACCEL_K, 10 * ACCEL_K]) {
      expect(alignOk(alignBound(weight), weight), `weight ${weight} at the bound`).toBe(true);
      expect(alignOk(alignBound(weight) + 1, weight), `weight ${weight} past the bound`).toBe(false);
    }
    // A weight whose bound is a legal radius, so the registry assert alone decides.
    const weight = Array.from({ length: ACCEL_K }, (_, k) => k + 1).find(
      (w) => alignBound(w) >= smallestRadius && alignBound(w) <= MAX_RADIUS,
    )!;
    expect(withType({ collisionRadius: alignBound(weight), weight })).not.toThrow();
    expect(withType({ collisionRadius: alignBound(weight) + 1, weight })).toThrow(/unitTypes\.T.*ALIGN_SAFETY/);
  });

  test('T34.4 the game registry loads', () => {
    expect(load(gameRegistries.unitTypes)).not.toThrow();
  });

  describe('weight must be an integer ≥ 1', () => {
    for (const weight of [0, -3, 2.5]) {
      test(`weight ${weight}`, () => {
        expect(withType({ weight })).toThrow(/unitTypes\.T\.weight/);
      });
    }
  });

  test("a UnitType's id must be its registry key", () => {
    expect(load({ ...fixtureRegistry, T: fixtureType('U') })).toThrow(/unitTypes\.T\.id/);
  });

  test('a UnitType is a crown with crown: true, and crown is otherwise absent', () => {
    expect(withType({ crown: true })).not.toThrow();
    for (const crown of [false, 1, 'true', null]) {
      expect(withType({ crown: crown as true })).toThrow(/^unitTypes\.T\.crown: expected true or absent, got /);
    }
  });

  describe('T42.2 registry load throws for a bad traitRanges', () => {
    const { courage: _, ...missing } = FULL_TRAIT_RANGES;
    const cases: [string, unknown, RegExp][] = [
      ['a missing catalogue trait', missing, /unitTypes\.T\.traitRanges\.courage/],
      ['min > max', { ...FULL_TRAIT_RANGES, loyalty: { min: 600, max: 500 } }, /unitTypes\.T\.traitRanges\.loyalty\.max/],
      ['min below 0', { ...FULL_TRAIT_RANGES, charisma: { min: -1, max: 500 } }, /unitTypes\.T\.traitRanges\.charisma\.min/],
      ['max above TRAIT_MAX', { ...FULL_TRAIT_RANGES, sociability: { min: 0, max: TRAIT_MAX + 1 } }, /unitTypes\.T\.traitRanges\.sociability\.max/],
      ['a non-integer bound', { ...FULL_TRAIT_RANGES, courage: { min: 0.5, max: 500 } }, /unitTypes\.T\.traitRanges\.courage\.min/],
    ];
    for (const [name, traitRanges, message] of cases) {
      test(name, () => {
        expect(withType({ traitRanges: traitRanges as UnitType['traitRanges'] })).toThrow(message);
      });
    }
    test('min = max at either end of the scale loads', () => {
      expect(withType({ traitRanges: { ...FULL_TRAIT_RANGES, courage: { min: 0, max: 0 }, loyalty: { min: TRAIT_MAX, max: TRAIT_MAX } } })).not.toThrow();
    });
  });
});
