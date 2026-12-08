import { describe, expect, test } from 'vitest';
import { position } from '../../src/sim/coords';
import type { Faction } from '../../src/sim/faction';
import { loadLevel } from '../../src/sim/level';
import { createMatch } from '../../src/sim/match';
import { TRAIT_NAMES } from '../../src/sim/traits';
import type { UnitTypeRegistry } from '../../src/sim/unitType';
import { fixtureType } from '../fixtures/registry';
import { level, levelJson } from '../fixtures/world';

const human = (...ids: number[]) => ({ factions: ids.map((id) => ({ id, player: 'human' as const })) });

describe('units placed by the Level', () => {
  test("T46.3 the k-th entry of units gets UnitId k, its type's initialState(), full health, and heading 0 when none is given", () => {
    const registry: UnitTypeRegistry = {
      Stateful: fixtureType('Stateful', { maxHealth: () => 70, initialState: () => ({ phase: 'idle', count: 0 }) }),
      Plain: fixtureType('Plain', { maxHealth: () => 40 }),
    };
    const lvl = level(['....', '....'], 1, [
      { typeId: 'Stateful', factionId: 1, position: { x: 500, z: 500 }, heading: 1024 },
      { typeId: 'Plain', factionId: 0, position: { x: 1500, z: 2500 } },
      { typeId: 'Stateful', factionId: 0, position: { x: 500, z: 3500 } },
    ]);
    const { units } = createMatch(registry, lvl, human(1), 9).observerView();
    expect(units.map(({ traits: _, maxHealth: __, ...u }) => u)).toEqual([
      { id: 1, typeId: 'Stateful', factionId: 1, position: position(500, 500), health: 70, heading: 1024, flagAssignment: null, state: { phase: 'idle', count: 0 }, moveIntent: null, moveOutcome: null, speed: 0, blockedTicks: 0, path: [], repathPending: false },
      { id: 2, typeId: 'Plain', factionId: 0, position: position(1500, 2500), health: 40, heading: 0, flagAssignment: null, state: {}, moveIntent: null, moveOutcome: null, speed: 0, blockedTicks: 0, path: [], repathPending: false },
      { id: 3, typeId: 'Stateful', factionId: 0, position: position(500, 3500), health: 70, heading: 0, flagAssignment: null, state: { phase: 'idle', count: 0 }, moveIntent: null, moveOutcome: null, speed: 0, blockedTicks: 0, path: [], repathPending: false },
    ]);
  });

  test('T46.4 a unit placed for a faction with a raised starting Tech starts at the raised maxHealth, Neutral included', () => {
    const bonusOf = (faction: Faction) => (faction.tech as { health?: number }).health ?? 0;
    const registry: UnitTypeRegistry = { Teched: fixtureType('Teched', { maxHealth: (f) => 100 + bonusOf(f) }) };
    const at = (x: number, factionId: number) => ({ typeId: 'Teched', factionId, position: { x, z: 500 } });
    const json = {
      ...levelJson(['.', '.', '.'], 2, [at(500, 1), at(1500, 0), at(2500, 2)]),
      startingState: [{ factionId: 1, tech: { health: 50 } }, { factionId: 0, tech: { health: 20 } }],
    };
    const { units } = createMatch(registry, loadLevel(json), human(1, 2), 0).observerView();
    expect(units.map((u) => u.health)).toEqual([150, 120, 100]);
  });

  test("the Observer view carries each unit's maxHealth under its owner faction's Tech, which the Renderer's fill divides by", () => {
    const bonusOf = (faction: Faction) => (faction.tech as { health?: number }).health ?? 0;
    const registry: UnitTypeRegistry = {
      Teched: fixtureType('Teched', { maxHealth: (f) => 100 + bonusOf(f) }),
      Plain: fixtureType('Plain', { maxHealth: () => 40 }),
    };
    const at = (typeId: string, x: number, factionId: number) => ({ typeId, factionId, position: { x, z: 500 } });
    const json = {
      ...levelJson(['.', '.', '.'], 1, [at('Teched', 500, 1), at('Teched', 1500, 0), at('Plain', 2500, 1)]),
      startingState: [{ factionId: 1, tech: { health: 50 } }],
    };
    const { units } = createMatch(registry, loadLevel(json), human(1), 0).observerView();
    expect(units.map((u) => u.maxHealth)).toEqual([150, 100, 40]);
  });

  describe('T42.6 Level-placed units get rolled traits', () => {
    const ranges = { courage: { min: 100, max: 140 }, sociability: { min: 0, max: 1000 }, loyalty: { min: 7, max: 7 }, charisma: { min: 990, max: 1000 } };
    const registry: UnitTypeRegistry = { Ranged: fixtureType('Ranged', { traitRanges: ranges, collisionRadius: 100 }) };
    const ranged = (count: number) =>
      Array.from({ length: count }, (_, k) => ({ typeId: 'Ranged', factionId: 0, position: { x: 500 + 1000 * (k % 8), z: 500 + 1000 * Math.floor(k / 8) } }));
    const traitsOf = (count: number, seed: number) =>
      createMatch(registry, level(Array(8).fill('........'), 0, ranged(count)), human(), seed).observerView().units.map((u) => u.traits);

    test('within their type\'s ranges, and not all alike', () => {
      const traits = traitsOf(64, 5);
      for (const t of traits) {
        for (const name of TRAIT_NAMES) {
          expect(Number.isInteger(t[name])).toBe(true);
          expect(t[name]).toBeGreaterThanOrEqual(ranges[name].min);
          expect(t[name]).toBeLessThanOrEqual(ranges[name].max);
        }
      }
      expect(new Set(traits.map((t) => t.sociability)).size).toBeGreaterThan(32);
    });

    test('the same seed gives the same traits, and another seed different ones', () => {
      expect(traitsOf(3, 5)).toEqual(traitsOf(3, 5));
      expect(traitsOf(3, 6)).not.toEqual(traitsOf(3, 5));
    });

    test("adding another unit's draws (a different UnitId) does not change them", () => {
      expect(traitsOf(4, 5).slice(0, 3)).toEqual(traitsOf(3, 5));
    });
  });
});
