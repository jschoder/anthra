import { RngPhase, keyedDraw } from './rng';

/** The Trait catalogue ([42], ADR 0016): every unit carries every trait. */
export const TRAIT_NAMES = ['courage', 'sociability', 'loyalty', 'charisma'] as const;

export type TraitName = (typeof TRAIT_NAMES)[number];

/** The highest trait value and the highest single draw; traits are integers 0..TRAIT_MAX. */
export const TRAIT_MAX = 1000;

/** A unit's Traits: fixed for life, read only by Behaviours. */
export type Traits = Readonly<Record<TraitName, number>>;

/** Where a UnitType rolls one trait: integers, 0 ≤ min ≤ max ≤ TRAIT_MAX. */
export interface TraitRange {
  readonly min: number;
  readonly max: number;
}

/** A UnitType's roll range for every trait. */
export type TraitRanges = Readonly<Record<TraitName, TraitRange>>;

/** One trait from three draws in 0..TRAIT_MAX: a bell curve over the range ([42], D&D's 3d6). */
export function rollTrait({ min, max }: TraitRange, [d1, d2, d3]: readonly [number, number, number]): number {
  return min + Math.floor(((max - min) * (d1 + d2 + d3)) / (3 * TRAIT_MAX));
}

/** A new unit's Traits, drawn by (seed, UnitId) only ([42]): no other unit's draws can change them. */
export function rollTraits(ranges: TraitRanges, seed: number, unitId: number): Traits {
  const draw = (n: number) => keyedDraw(seed, RngPhase.Traits, unitId, n) % (TRAIT_MAX + 1);
  return Object.fromEntries(
    TRAIT_NAMES.map((name, k) => [name, rollTrait(ranges[name], [draw(3 * k), draw(3 * k + 1), draw(3 * k + 2)])]),
  ) as Traits;
}
