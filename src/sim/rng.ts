import { createHasher } from './hash';

/** Each use of randomness has its own phase key, so no two uses share a draw. */
export enum RngPhase {
  Traits = 1,
  Behaviour = 2,
  Recruitment = 3,
}

/** A uint32 draw keyed by integers, e.g. (seed, phase, UnitId, n): counter-based, so no draw depends on any other ([22]). */
export function keyedDraw(...key: number[]): number {
  const hasher = createHasher();
  for (const k of key) hasher.int(k);
  return hasher.digest();
}

/** Draw `n` (a safe integer) of one keyed stream: a uint32, the same every time `n` is asked for. */
export type KeyedRng = (n: number) => number;

/** The stream keyed by `key`: draw `n` is `keyedDraw(...key, n)`. */
export function keyedRng(...key: number[]): KeyedRng {
  return (n) => {
    if (!Number.isSafeInteger(n)) throw new Error(`rng: draw index must be a safe integer, got ${n}`);
    return keyedDraw(...key, n);
  };
}
