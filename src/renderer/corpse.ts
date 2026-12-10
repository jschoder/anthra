// The Corpse ([55], amending [40]): a unit the Player saw die shows fill 0 at once, waits, then rises,
// stretches up and dissolves into the air. Times are ms of sim time, from the prototype. Each Corpse varies
// a little, drawn from its UnitId.

import { keyedRng } from '../sim/rng';
import { HEADING_STEPS, type UnitId } from '../sim/unit';
import type { DrawnUnit } from './drawnUnit';

/** It waits this long from its death, ± 200 ms. */
export const CORPSE_WAIT_MS = 200;
/** Then it rises over this, ± 20 %, and is dropped. */
export const CORPSE_RISE_MS = 1600;
/** How high it rises, in cells, ± 25 %: `H·k²` at rise progress k. */
export const CORPSE_RISE_HEIGHT = 1.2;
/** How far it stretches up from its base, ± 25 %: `1 + S·k²` times its height at rise progress k. */
export const CORPSE_STRETCH = 3;
/** How far the wind drifts every Corpse, in cells, along WIND. */
const WIND_DRIFT = 0.25;
/** The wind's world direction, `normalise(1, 0, 0.35)`. */
const WIND = { x: 1 / Math.hypot(1, 0.35), z: 0.35 / Math.hypot(1, 0.35) };
/** How much the shell erodes top first rather than by noise alone, 0 to 1. */
export const CORPSE_ERODE_ORDER = 0.45;
/** The erosion noise's scale, per mesh unit. */
export const CORPSE_NOISE_SCALE = 2.2;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** A Corpse's own values ([55]), each uniform: it varies a little from every other. */
export interface CorpseVariation {
  /** In [−1, 1]: its rise duration, wait, rise height, stretch, spin and lean. */
  readonly durR: number;
  readonly waitR: number;
  readonly hR: number;
  readonly stR: number;
  readonly spin: number;
  readonly tiltR: number;
  /** In [0, 2π): the direction of its own drift, and the phase of its sway. */
  readonly driftA: number;
  readonly swayP: number;
  /** In [0, 1): how far it drifts, and its noise seed. */
  readonly driftR: number;
  readonly seed: number;
  /** In [1, 2.5): how often it sways over its rise. */
  readonly swayF: number;
  /** In [0.3, 1): how far it sways. */
  readonly swayR: number;
}

/** The Renderer's own key for Corpse draws, after decision 55. They never reach the sim, so they need no RngPhase. */
const CORPSE_KEY = 55;

/** The values of the Corpse of unit `id`: drawn from its UnitId alone, so that a replay shows the same Corpse ([55]). */
export function corpseVariation(id: UnitId): CorpseVariation {
  const draw = keyedRng(CORPSE_KEY, id);
  /** Draw `n`, uniform in [lo, hi). */
  const uniform = (n: number, lo: number, hi: number) => lo + ((hi - lo) * draw(n)) / 2 ** 32;
  return {
    durR: uniform(0, -1, 1),
    waitR: uniform(1, -1, 1),
    hR: uniform(2, -1, 1),
    stR: uniform(3, -1, 1),
    spin: uniform(4, -1, 1),
    tiltR: uniform(5, -1, 1),
    driftA: uniform(6, 0, 2 * Math.PI),
    swayP: uniform(7, 0, 2 * Math.PI),
    driftR: uniform(8, 0, 1),
    seed: uniform(9, 0, 1),
    swayF: uniform(10, 1, 2.5),
    swayR: uniform(11, 0.3, 1),
  };
}

/** How far through its rise the Corpse with `variation` is at `age` ms after its death, k in [0, 1], or null once it is dropped. */
export function riseAt(variation: CorpseVariation, age: number): number | null {
  const wait = Math.max(0, CORPSE_WAIT_MS + 200 * variation.waitR);
  const rise = CORPSE_RISE_MS * (1 + 0.2 * variation.durR);
  return age >= wait + rise ? null : clamp01((age - wait) / rise);
}

/**
 * `unit`'s Corpse at rise progress `k`, `unit` as it died: its place, hop Y and Heading. It rises `H·k²` from its hop,
 * drifts with the wind and its own drift, sways across that, spins, leans and stretches up from its base.
 */
export function corpseAt(unit: DrawnUnit, variation: CorpseVariation, k: number): DrawnUnit {
  const { hR, stR, spin, tiltR, driftA, swayP, driftR, seed, swayF, swayR } = variation;
  const e = k * k;
  const drift = 0.45 * driftR;
  const sway = 0.08 * swayR * Math.sin(2 * Math.PI * swayF * k + swayP) * k;
  const [c, s] = [Math.cos(driftA), Math.sin(driftA)];
  return {
    ...unit,
    x: unit.x + (c * drift + WIND.x * WIND_DRIFT) * e - s * sway,
    y: unit.y + CORPSE_RISE_HEIGHT * (1 + 0.25 * hR) * e,
    z: unit.z + (s * drift + WIND.z * WIND_DRIFT) * e + c * sway,
    heading: unit.heading + (spin * HEADING_STEPS * k) / 4,
    lean: 0.2 * tiltR * k,
    stretch: 1 + CORPSE_STRETCH * (1 + 0.25 * stR) * e,
    rise: k,
    seed,
  };
}
