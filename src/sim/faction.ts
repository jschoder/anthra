import type { FactionId } from './config';
import type { Flag } from './flags';

/**
 * Provisional: the Tech state a faction starts with when its Level sets none. Its contents arrive
 * with Map ticket 53; until then Tech state is opaque plain data.
 */
export const BASELINE_TECH = Object.freeze({});

/**
 * A faction's standing parameters for one UnitType ([22]): plain data under the value rule ([18]), with the
 * top-level fields its type's `defaultDoctrine()` declares. The parameter sets are provisional until Map ticket 54.
 */
export type Doctrine = { readonly [param: string]: unknown };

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

/** A Faction's state ([23]). */
export interface Faction {
  readonly id: FactionId;
  /** Opaque plain data under the value rule ([18]); its contents are provisional until Map ticket 53. */
  tech: unknown;
  /** One Doctrine per UnitTypeId of the Match's registry. */
  readonly doctrine: Record<string, Doctrine>;
  /** Its live Flags, in ascending FlagId; always empty for Neutral ([23]). */
  flags: Flag[];
  readonly terrainMemory: TerrainMemory;
}
