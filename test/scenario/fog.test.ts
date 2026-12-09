import { describe, expect, test } from 'vitest';
import { cell, centerOf } from '../../src/sim/coords';
import { packedCellAt } from '../../src/sim/grid';
import { createMatch } from '../../src/sim/match';
import { MoveOutcome } from '../../src/sim/unit';
import type { UnitTypeRegistry } from '../../src/sim/unitType';
import { cellAt, isVisible } from '../../src/sim/view';
import { fixtureType, mover } from '../fixtures/registry';
import { human, level } from '../fixtures/world';

/** A Level `units` entry: a unit of `typeId` for `factionId` at the centre of Cell (i, j). */
const at = (typeId: string, factionId: number, i: number, j: number) => ({ typeId, factionId, position: { x: 1000 * i + 500, z: 1000 * j + 500 } });

/** The number of cells a view marks in `mask`. */
const count = (mask: Uint8Array) => mask.reduce((sum, v) => sum + v, 0);

/** Three rows of eight cells, Cell (0, 1) Blocking. */
const corridor = ['.#......', '........', '........'];

/** A Scout sees 2 cells and walks from wherever it stands to Cell (1, 7). */
const scouts: UnitTypeRegistry = { Scout: fixtureType('Scout', { sightRange: () => 2, behavior: mover(cell(1, 7)) }) };

