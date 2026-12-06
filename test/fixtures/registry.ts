import type { Registries } from '../../src/harness/run';
import type { UnitTypeRegistry } from '../../src/sim/unitType';
import { fixtureAiPlayers } from './aiPlayers';

/** Fixture UnitType registry ([ADR 0013]). Test-only types arrive with units (ticket 05). */
export const fixtureRegistry: UnitTypeRegistry = {};

/** What the test CLI entry passes to `runCli`. */
export const fixtureRegistries: Registries = { unitTypes: fixtureRegistry, aiPlayers: fixtureAiPlayers };
