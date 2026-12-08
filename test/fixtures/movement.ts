import { HALF_TURN } from '../../src/sim/angle';
import type { Match } from '../../src/sim/match';
import { MAX_STEP, accel, alignOk, decel, turnRate } from '../../src/sim/movement';

/** The lightest weight a type of `radius` may have: below it, `accel` breaks the alignment bound ([34]). */
export function lightestWeight(radius: number): number {
  let weight = 1;
  while (!alignOk(radius, weight)) weight++;
  return weight;
}

/** The Match's first unit, as the Observer view shows it. */
export const firstUnit = (match: Match) => match.observerView().units[0]!;

/** Steps `match` until its first unit has a moveOutcome, for at most `limit` Ticks: the Ticks taken, or null. */
export function ticksToOutcome(match: Match, limit: number): number | null {
  for (let t = 1; t <= limit; t++) {
    match.step();
    if (firstUnit(match).moveOutcome !== null) return t;
  }
  return null;
}

/**
 * A generous Tick budget for arriving, from the engine's own formulas: twice the time to turn half round, speed up
 * to `cap`, brake from it, and cover `dist` sub-units at `cap`.
 */
export const arrivalBudget = (weight: number, cap: number, dist: number) =>
  2 * (Math.ceil(HALF_TURN / turnRate(weight)) + Math.ceil(cap / accel(weight)) + Math.ceil(cap / decel(weight)) + Math.ceil(dist / cap));

/** The smallest `collisionRadius` the step cap allows: `MAX_STEP + 1 < 2 · radius` (ADR 0008). */
export const SMALLEST_RADIUS = Math.floor((MAX_STEP + 1) / 2) + 1;
