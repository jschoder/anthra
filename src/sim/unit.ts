import type { FactionId } from './config';
import type { Position } from './coords';
import type { Traits } from './traits';

/** Assigned at Spawn from 1 up, never reused. */
export type UnitId = number;

/** Monotonic per Match, never reused (ticket 17). */
export type FlagId = number;

/** Binary angles per full turn (ADR 0006). */
export const HEADING_STEPS = 4096;

/** A binary angle 0..HEADING_STEPS − 1: 0 = +X, increasing toward +Z. */
export type Heading = number;

/** A UnitType's own mutable record. Plain data under the value rule ([18]). */
export type UnitState = { readonly [field: string]: unknown };

/** A unit: plain serialisable data ([18]). Movement fields arrive with tickets 08 and 14. */
export interface Unit {
  readonly id: UnitId;
  /** Changes only by Morph. */
  typeId: string;
  /** Changes only by Conversion. */
  factionId: FactionId;
  position: Position;
  health: number;
  heading: Heading;
  readonly traits: Traits;
  flagAssignment: FlagId | null;
  state: UnitState;
}

/** SimCore's unit container: one Map, so insertion order is ascending UnitId, which is processing order ([30]). */
export interface Units {
  readonly byId: ReadonlyMap<UnitId, Unit>;
  /** The highest UnitId ever assigned (0 before the first), so ids above it name no unit, past or present. */
  readonly lastId: UnitId;
  /** Throws unless `unit.id` is greater than every id inserted before. */
  insert(unit: Unit): void;
}

export function createUnits(): Units {
  const byId = new Map<UnitId, Unit>();
  let lastId: UnitId = 0;
  return {
    byId,
    get lastId() {
      return lastId;
    },
    insert(unit) {
      if (!(unit.id > lastId)) throw new Error(`units: UnitId ${unit.id} must be greater than the last inserted id ${lastId}`);
      lastId = unit.id;
      byId.set(unit.id, unit);
    },
  };
}
