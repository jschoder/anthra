import type { Registries } from '../../src/harness/run';
import type { Behaviour } from '../../src/sim/behaviour';
import { type Cell, cell } from '../../src/sim/coords';
import { MAX_STEP } from '../../src/sim/movement';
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
  /** Scripted: goes to Cell (0, 0) once. */
  Mover = 'Mover',
}

/** A fixture Behaviour: `fixtureType` fills in a left-out `considerFlag` with one that declines every Flag. */
export type FixtureBehaviour = Pick<Behaviour, 'update'> & Partial<Behaviour>;

/** Wants nothing, ever, and declines every Flag. */
const inert: Behaviour = { update: () => ({}), considerFlag: () => false };

/** `count` goes up by one each Tick; `seen` is the sum of the `count`s of the own units in the view, its own included. */
const counter: FixtureBehaviour = {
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

/**
 * Scripted: wants `target`, asking for it while it holds neither an intent nor an outcome, so it asks once
 * and stops asking after Arrived.
 */
export const mover = (target: Cell): FixtureBehaviour => ({
  update: (unit) =>
    unit.moveIntent === null && unit.moveOutcome === null
      ? { moveIntent: { target, style: { fogCost: 1, dangerCost: 0, crowdCost: 0 } } }
      : {},
});

/** Keeps draws 0, 1 and 2 of its rng. */
const roller: FixtureBehaviour = { update: (_, view) => ({ state: { rolls: [view.rng(0), view.rng(1), view.rng(2)] } }) };

/**
 * A fixture UnitType, inert like `Blocker` unless `fields` say otherwise: radius 250, weight 20, max speed
 * MAX_STEP, sight 0, max health 100, empty UnitState and Doctrine, full trait ranges, a Behaviour that wants nothing
 * and declines every Flag.
 */
export function fixtureType(
  id: string,
  { behavior, ...fields }: Partial<Omit<UnitType, 'id' | 'behavior'>> & { behavior?: FixtureBehaviour } = {},
): UnitType {
  return {
    id,
    collisionRadius: 250,
    weight: 20,
    maxSpeed: () => MAX_STEP,
    sightRange: () => 0,
    maxHealth: () => 100,
    initialState: () => ({}),
    defaultDoctrine: () => ({}),
    traitRanges: FULL_TRAIT_RANGES,
    ...fields,
    behavior: { ...inert, ...behavior },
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
  [FixtureUnitTypeId.Mover]: fixtureType(FixtureUnitTypeId.Mover, { behavior: mover(cell(0, 0)) }),
};

/** The largest sight in `eyeRegistry`. */
export const MAX_EYE_SIGHT = 6;

/** Fixture types `Eye0`..`Eye<MAX_EYE_SIGHT>`: inert like `Blocker`, each seeing that many cells. */
export const eyeRegistry: UnitTypeRegistry = Object.fromEntries(
  Array.from({ length: MAX_EYE_SIGHT + 1 }, (_, r) => [`Eye${r}`, fixtureType(`Eye${r}`, { sightRange: () => r })]),
);

/** The fixture registries. The test CLI entry adds the fixture Recorders, which need Node (browser tests import this). */
export const fixtureRegistries: Registries = { unitTypes: fixtureRegistry, aiPlayers: fixtureAiPlayers, recorders: {} };
