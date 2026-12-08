import { describe, expect, test } from 'vitest';
import { cell, cellOf, position } from '../../src/sim/coords';
import type { SimState } from '../../src/sim/match';
import { buildFactionView, cellAt, isVisible } from '../../src/sim/view';
import { eyeRegistry as eyes, fixtureType } from '../fixtures/registry';
import { world } from '../fixtures/world';

/** A Level `units` entry: a unit of `typeId` for `factionId` at sub-unit (x, z). */
const at = (typeId: string, factionId: number, x: number, z: number, heading = 0) => ({ typeId, factionId, position: { x, z }, heading });

/** An Eye of range `r` for faction 1 at the centre of Cell (i, j). */
const eye = (r: number, i: number, j: number) => at(`Eye${r}`, 1, 1000 * i + 500, 1000 * j + 500);

/** A grid of `width` rows of `depth` open cells. */
const open = (width: number, depth = width) => Array.from({ length: width }, () => '.'.repeat(depth));

/** `factionId`'s visible cells in `state`, as "i,j" strings in row order. */
function visibleCells(state: SimState, factionId = 1, registry = eyes): string[] {
  const view = buildFactionView(registry, state, factionId);
  const cells: string[] = [];
  for (let i = 0; i < state.grid.width; i++) {
    for (let j = 0; j < state.grid.depth; j++) if (isVisible(view, cell(i, j))) cells.push(`${i},${j}`);
  }
  return cells;
}

