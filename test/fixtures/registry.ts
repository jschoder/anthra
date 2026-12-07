import type { Registries } from '../../src/harness/run';
import { TRAIT_MAX, TRAIT_NAMES, type TraitName, type TraitRange } from '../../src/sim/traits';
import type { UnitType, UnitTypeRegistry } from '../../src/sim/unitType';
import { fixtureAiPlayers } from './aiPlayers';

/** Fixture UnitType ids, separate from the game's `UnitTypeId` ([ADR 0013]). */
export enum FixtureUnitTypeId {
  /** Inert: never acts. */
  Blocker = 'Blocker',
}

/** Every trait over its whole scale. */
export const FULL_TRAIT_RANGES = Object.fromEntries(TRAIT_NAMES.map((t) => [t, { min: 0, max: TRAIT_MAX }])) as Record<
  TraitName,
  TraitRange
>;

/**
 * A fixture UnitType, inert like `Blocker` unless `fields` say otherwise: radius 250, weight 20,
 * sight 0, max health 100, empty UnitState, full trait ranges.
 */
export function fixtureType(id: string, fields: Partial<Omit<UnitType, 'id'>> = {}): UnitType {
  return {
    id,
    collisionRadius: 250,
    weight: 20,
    sightRange: () => 0,
    maxHealth: () => 100,
    initialState: () => ({}),
    traitRanges: FULL_TRAIT_RANGES,
    ...fields,
  };
}

/** Fixture UnitType registry ([ADR 0013]). */
export const fixtureRegistry: UnitTypeRegistry = {
  [FixtureUnitTypeId.Blocker]: fixtureType(FixtureUnitTypeId.Blocker),
};

/** What the test CLI entry passes to `runCli`. */
export const fixtureRegistries: Registries = { unitTypes: fixtureRegistry, aiPlayers: fixtureAiPlayers };
