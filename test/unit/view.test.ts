import { describe, expect, test } from 'vitest';
import { cell } from '../../src/sim/coords';
import { cellAt, packedCellAt } from '../../src/sim/grid';
import { createMatch } from '../../src/sim/match';
import { buildFactionView } from '../../src/sim/view';
import { FixtureUnitTypeId, fixtureRegistry } from '../fixtures/registry';
import { level, world } from '../fixtures/world';

const twoFactions = () => {
  const factions = [1, 2].map((id) => ({ id, player: { ai: 'Idle' } }));
  const units = [
    { typeId: FixtureUnitTypeId.Blocker, factionId: 1, position: { x: 500, z: 500 }, heading: 7 },
    { typeId: FixtureUnitTypeId.Blocker, factionId: 0, position: { x: 1500, z: 2500 } },
  ];
  return createMatch(fixtureRegistry, level(['.#.', '#..'], 2, units), { factions }, 3);
};

describe('views as pure data', () => {
  test('T30.7 a view survives a structured-clone round trip unchanged', () => {
    const match = twoFactions();
    expect(match.observerView().units).toHaveLength(2);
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

describe('view construction', () => {
  const at = (factionId: number, x: number, z: number, heading = 0) => ({ typeId: FixtureUnitTypeId.Counter, factionId, position: { x, z }, heading });
  const scene = () => world(fixtureRegistry, ['...', '...'], 2, [at(1, 500, 500, 7), at(2, 500, 1500, 9), at(0, 1500, 500), at(1, 1500, 1500)]);

  test("a Faction view holds its own units with every field and their maxHealth, in ascending UnitId", () => {
    const state = scene();
    const unit = (id: number) => state.units.byId.get(id)!;
    expect(buildFactionView(fixtureRegistry, state, 1).ownUnits).toEqual([
      { ...unit(1), maxHealth: 100 },
      { ...unit(4), maxHealth: 100 },
    ]);
    expect(buildFactionView(fixtureRegistry, state, 0).ownUnits).toEqual([{ ...unit(3), maxHealth: 100 }]);
  });

  test("a Faction view holds other factions' units with their Observable fields only, in ascending UnitId", () => {
    const view = buildFactionView(fixtureRegistry, scene(), 1);
    expect(view.visibleOthers).toEqual([
      { id: 2, typeId: 'Counter', factionId: 2, position: { x: 500, z: 1500 }, heading: 9, speed: 0, health: 100, maxHealth: 100 },
      { id: 3, typeId: 'Counter', factionId: 0, position: { x: 1500, z: 500 }, heading: 0, speed: 0, health: 100, maxHealth: 100 },
    ]);
  });

  test('a Faction view is a snapshot: changing it leaves the state unchanged', () => {
    const state = scene();
    const before = structuredClone([...state.units.byId.values()]);
    const view = buildFactionView(fixtureRegistry, state, 1);
    (view.ownUnits[0]!.state as Record<string, unknown>).count = 5;
    (view.ownUnits[0]!.traits as Record<string, number>).courage = -1;
    (view.visibleOthers[0]!.position as { x: number }).x = 0;
    expect([...state.units.byId.values()]).toEqual(before);
  });
});
