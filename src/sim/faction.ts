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

/**
 * A Faction's Terrain memory ([26]): the last-seen height of each Explored cell, Cell (i, j) at index `i * depth + j`
 * as in a PackedGrid. A type distinct from Grid, so the live Grid can't stand in for it.
 */
export interface TerrainMemory {
  /** The last-seen height of each Explored cell; 0, and meaningless, elsewhere. */
  readonly heights: Uint8Array;
  /** 1 for each Explored cell, else 0. */
  readonly explored: Uint8Array;
}

/** A Faction's state ([23]). Flags arrive with ticket 17. */
export interface Faction {
  readonly id: FactionId;
  tech: unknown;
  doctrine: unknown;
  readonly terrainMemory: TerrainMemory;
}
