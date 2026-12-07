import { createHasher } from './hash';

/** Each use of randomness has its own phase key, so no two uses share a draw. */
export enum RngPhase {
  Traits = 1,
}

/** A uint32 draw keyed by integers, e.g. (seed, phase, UnitId, n): counter-based, so no draw depends on any other ([22]). */
export function keyedDraw(...key: number[]): number {
  const hasher = createHasher();
  for (const k of key) hasher.int(k);
  return hasher.digest();
}
