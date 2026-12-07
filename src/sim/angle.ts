import { roundHalfAwayFromZero } from './coords';
import { HEADING_STEPS, type Heading } from './unit';

/** A quarter turn: 90° in Heading steps (ADR 0006). */
export const QUARTER_TURN = HEADING_STEPS / 4;

/** A half turn: 180° in Heading steps. */
export const HALF_TURN = HEADING_STEPS / 2;

/** The fixed-point scale of the sine table: 1.0 = 2^16. A power of two, so dividing by it is exact. */
export const SIN_SCALE = 65536;

/**
 * `SINE[k]` = sin(k quarter-turn steps) · SIN_SCALE, rounded, for k = 0..QUARTER_TURN (ADR 0006). Built once from a
 * Taylor series in + − × ÷ only, which IEEE 754 rounds the same in every JS engine; SimCore never calls `Math.sin`.
 */
const SINE: readonly number[] = Array.from({ length: QUARTER_TURN + 1 }, (_, k) => {
  const x = (k * Math.PI) / (2 * QUARTER_TURN);
  let term = x;
  let sum = x;
  for (let n = 1; n < 12; n++) {
    term *= -(x * x) / (2 * n * (2 * n + 1));
    sum += term;
  }
  return Math.round(sum * SIN_SCALE);
});

/** sin(h) · SIN_SCALE, through the table, for any integer Heading (wrapped). Never −0. */
export function sin(h: Heading): number {
  const r = h & (QUARTER_TURN - 1);
  switch (Math.floor((h & (HEADING_STEPS - 1)) / QUARTER_TURN)) {
    case 0:
      return SINE[r]!;
    case 1:
      return SINE[QUARTER_TURN - r]!;
    case 2:
      return 0 - SINE[r]!;
    default:
      return 0 - SINE[QUARTER_TURN - r]!;
  }
}

/** cos(h) · SIN_SCALE, through the table. */
export function cos(h: Heading): number {
  return sin(h + QUARTER_TURN);
}

/** The shortest signed turn from `from` to `to`, in −HALF_TURN..HALF_TURN − 1 (ADR 0006). */
export function turnDelta(from: Heading, to: Heading): number {
  return ((to - from + HALF_TURN) & (HEADING_STEPS - 1)) - HALF_TURN;
}

/**
 * The Heading nearest the direction of (dx, dz), not both 0, through the table: folded into the first octant
 * (0 ≤ y ≤ x), searched there by cross product, then unfolded, so mirrored vectors give mirrored bearings.
 * Exact for every vector on a map (products stay far below 2^53).
 */
export function bearing(dx: number, dz: number): Heading {
  const steep = Math.abs(dz) > Math.abs(dx);
  const x = steep ? Math.abs(dz) : Math.abs(dx);
  const y = steep ? Math.abs(dx) : Math.abs(dz);
  // `cross(k)` = |v|·sin(angle(v) − k)·SIN_SCALE: ≥ 0 iff step k is at or below the vector's angle.
  const cross = (k: number) => SINE[QUARTER_TURN - k]! * y - SINE[k]! * x;
  let low = 0;
  let high = QUARTER_TURN / 2;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (cross(mid) >= 0) low = mid;
    else high = mid - 1;
  }
  const k = low < QUARTER_TURN / 2 && -cross(low + 1) < cross(low) ? low + 1 : low;
  const octant = steep ? QUARTER_TURN - k : k;
  const half = dx < 0 ? HALF_TURN - octant : octant;
  return (dz < 0 ? -half : half) & (HEADING_STEPS - 1);
}

/** One step of `speed` sub-units along `heading`: each component rounded half away from zero ([19]). */
export function displacement(speed: number, heading: Heading): { dx: number; dz: number } {
  return {
    dx: roundHalfAwayFromZero((speed * cos(heading)) / SIN_SCALE),
    dz: roundHalfAwayFromZero((speed * sin(heading)) / SIN_SCALE),
  };
}
