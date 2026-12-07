import type { Registries } from '../../src/harness/run';
import type { Behaviour } from '../../src/sim/behaviour';
import { TRAIT_MAX, TRAIT_NAMES, type TraitName, type TraitRange } from '../../src/sim/traits';
import type { UnitType, UnitTypeRegistry } from '../../src/sim/unitType';
import { fixtureAiPlayers } from './aiPlayers';

/** Fixture UnitType ids, separate from the game's `UnitTypeId` ([ADR 0013]). */
export enum FixtureUnitTypeId {
  /** Inert: never acts. */
  Blocker = 'Blocker',
  /** Scripted: counts its Ticks, and sums the counts of the own units it sees. */
  Counter = 'Counter',
  /** Scripted: keeps its first three Behaviour draws of the Tick. */
  Roller = 'Roller',
}

/** Wants nothing, ever. */
const inert: Behaviour = { update: () => ({}) };

/** `count` goes up by one each Tick; `seen` is the sum of the `count`s of the own units in the view, its own included. */
const counter: Behaviour = {
  update: (unit, view) => ({
    state: {
      count: (unit.state.count as number) + 1,
      seen: view.ownUnits.reduce((sum, u) => sum + ((u.state.count as number | undefined) ?? 0), 0),
    },
  }),
};

/** Every trait over its whole scale. */
export const FULL_TRAIT_RANGES = Object.fromEntries(TRAIT_NAMES.map((t) => [t, { min: 0, max: TRAIT_MAX }])) as Record<
  TraitName,
  TraitRange
>;

/** Keeps draws 0, 1 and 2 of its rng. */
const roller: Behaviour = { update: (_, view) => ({ state: { rolls: [view.rng(0), view.rng(1), view.rng(2)] } }) };

/**
 * A fixture UnitType, inert like `Blocker` unless `fields` say otherwise: radius 250, weight 20,
 * sight 0, max health 100, empty UnitState, full trait ranges, a Behaviour that wants nothing.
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
    behavior: inert,
    ...fields,
  };
}

/** Fixture UnitType registry ([ADR 0013]). */
export const fixtureRegistry: UnitTypeRegistry = {
  [FixtureUnitTypeId.Blocker]: fixtureType(FixtureUnitTypeId.Blocker),
  [FixtureUnitTypeId.Counter]: fixtureType(FixtureUnitTypeId.Counter, {
    initialState: () => ({ count: 0, seen: 0 }),
    behavior: counter,
  }),
  [FixtureUnitTypeId.Roller]: fixtureType(FixtureUnitTypeId.Roller, { initialState: () => ({ rolls: [] }), behavior: roller }),
};

/** What the test CLI entry passes to `runCli`. */
export const fixtureRegistries: Registries = { unitTypes: fixtureRegistry, aiPlayers: fixtureAiPlayers };
