import type { FactionId } from './config';

/**
 * Provisional: the Tech state a faction starts with when its Level sets none. Its contents arrive
 * with Map ticket 53; until then Tech state is opaque plain data.
 */
export const BASELINE_TECH = Object.freeze({});

/**
 * Provisional: the Doctrine a faction starts with when its Level sets none. Its per-UnitType shape
 * arrives with ticket 16 (Map ticket 54); until then Doctrine is opaque plain data.
 */
export const DEFAULT_DOCTRINE = Object.freeze({});

/** A Faction's state ([23]). Flags and Terrain memory arrive with tickets 17 and 11. */
export interface Faction {
  readonly id: FactionId;
  tech: unknown;
  doctrine: unknown;
}