describe('fog in a Match', () => {
  test("T23.4 Neutral's explored state covers the full Grid at Tick 0, while other factions' units stay fog-filtered for it", () => {
    const registry = { Eye: fixtureType('Eye', { sightRange: () => 3 }) };
    const lvl = level(['....', '.#..', '....', '....'], 1, [at('Eye', 0, 0, 0), at('Eye', 1, 0, 2), at('Eye', 1, 2, 2)]);
    const match = createMatch(registry, lvl, human(1), 0);
    const view = match.factionView(0);
    const { grid } = match.observerView();
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) expect(cellAt(view, cell(i, j))).toEqual(packedCellAt(grid, cell(i, j)));
    // Unit 3 is in range, but behind the Blocking cell (1, 1).
    expect(view.visibleOthers.map((u) => u.id)).toEqual([2]);
  });

  test('a cell seen once stays explored, as last seen, after the unit that saw it has left, and is no longer visible', () => {
    const match = createMatch(scouts, level(corridor, 1, [at('Scout', 1, 1, 0)]), human(1), 0);
    const start = match.factionView(1);
    expect([isVisible(start, cell(0, 1)), cellAt(start, cell(0, 1))]).toEqual([true, { height: 1 }]);
    expect(cellAt(start, cell(1, 7))).toBeNull();
    for (let t = 0; t < 200 && match.observerView().units[0]!.moveOutcome !== MoveOutcome.Arrived; t++) match.step();
    const end = match.factionView(1);
    expect(match.observerView().units[0]!.moveOutcome).toBe(MoveOutcome.Arrived);
    expect([isVisible(end, cell(0, 1)), cellAt(end, cell(0, 1))]).toEqual([false, { height: 1 }]);
    expect([isVisible(end, cell(1, 0)), cellAt(end, cell(1, 0))]).toEqual([false, { height: 0 }]);
    expect([isVisible(end, cell(1, 7)), cellAt(end, cell(1, 7))]).toEqual([true, { height: 0 }]);
  });

  test("T25.11 the visible set doesn't appear in sim state: Neutral sight 0 or 3 gives different visible sets and equal state hashes", () => {
    const withSight = (r: number) =>
      createMatch(
        { Scout: fixtureType('Scout', { sightRange: () => r, behavior: mover(cell(1, 7)) }), Blocker: fixtureType('Blocker') },
        level(corridor, 1, [at('Scout', 0, 1, 0), at('Blocker', 1, 2, 4)]),
        human(1),
        0,
      );
    const blind = withSight(0);
    const sighted = withSight(3);
    for (let t = 0; t <= 20; t++) {
      expect(count(sighted.factionView(0).visible), `Tick ${t}`).toBeGreaterThan(count(blind.factionView(0).visible));
      expect(sighted.stateHash(), `Tick ${t}`).toBe(blind.stateHash());
      blind.step();
      sighted.step();
    }
  });

  test('T26.5 a unit spawned in the Effects phase adds to that Tick\'s refresh; a unit removed at Deaths does not', () => {
    // On a 1×10 corridor, unit 1 (sight 0) kills unit 2 and spawns an Eye (sight 1) at (0, 8) in Tick 1, the Tick in
    // which unit 2's own result widens its sight from 0 to 1.
    const registry: UnitTypeRegistry = {
      Spawner: fixtureType('Spawner', {
        behavior: { update: (_, view) => (view.tick === 1 ? { effects: [{ kind: 'damage', target: 2, amount: 100 }, { kind: 'spawn', typeId: 'Eye', position: centerOf(cell(0, 8)) }] } : {}) },
      }),
      Dier: fixtureType('Dier', { sightRange: (unit) => unit.state.sight as number, initialState: () => ({ sight: 0 }), behavior: { update: () => ({ state: { sight: 1 } }) } }),
      Eye: fixtureType('Eye', { sightRange: () => 1 }),
    };
    const match = createMatch(registry, level(['..........'], 1, [at('Spawner', 1, 0, 0), at('Dier', 1, 0, 3)]), human(1), 0);
    const explored = () => [...match.factionView(1).memory.explored].flatMap((v, j) => (v ? [j] : []));
    expect(explored()).toEqual([0, 3]);
    match.step();
    expect(match.observerView().units.map((u) => [u.id, u.typeId])).toEqual([[1, 'Spawner'], [3, 'Eye']]);
    expect(explored()).toEqual([0, 3, 7, 8, 9]);
  });

  describe('terrain changes', () => {
    /** A Scripted unit of faction 1 at Cell (0, 0) of a 1×5 corridor, whose sight is its UnitState's `sight`, first `sight`. */
    const corridorMatch = (script: Record<number, object>, sight: number) => {
      const type = fixtureType('Scripted', {
        sightRange: (unit) => unit.state.sight as number,
        initialState: () => ({ sight }),
        behavior: { update: (_, view) => script[view.tick] ?? {} },
      });
      return createMatch({ Scripted: type }, level(['.....'], 1, [at('Scripted', 1, 0, 0)]), human(1), 0);
    };
    const setHeight = (j: number, height: 0 | 1) => ({ effects: [{ kind: 'terrain', cell: cell(0, j), height }] });
    /** The Z of each cell of the corridor that `mask` marks. */
    const marked = (mask: Uint8Array) => [...mask].flatMap((v, j) => (v ? [j] : []));

    test("T25.10 changing a cell's height between Ticks changes the next Tick's visible set; nothing is cached across Ticks", () => {
      // Seeing the whole corridor, the unit raises Cell (0, 1), lowers it, then raises it again.
      const match = corridorMatch({ 1: setHeight(1, 1), 2: setHeight(1, 0), 3: setHeight(1, 1) }, 4);
      expect(marked(match.factionView(1).visible)).toEqual([0, 1, 2, 3, 4]);
      const seen = [1, 2, 3].map(() => {
        match.step();
        return marked(match.factionView(1).visible);
      });
      // The wall's own face stays visible.
      expect(seen).toEqual([[0, 1], [0, 1, 2, 3, 4], [0, 1]]);
    });

    test('T26.2 a cell whose height changes out of sight keeps its old entry until it is visible again, then updates at that Tick’s end refresh', () => {
      // The unit explores the corridor, looks away in Tick 1, raises Cell (0, 3) in Tick 2 and looks again in Tick 4.
      const match = corridorMatch({ 1: { state: { sight: 0 } }, 2: setHeight(3, 1), 4: { state: { sight: 4 } } }, 4);
      const remembered = () => cellAt(match.factionView(1), cell(0, 3));
      const history = [1, 2, 3, 4].map(() => {
        match.step();
        return [packedCellAt(match.observerView().grid, cell(0, 3)).height, remembered(), isVisible(match.factionView(1), cell(0, 3))];
      });
      expect(history).toEqual([
        [0, { height: 0 }, false],
        [1, { height: 0 }, false],
        [1, { height: 0 }, false],
        [1, { height: 1 }, true],
      ]);
    });

    test("T26.3 Neutral's memory equals the full Grid at Tick 0, and after an unseen change it holds the old data", () => {
      // Neutral has no units; a faction-1 unit raises Cell (0, 3) in Tick 1.
      const match = corridorMatch({ 1: setHeight(3, 1) }, 0);
      const { grid } = match.observerView();
      const neutral = () => match.factionView(0).memory;
      expect(neutral()).toEqual({ heights: grid.heights, explored: new Uint8Array(5).fill(1) });
      match.step();
      expect(packedCellAt(match.observerView().grid, cell(0, 3)).height).toBe(1);
      expect(neutral()).toEqual({ heights: grid.heights, explored: new Uint8Array(5).fill(1) });
    });
  });

  test('T26.6 a faction that loses all its units keeps its Terrain memory', () => {
    // Faction 1's only unit, an Eye, is killed in Tick 1 by a faction-2 unit that sees only its own Cell.
    const registry = {
      Eye: fixtureType('Eye', { sightRange: () => 2 }),
      Killer: fixtureType('Killer', { behavior: { update: () => ({ effects: [{ kind: 'damage', target: 1, amount: 100 }] }) } }),
    };
    const match = createMatch(registry, level(corridor, 2, [at('Eye', 1, 1, 3), at('Killer', 2, 2, 7)]), human(1, 2), 0);
    const { memory } = match.factionView(1);
    expect(count(memory.explored)).toBeGreaterThan(1);
    for (let t = 1; t <= 3; t++) {
      match.step();
      const view = match.factionView(1);
      expect(view.ownUnits, `Tick ${t}`).toEqual([]);
      expect(count(view.visible), `Tick ${t}`).toBe(0);
      expect(view.memory, `Tick ${t}`).toEqual(memory);
    }
  });

  test('T26.8 Terrain memory is in the hashed sim state: Matches that differ only in what a faction remembers hash differently', () => {
    const withSight = (r: number) => createMatch({ Eye: fixtureType('Eye', { sightRange: () => r }) }, level(corridor, 1, [at('Eye', 1, 1, 3)]), human(1), 0);
    const blind = withSight(0);
    const sighted = withSight(3);
    expect(sighted.observerView()).toEqual(blind.observerView());
    expect(count(sighted.factionView(1).memory.explored)).toBeGreaterThan(count(blind.factionView(1).memory.explored));
    expect(sighted.stateHash()).not.toBe(blind.stateHash());
  });

  test('T26.8 re-running from the seed reproduces Terrain memory exactly, Tick by Tick', () => {
    const run = () => createMatch(scouts, level(corridor, 1, [at('Scout', 1, 1, 0)]), human(1), 0);
    const [first, again] = [run(), run()];
    const explored = count(first.factionView(1).memory.explored);
    for (let t = 1; t <= 80; t++) {
      first.step();
      again.step();
      expect(again.factionView(1), `Tick ${t}`).toEqual(first.factionView(1));
      expect(again.stateHash(), `Tick ${t}`).toBe(first.stateHash());
    }
    expect(count(first.factionView(1).memory.explored)).toBeGreaterThan(explored);
  });
});
