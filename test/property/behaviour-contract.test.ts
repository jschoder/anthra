import { fc, test } from '@fast-check/vitest';
import { describe, expect } from 'vitest';
import { gameRegistries } from '../../src/game/registries';
import { validateResult } from '../../src/sim/behaviour';
import { onMap } from '../../src/sim/grid';
import { HEADING_STEPS } from '../../src/sim/unit';
import type { UnitTypeRegistry } from '../../src/sim/unitType';
import { deepFreeze } from '../fixtures/freeze';
import { fixtureRegistry } from '../fixtures/registry';
import { behaviourInputs, world } from '../fixtures/world';

/**
 * A random fixture world for `registry` holding at least one unit of `typeId`: a Grid up to 6×6 with random
 * walls, up to 3 player factions, units of the registry's types at distinct walkable cell centres, a seed and a Tick.
 */
const worldOf = (registry: UnitTypeRegistry, typeId: string) =>
  fc
    .record({ width: fc.integer({ min: 1, max: 6 }), depth: fc.integer({ min: 1, max: 6 }) })
    .chain(({ width, depth }) =>
      fc.record({
        width: fc.constant(width),
        depth: fc.constant(depth),
        walls: fc.array(fc.boolean(), { minLength: width * depth, maxLength: width * depth }),
        playerFactions: fc.integer({ min: 0, max: 3 }),
        placements: fc.uniqueArray(
          fc.record({
            cell: fc.integer({ min: 0, max: width * depth - 1 }),
            typeId: fc.constantFrom(...Object.keys(registry)),
            faction: fc.nat(3),
            heading: fc.integer({ min: 0, max: HEADING_STEPS - 1 }),
          }),
          { selector: (p) => p.cell, minLength: 1, maxLength: width * depth },
        ),
        subject: fc.nat(),
        seed: fc.integer({ min: 0, max: 0xffff_ffff }),
        tick: fc.integer({ min: 1, max: 1_000_000 }),
      }),
    )
    .map(({ width, depth, walls, playerFactions, placements, subject, seed, tick }) => {
      const subjectCell = placements[subject % placements.length]!.cell;
      const placed = placements.filter((p) => p.cell === subjectCell || !walls[p.cell]);
      const rows = Array.from({ length: width }, (_, i) =>
        Array.from({ length: depth }, (_, j) => (walls[i * depth + j] && i * depth + j !== subjectCell ? '#' : '.')).join(''),
      );
      const units = placed.map((p) => ({
        typeId: p.cell === subjectCell ? typeId : p.typeId,
        factionId: p.faction % (playerFactions + 1),
        position: { x: 1000 * Math.floor(p.cell / depth) + 500, z: 1000 * (p.cell % depth) + 500 },
        heading: p.heading,
      }));
      return { rows, playerFactions, units, subjectId: placed.findIndex((p) => p.cell === subjectCell) + 1, seed, tick };
    });

const everyType = [
  ...Object.keys(gameRegistries.unitTypes).map((typeId) => ['game', typeId, gameRegistries.unitTypes] as const),
  ...Object.keys(fixtureRegistry).map((typeId) => ['fixture', typeId, fixtureRegistry] as const),
];

describe.each(everyType)('T33.2 Behaviour contract suite: %s UnitType %s', (_, typeId, registry) => {
  test.prop([worldOf(registry, typeId)])(
    "on deep-frozen inputs, update doesn't throw or change them, the same input gives a deep-equal result, and the result is well-formed",
    ({ rows, playerFactions, units, subjectId, seed, tick }) => {
      const state = world(registry, rows, playerFactions, units, seed);
      const type = registry[typeId]!;
      const { unit, view } = behaviourInputs(registry, state, subjectId, tick);
      expect(unit.typeId).toBe(typeId);
      const { rng: _, ...data } = view;
      const before = structuredClone(data);
      deepFreeze(view);

      const result = type.behavior.update(unit, view);
      expect(type.behavior.update(unit, view)).toEqual(result);
      expect(data).toEqual(before);
      validateResult(result, { registry, type, bounds: state.grid, lastUnitId: state.units.lastId });
      if (result.moveIntent) expect(onMap(state.grid, result.moveIntent.target)).toBe(true);
    },
  );
});
