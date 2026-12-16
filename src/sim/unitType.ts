import type { Behaviour } from './behaviour';
import type { FactionId } from './config';
import type { Doctrine, Faction } from './faction';
import { MAX_STEP, PROBE_STEP, alignOk, checkStepBounds } from './movement';
import { TRAIT_MAX, TRAIT_NAMES, type TraitRanges } from './traits';
import type { Unit, UnitState } from './unit';

/** The largest `collisionRadius`, in sub-units: 90 % of a cell ([34]). */
export const MAX_RADIUS = 450;

/** A UnitType (SimCore): code-defined and immutable; a Unit never overrides its constants ([17]). */
export interface UnitType {
  readonly id: string;
  /** Sub-units, 1..MAX_RADIUS. */
  readonly collisionRadius: number;
  /** An integer ≥ 1. Accel, decel, turnRate and stopTurnAngle derive from it as `K / weight` (ADR 0007). */
  readonly weight: number;
  /** Sub-units per Tick, an integer ≥ 0 (0 = immobile): pure, derived, never stored ([19]). Capped at MAX_STEP. */
  maxSpeed(unit: Unit, faction: Faction): number;
  /** Whole cells ≥ 0. */
  sightRange(unit: Unit, faction: Faction): number;
  /** Shared by every unit of the type, and stateless ([22]). */
  readonly behavior: Behaviour;
  /** Pure in the faction's Tech state (ADR 0005). */
  maxHealth(faction: Faction): number;
  /** The UnitState a new unit starts with. */
  initialState(): UnitState;
  /** The Doctrine a faction starts with for this type, which declares its shape: these top-level fields ([22]). */
  defaultDoctrine(): Doctrine;
  /** Where Spawn rolls each trait (ADR 0016). */
  readonly traitRanges: TraitRanges;
  /** Makes the type a Crown: the one unit per player faction that its Player moves ([59]). Absent means not a crown. */
  readonly crown?: true;
}

/** Keyed by a string-valued `UnitTypeId` enum per registry. Injected into `createMatch`, never imported by SimCore (ADR 0013). */
export type UnitTypeRegistry = Readonly<Record<string, UnitType>>;

/** Crowns are in play when the registry has a crown type ([59]). Without one, no crown rule applies. */
export function crownsInPlay(registry: UnitTypeRegistry): boolean {
  return Object.values(registry).some((type) => type.crown === true);
}

/** `factionId`'s crown among `units`, or undefined if it has no living one ([59]). */
export function crownOf<U extends Pick<Unit, 'typeId' | 'factionId'>>(registry: UnitTypeRegistry, units: Iterable<U>, factionId: FactionId): U | undefined {
  for (const unit of units) if (unit.factionId === factionId && registry[unit.typeId]!.crown) return unit;
  return undefined;
}

/** Whether `factionId` has fallen among `units`: crowns are in play and it has no living crown, so no Player inputs ([59]). */
export function fallen(registry: UnitTypeRegistry, units: Iterable<Pick<Unit, 'typeId' | 'factionId'>>, factionId: FactionId): boolean {
  return crownsInPlay(registry) && !crownOf(registry, units, factionId);
}

/** Throws unless every UnitType keeps within the engine's bounds ([17], [20], [21], [34], [42], [59]). */
export function validateRegistry(registry: UnitTypeRegistry): void {
  const types = Object.entries(registry);
  for (const [key, type] of types) {
    const path = `unitTypes.${key}`;
    if (type.id !== key) fail(`${path}.id`, JSON.stringify(key), type.id);
    integerIn(type.collisionRadius, `${path}.collisionRadius`, 1, MAX_RADIUS);
    integerIn(type.weight, `${path}.weight`, 1, Number.MAX_SAFE_INTEGER);
    if (!alignOk(type.collisionRadius, type.weight)) {
      fail(path, `accel · ALIGN_SAFETY ≤ 500 − collisionRadius at weight ${type.weight}`, type.collisionRadius);
    }
    for (const name of TRAIT_NAMES) {
      const range = type.traitRanges[name];
      if (range === undefined) fail(`${path}.traitRanges.${name}`, 'a range', range);
      integerIn(range.min, `${path}.traitRanges.${name}.min`, 0, TRAIT_MAX);
      integerIn(range.max, `${path}.traitRanges.${name}.max`, range.min, TRAIT_MAX);
    }
    if (type.crown !== undefined && type.crown !== true) fail(`${path}.crown`, 'true or absent', type.crown);
  }
  checkStepBounds(MAX_STEP, PROBE_STEP, Math.min(...types.map(([, type]) => type.collisionRadius)));
}

function fail(path: string, expected: string, value: unknown): never {
  throw new Error(`${path}: expected ${expected}, got ${JSON.stringify(value)}`);
}

function integerIn(value: number, path: string, min: number, max: number): void {
  if (!Number.isSafeInteger(value) || value < min || value > max) fail(path, `an integer in ${min}..${max}`, value);
}
