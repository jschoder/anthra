/**
 * Movement constants (ADR 0007, 0008). Values are tuning: the load asserts below are the contract.
 * Movement itself arrives with ticket 08.
 */

/** The global cap on any unit's step, in sub-units per Tick (ADR 0008). */
export const MAX_STEP = 150;

/** How far an anticipation probe looks along Heading, in sub-units; at most MAX_STEP (ADR 0008). */
export const PROBE_STEP = MAX_STEP;

/** `accel = max(1, ACCEL_K / weight)`, in sub-units per Tick² ([19]). */
export const ACCEL_K = 250;

/** The margin (> 1) by which one `accel` step must fit in a 1-wide gap's slack ([34]). */
export const ALIGN_SAFETY = 2;

/** A UnitType's acceleration, from its weight ([19]). */
export function accel(weight: number): number {
  return Math.max(1, Math.floor(ACCEL_K / weight));
}

/** A unit of this radius and weight can align within a 1-wide gap ([34]): `accel · ALIGN_SAFETY ≤ 500 − radius`. */
export function alignOk(radius: number, weight: number): boolean {
  return accel(weight) * ALIGN_SAFETY <= 500 - radius;
}

/** Throws unless the step caps rule out tunnelling for units of `minRadius` and up (ADR 0008, [21]). */
export function checkStepBounds(maxStep: number, probeStep: number, minRadius: number): void {
  if (!(maxStep + 1 < 2 * minRadius)) {
    throw new Error(`unitTypes: MAX_STEP + 1 (${maxStep + 1}) must be below twice the smallest collisionRadius (${minRadius})`);
  }
  if (!(probeStep <= maxStep)) throw new Error(`PROBE_STEP (${probeStep}) must not exceed MAX_STEP (${maxStep})`);
}
