import { describe, expect, test } from 'vitest';
import { createMatch } from '../../src/sim/match';
import type { UnitTypeRegistry } from '../../src/sim/unitType';
import { FixtureUnitTypeId, fixtureRegistry, fixtureType } from '../fixtures/registry';
import { level } from '../fixtures/world';

const noFactions = { factions: [] };
const at = (x: number, z: number, typeId: string = FixtureUnitTypeId.Blocker) => ({ typeId, factionId: 0, position: { x, z } });
const load = (registry: UnitTypeRegistry, rows: string[], units: unknown[]) => () =>
  createMatch(registry, level(rows, 0, units), noFactions, 0);

describe('loading units into a Match', () => {
  test('T33.3 createMatch throws when the level places a UnitTypeId the passed registry does not contain', () => {
    expect(load(fixtureRegistry, ['..'], [at(500, 500), at(500, 1500, 'Tank')])).toThrow(/level\.units\[1\]\.typeId.*"Tank"/);
    // Only the registry's own keys are UnitTypeIds.
    expect(load(fixtureRegistry, ['.'], [at(500, 500, 'toString')])).toThrow(/level\.units\[0\]\.typeId/);
  });

  const r = fixtureRegistry[FixtureUnitTypeId.Blocker]!.collisionRadius;

  test('T20.2 level load throws on overlapping placements; touching placements load', () => {
    const rows = ['....', '....'];
    expect(load(fixtureRegistry, rows, [at(500, 500), at(500, 500 + 2 * r)])).not.toThrow();
    expect(load(fixtureRegistry, rows, [at(500, 500), at(500, 500 + 2 * r - 1)])).toThrow(/level\.units\[1\]: overlaps level\.units\[0\]/);
    // Every earlier unit is checked, not just the one before.
    expect(load(fixtureRegistry, rows, [at(500, 500), at(1500, 3500), at(500 + 2 * r - 1, 500)])).toThrow(
      /level\.units\[2\]: overlaps level\.units\[0\]/,
    );
    // Radii of different types add up.
    const registry = { ...fixtureRegistry, Big: fixtureType('Big', { collisionRadius: r + 100 }) };
    expect(load(registry, rows, [at(500, 600, 'Big'), at(500, 600 + 2 * r + 100)])).not.toThrow();
    expect(load(registry, rows, [at(500, 600, 'Big'), at(500, 600 + 2 * r + 99)])).toThrow(/overlaps/);
  });

  test('T21.6 load fails when a placement penetrates a Blocking cell, off-map included; touching loads', () => {
    // The wall is Cell (1, 0): its −X face is x = 1000.
    expect(load(fixtureRegistry, ['.', '#'], [at(1000 - r, 500)])).not.toThrow();
    expect(load(fixtureRegistry, ['.', '#'], [at(1000 - r + 1, 500)])).toThrow(/level\.units\[0\]: penetrates a Blocking cell/);
    expect(load(fixtureRegistry, ['.', '.'], [at(r, 500)])).not.toThrow();
    expect(load(fixtureRegistry, ['.', '.'], [at(r - 1, 500)])).toThrow(/level\.units\[0\]: penetrates a Blocking cell/);
    expect(load(fixtureRegistry, ['.', '.'], [at(500, -500)])).toThrow(/level\.units\[0\]: penetrates a Blocking cell/);
  });
});
