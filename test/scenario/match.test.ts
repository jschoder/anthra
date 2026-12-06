import { describe, expect, test } from 'vitest';
import { height } from '../../src/sim/grid';
import { createMatch } from '../../src/sim/match';
import { fixtureRegistry } from '../fixtures/registry';
import { level } from '../fixtures/world';

describe('Match skeleton', () => {
  test('a Match starts at Tick 0, steps Tick by Tick and shows its Grid in the Observer view', () => {
    const lvl = level(['.#', '..', '#.']);
    const match = createMatch(fixtureRegistry, lvl, { factions: [] }, 7);
    expect(match.observerView()).toEqual({ tick: 0, grid: lvl.grid });
    expect(match.step()).toBe(1);
    expect(match.step()).toBe(2);
    expect(match.observerView()).toEqual({ tick: 2, grid: lvl.grid });
  });

  test('the Observer view is a snapshot: changing it leaves the Match unchanged', () => {
    const lvl = level(['..']);
    const match = createMatch(fixtureRegistry, lvl, { factions: [] }, 7);
    const view = match.observerView();
    view.grid.cells[0]![0]!.height = height(1);
    expect(match.observerView().grid.cells[0]![0]!.height).toBe(0);
  });

  test('the Match owns its Grid: changing the Level afterwards leaves the Match unchanged', () => {
    const lvl = level(['..']);
    const match = createMatch(fixtureRegistry, lvl, { factions: [] }, 7);
    lvl.grid.cells[0]![0]!.height = height(1);
    expect(match.observerView().grid.cells[0]![0]!.height).toBe(0);
  });

  test('T46.5 a level with playerFactions 0 loads with a config that binds no factions, and steps', () => {
    const match = createMatch(fixtureRegistry, level(['.'], 0), { factions: [] }, 0);
    expect(match.step()).toBe(1);
  });

  test('T24.2 a Match whose config has no colours loads and runs', () => {
    const factions = [1, 2].map((id) => ({ id, player: { ai: 'Idle' } }));
    const match = createMatch(fixtureRegistry, level(['..'], 2), { factions }, 0);
    expect(match.step()).toBe(1);
    expect(match.observerView().tick).toBe(1);
  });

  describe('state hash', () => {
    const hashesOf = (rows: string[], seed: number, ticks: number) => {
      const match = createMatch(fixtureRegistry, level(rows), { factions: [] }, seed);
      const hashes = [match.stateHash()];
      for (let t = 0; t < ticks; t++) {
        match.step();
        hashes.push(match.stateHash());
      }
      return hashes;
    };

    test('is a uint32 taken at every Tick, equal for equal runs', () => {
      const hashes = hashesOf(['.#', '..'], 42, 3);
      for (const h of hashes) expect(h >>> 0).toBe(h);
      expect(hashesOf(['.#', '..'], 42, 3)).toEqual(hashes);
    });

    test('changes with the Tick, the seed and the Grid', () => {
      const base = hashesOf(['.#', '..'], 42, 1);
      expect(base[1]).not.toBe(base[0]);
      expect(hashesOf(['.#', '..'], 43, 0)[0]).not.toBe(base[0]);
      expect(hashesOf(['..', '.#'], 42, 0)[0]).not.toBe(base[0]);
      expect(hashesOf(['.#.', '...'], 42, 0)[0]).not.toBe(base[0]);
    });
  });

  test('the seed must be a uint32', () => {
    for (const seed of [-1, 2 ** 32, 1.5, NaN]) {
      expect(() => createMatch(fixtureRegistry, level(['.']), { factions: [] }, seed)).toThrow(/seed/);
    }
    expect(createMatch(fixtureRegistry, level(['.']), { factions: [] }, 2 ** 32 - 1).step()).toBe(1);
  });
});
