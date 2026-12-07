import { describe, expect, test } from 'vitest';
import { cell } from '../../src/sim/coords';
import { cellAt, packedCellAt } from '../../src/sim/grid';
import { createMatch } from '../../src/sim/match';
import { fixtureRegistry } from '../fixtures/registry';
import { level } from '../fixtures/world';

const twoFactions = () => {
  const factions = [1, 2].map((id) => ({ id, player: { ai: 'Idle' } }));
  return createMatch(fixtureRegistry, level(['.#.', '#..'], 2), { factions }, 3);
};

describe('views as pure data', () => {
  test('T30.7 a view survives a structured-clone round trip unchanged', () => {
    const match = twoFactions();
    for (const view of [match.observerView(), match.factionView(0), match.factionView(2)]) {
      expect(structuredClone(view)).toEqual(view);
    }
  });

  test('the Observer view carries its grid as a typed array that transfers without touching the Match', () => {
    const match = twoFactions();
    const view = match.observerView();
    const copy = structuredClone(view);
    expect(view.grid.heights).toBeInstanceOf(Uint8Array);

    const received = structuredClone(view, { transfer: [view.grid.heights.buffer] });
    expect(received).toEqual(copy);
    expect(view.grid.heights.byteLength).toBe(0); // detached: the buffer moved
    expect(match.observerView()).toEqual(copy);
  });

  test('the receiving side reads every cell of a packed grid as the Grid holds it, and off-map as height 1', () => {
    const lvl = level(['.#.', '#..'], 2);
    const { grid } = createMatch(fixtureRegistry, lvl, { factions: [1, 2].map((id) => ({ id, player: 'human' })) }, 0)
      .observerView();
    for (let i = -1; i <= lvl.grid.width; i++) {
      for (let j = -1; j <= lvl.grid.depth; j++) {
        expect(packedCellAt(grid, cell(i, j))).toEqual(cellAt(lvl.grid, cell(i, j)));
      }
    }
    expect(packedCellAt(grid, cell(-1, 0)).height).toBe(1);
  });
});