describe('Visible set ([25])', () => {
  test('T25.2 on an open Grid, range R sees exactly the disc di² + dj² ≤ R² around its Cell, and R = 1 sees 5 cells', () => {
    for (let r = 0; r <= 4; r++) {
      const disc: string[] = [];
      for (let i = 0; i < 11; i++) for (let j = 0; j < 11; j++) if ((i - 5) ** 2 + (j - 5) ** 2 <= r * r) disc.push(`${i},${j}`);
      expect(visibleCells(world(eyes, open(11), 1, [eye(r, 5, 5)])), `R = ${r}`).toEqual(disc);
    }
    expect(visibleCells(world(eyes, open(11), 1, [eye(1, 5, 5)]))).toEqual(['4,5', '5,4', '5,5', '5,6', '6,5']);
  });

  test.each([-1, 1.5, NaN])('T25.1 a sightRange of %s throws, naming the UnitType', (r) => {
    const registry = { Bad: fixtureType('Bad', { sightRange: () => r }) };
    expect(() => world(registry, open(3), 1, [at('Bad', 1, 1500, 1500)])).toThrow(
      new RegExp(`^unitTypes\\.Bad\\.sightRange: expected an integer ≥ 0, got ${r}$`),
    );
  });

  test('T25.1 range 0 sees exactly its own Cell', () => {
    expect(visibleCells(world(eyes, open(3), 1, [eye(0, 1, 1)]))).toEqual(['1,1']);
  });

  test('T25.3 a Blocking cell in range is visible, and the cell directly behind it on the same row is not', () => {
    const view = buildFactionView(eyes, world(eyes, ['.....', '.....', '..#..', '.....', '.....'], 1, [eye(4, 0, 2)]), 1);
    expect([cell(1, 2), cell(2, 2), cell(3, 2), cell(4, 2)].map((c) => isVisible(view, c))).toEqual([true, true, false, false]);
    const control = buildFactionView(eyes, world(eyes, open(5), 1, [eye(4, 0, 2)]), 1);
    expect(isVisible(control, cell(3, 2))).toBe(true);
  });

  test('T25.4 two Blocking cells that touch only at a corner block the diagonal ray through that corner', () => {
    // Cells (0, 1) and (1, 0) block; the ray from (0, 0) to (1, 1) passes exactly through their shared corner.
    const view = buildFactionView(eyes, world(eyes, ['.#.', '#..', '...'], 1, [eye(2, 0, 0)]), 1);
    expect(isVisible(view, cell(1, 1))).toBe(false);
    expect(isVisible(view, cell(0, 1)) && isVisible(view, cell(1, 0))).toBe(true);
  });

  test("T25.5 a ray that grazes a single Blocking cell's corner is blocked", () => {
    // Diagonal: (0, 0) → (1, 1) touches Blocking (1, 0) only at its corner.
    expect(isVisible(buildFactionView(eyes, world(eyes, ['...', '#..', '...'], 1, [eye(2, 0, 0)]), 1), cell(1, 1))).toBe(false);
    expect(isVisible(buildFactionView(eyes, world(eyes, open(3), 1, [eye(2, 0, 0)]), 1), cell(1, 1))).toBe(true);
    // Off the diagonal: (0, 0) → (3, 1) touches Blocking (2, 0) only at its corner, halfway along.
    expect(isVisible(buildFactionView(eyes, world(eyes, ['..', '..', '#.', '..'], 1, [eye(4, 0, 0)]), 1), cell(3, 1))).toBe(false);
    expect(isVisible(buildFactionView(eyes, world(eyes, open(4, 2), 1, [eye(4, 0, 0)]), 1), cell(3, 1))).toBe(true);
  });

  test('T25.6 units never block sight: adding units changes no visible set', () => {
    const rows = ['.......', '.......', '...#...', '.......', '.......', '.......', '.......'];
    const observers = [eye(4, 1, 3), eye(2, 5, 1)];
    const others = [at('Eye0', 2, 2500, 2500), at('Eye0', 2, 1500, 4500), at('Eye0', 0, 3500, 1500), at('Eye0', 0, 4500, 3500)];
    const alone = world(eyes, rows, 2, observers);
    const crowded = world(eyes, rows, 2, [...observers, ...others]);
    expect(visibleCells(crowded)).toEqual(visibleCells(alone));
    expect(visibleCells(crowded).length).toBeGreaterThan(observers.length);
  });

  test('T25.7 an enemy unit is visible iff the Cell holding its Position is in the visible set', () => {
    // Range 2 from Cell (2, 2) sees (4, 2), (3, 3) and (2, 4), but not (5, 2), (4, 3), (3, 4) or (2, 5).
    const positions = [
      [4999, 2500, true],
      [5000, 2500, false],
      [3999, 3999, true],
      [4000, 3999, false],
      [3999, 4000, false],
      [2500, 4999, true],
      [2500, 5000, false],
    ] as const;
    for (const [x, z, seen] of positions) {
      const view = buildFactionView(eyes, world(eyes, open(7), 2, [eye(2, 2, 2), at('Eye0', 2, x, z)]), 1);
      expect(view.visibleOthers.map((u) => u.id), `(${x}, ${z})`).toEqual(seen ? [2] : []);
      expect(isVisible(view, cellOf(position(x, z))), `(${x}, ${z})`).toBe(seen);
    }
  });

  test('T25.8 two observers in the same cell with the same range see the same set, whatever their Positions or Headings', () => {
    const rows = ['......', '.#....', '......', '....#.', '..#...', '......'];
    const centred = visibleCells(world(eyes, rows, 1, [eye(3, 2, 2)]));
    const a = visibleCells(world(eyes, rows, 1, [at('Eye3', 1, 2250, 2750, 100)]));
    const b = visibleCells(world(eyes, rows, 1, [at('Eye3', 1, 2750, 2250, 3000)]));
    expect(a).toEqual(centred);
    expect(b).toEqual(centred);
    expect(visibleCells(world(eyes, rows, 1, [at('Eye3', 1, 2250, 2750, 100), at('Eye3', 1, 2750, 2250, 3000)]))).toEqual(centred);
  });
});

describe('Terrain memory in the view ([26])', () => {
  test('T26.4 cellAt of an in-bounds unexplored cell is null, and off-map is the Blocking sentinel for every faction', () => {
    const state = world(eyes, ['.....', '.#...', '.....', '.....', '.....'], 2, [eye(1, 0, 0)]);
    const [neutral, seeing, blind] = [0, 1, 2].map((f) => buildFactionView(eyes, state, f));
    expect(cellAt(seeing!, cell(0, 0))).toEqual({ height: 0 });
    expect(cellAt(seeing!, cell(4, 4))).toBeNull();
    expect(cellAt(blind!, cell(0, 0))).toBeNull();
    expect(cellAt(neutral!, cell(1, 1))).toEqual({ height: 1 });
    for (const view of [neutral!, seeing!, blind!]) {
      for (const c of [cell(-1, 0), cell(5, 0), cell(0, -1), cell(0, 5), cell(-1, -1), cell(5, 5)]) {
        expect(cellAt(view, c)?.height, `faction ${view.factionId} at (${c.i}, ${c.j})`).toBe(1);
      }
    }
  });
});
