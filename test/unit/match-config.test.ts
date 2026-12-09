import { describe, expect, test } from 'vitest';
import type { FactionConfig } from '../../src/sim/config';
import { createMatch } from '../../src/sim/match';
import { fixtureRegistry } from '../fixtures/registry';
import { level } from '../fixtures/world';

const bind = (...ids: number[]): FactionConfig[] => ids.map((id) => ({ id, player: { ai: 'Idle' } }));

describe('T46.2 a Match config must bind exactly the player factions 1..playerFactions', () => {
  const cases: [string, number, FactionConfig[]][] = [
    ['fewer factions', 2, bind(1)],
    ['more factions', 1, bind(1, 2)],
    ['Neutral', 1, bind(0, 1)],
    ['an id above playerFactions', 2, bind(1, 3)],
    ['one faction twice', 2, bind(1, 1)],
    ['a non-integer id', 1, bind(1.5)],
  ];
  for (const [name, playerFactions, factions] of cases) {
    test(`binding ${name} is a load error`, () => {
      expect(() => createMatch(fixtureRegistry, level(['.'], playerFactions), { factions }, 0)).toThrow(
        /config\.factions/,
      );
    });
  }

  test('T37.5 binding the Observer view to a Player is a load error', () => {
    const factions = [...bind(1), { id: 'observer', player: { ai: 'Idle' } }] as unknown as FactionConfig[];
    expect(() => createMatch(fixtureRegistry, level(['.'], 1), { factions }, 0)).toThrow(/config\.factions/);
  });

  test('binding exactly 1..N in any order loads', () => {
    const match = createMatch(fixtureRegistry, level(['.'], 3), { factions: bind(3, 1, 2) }, 0);
    expect(match.observerView().tick).toBe(0);
  });
});
