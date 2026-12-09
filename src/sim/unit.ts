import type { MoveIntent } from './behaviour';
import type { FactionId } from './config';
import type { Cell, Position } from './coords';
import type { Traits } from './traits';

/** Assigned at Spawn from 1 up, never reused. */
export type UnitId = number;

/** Monotonic and global per Match, from 1 up, never reused ([23]). */
export type FlagId = number;

/** Binary angles per full turn (ADR 0006). */
export const HEADING_STEPS = 4096;

/** A binary angle 0..HEADING_STEPS − 1: 0 = +X, increasing toward +Z. */
export type Heading = number;

/** A UnitType's own mutable record. Plain data under the value rule ([18]). */
export type UnitState = { readonly [field: string]: unknown };

/** How a MoveIntent ended ([19]). Set by the engine; empty while an intent is active or after a cancel. */
export enum MoveOutcome {
  Arrived = 'Arrived',
  Unreachable = 'Unreachable',
}

/** A unit: plain serialisable data ([18]). */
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
  /** Set only by the unit's Behaviour, through its result; the engine clears it on arrival. */
  moveIntent: MoveIntent | null;
  moveOutcome: MoveOutcome | null;
  /** Sub-units per Tick, ≥ 0. */
  speed: number;
  /** Consecutive rejected steps ([19]). */
  blockedTicks: number;
  /** Waypoint Cells ([34]): the route's turning points, the last one the target; empty without an intent. */
  path: Cell[];
  /**
   * The Pathing phase re-plans `path` this Tick ([34]): set by a changed intent, by being stuck, by Conversion and by
   * Morph.
   */
  repathPending: boolean;
}

/** SimCore's unit container: one Map, so insertion order is ascending UnitId, which is processing order ([30]). */
export interface Units {
  readonly byId: ReadonlyMap<UnitId, Unit>;
  /** The highest UnitId ever assigned (0 before the first), so ids above it name no unit, past or present. */
  readonly lastId: UnitId;
  /** Throws unless `unit.id` is greater than every id inserted before. */
  insert(unit: Unit): void;
  /** Removes unit `id` ([18]). Its UnitId stays retired: `lastId` keeps it. */
  remove(id: UnitId): void;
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
    remove(id) {
      byId.delete(id);
    },
  };
}
