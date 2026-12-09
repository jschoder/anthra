import { fc, test } from '@fast-check/vitest';
import { describe, expect } from 'vitest';
import type { Behaviour } from '../../src/sim/behaviour';
import { cell } from '../../src/sim/coords';
import { visibleSet } from '../../src/sim/fog';
import { type Grid, onMap, packedCellAt } from '../../src/sim/grid';
import { createMatch } from '../../src/sim/match';
import { HEADING_STEPS } from '../../src/sim/unit';
import type { UnitTypeRegistry } from '../../src/sim/unitType';
import { buildFactionView, cellAt, isVisible } from '../../src/sim/view';
import { MAX_EYE_SIGHT, eyeRegistry as eyes } from '../fixtures/registry';
import { human, level, world } from '../fixtures/world';

/** Whenever it has no intent, heads for a random Cell of the map, read from the view's public bounds. */
const wander: Behaviour = {
  update: (unit, view) =>
    unit.moveIntent === null
      ? {
          moveIntent: {
            target: cell(view.rng(0) % view.bounds.width, view.rng(1) % view.bounds.depth),
            style: { fogCost: 1, dangerCost: 0, crowdCost: 0 },
          },
        }
      : {},
  considerFlag: () => false,
};

/** The `Eye` fixture types, wandering. */
const wanderers: UnitTypeRegistry = Object.fromEntries(Object.entries(eyes).map(([id, type]) => [id, { ...type, behavior: wander }]));

interface Observer {
  readonly factionId: number;
  readonly i: number;
  readonly j: number;
  readonly r: number;
}

/**
 * A random scene: a Grid up to 8×8 with about a quarter of its cells Blocking, and up to 8 units of factions 0..2 in
 * distinct walkable cells, each anywhere inside its cell, with a random Heading and a sight of 0..MAX_EYE_SIGHT.
 */
const scenes = fc
  .record({ width: fc.integer({ min: 1, max: 8 }), depth: fc.integer({ min: 1, max: 8 }) })
  .chain(({ width, depth }) =>
    fc.record({
      width: fc.constant(width),
      depth: fc.constant(depth),
      walls: fc.array(fc.integer({ min: 0, max: 3 }), { minLength: width * depth, maxLength: width * depth }),
      placements: fc.uniqueArray(
        fc.record({
          cell: fc.integer({ min: 0, max: width * depth - 1 }),
          r: fc.integer({ min: 0, max: MAX_EYE_SIGHT }),
          factionId: fc.integer({ min: 0, max: 2 }),
          heading: fc.integer({ min: 0, max: HEADING_STEPS - 1 }),
          // A radius-250 unit stays inside its cell, so it never penetrates a neighbour or overlaps another unit.
          dx: fc.integer({ min: -250, max: 250 }),
          dz: fc.integer({ min: -250, max: 250 }),
        }),
        { selector: (p) => p.cell, maxLength: 8 },
      ),
    }),
  )
  .map(({ width, depth, walls, placements }) => {
    const occupied = new Set(placements.map((p) => p.cell));
    const rows = Array.from({ length: width }, (_, i) =>
      Array.from({ length: depth }, (_, j) => (walls[i * depth + j] === 0 && !occupied.has(i * depth + j) ? '#' : '.')).join(''),
    );
    const observers: Observer[] = placements.map((p) => ({ factionId: p.factionId, i: Math.floor(p.cell / depth), j: p.cell % depth, r: p.r }));
    const units = placements.map((p, k) => ({
      typeId: `Eye${p.r}`,
      factionId: p.factionId,
      position: { x: 1000 * observers[k]!.i + 500 + p.dx, z: 1000 * observers[k]!.j + 500 + p.dz },
      heading: p.heading,
    }));
    return { rows, observers, units };
  });

/** `a / b ≤ c / d`, for `b, d > 0`. */
const atMost = ([a, b]: readonly [number, number], [c, d]: readonly [number, number]) => a * d <= c * b;

/**
 * Whether the segment from `o` to `t` touches the closed box [lo, hi], by Liang–Barsky clipping of its parameter
 * t ∈ [0, 1] against each axis, with each bound an exact fraction.
 */
function segmentTouchesBox(o: readonly number[], t: readonly number[], lo: readonly number[], hi: readonly number[]): boolean {
  let enter: readonly [number, number] = [0, 1];
  let leave: readonly [number, number] = [1, 1];
  for (let axis = 0; axis < 2; axis++) {
    const p = o[axis]!;
    const d = t[axis]! - p;
    if (d === 0) {
      if (p < lo[axis]! || p > hi[axis]!) return false;
      continue;
    }
    const near: [number, number] = d > 0 ? [lo[axis]! - p, d] : [p - hi[axis]!, -d];
    const far: [number, number] = d > 0 ? [hi[axis]! - p, d] : [p - lo[axis]!, -d];
    if (atMost(enter, near)) enter = near;
    if (atMost(far, leave)) leave = far;
  }
  return atMost(enter, leave);
}

/**
 * [25] taken literally, as the oracle: a Cell is visible to a faction iff it is on the map, within some own unit's
 * disc `di² + dj² ≤ R²` of that unit's Cell, and no Blocking cell's closed square (anywhere on the Grid, or in the
 * off-map ring around it) other than the two end cells touches the segment between their centres.
 */
function oracle(grid: Grid, observers: readonly Observer[], factionId: number): Set<string> {
  const blocking = (a: number, b: number) => !onMap(grid, cell(a, b)) || grid.cells[a]![b]!.height >= 1;
  const seen = new Set<string>();
  for (const { i: oi, j: oj, r } of observers.filter((o) => o.factionId === factionId)) {
    for (let ti = 0; ti < grid.width; ti++) {
      for (let tj = 0; tj < grid.depth; tj++) {
        if ((ti - oi) ** 2 + (tj - oj) ** 2 > r * r) continue;
        let clear = true;
        for (let a = -1; a <= grid.width && clear; a++) {
          for (let b = -1; b <= grid.depth && clear; b++) {
            if ((a === oi && b === oj) || (a === ti && b === tj) || !blocking(a, b)) continue;
            // Doubled coordinates: centres at 2i + 1, the square of Cell (a, b) at [2a, 2a + 2] × [2b, 2b + 2].
            if (segmentTouchesBox([2 * oi + 1, 2 * oj + 1], [2 * ti + 1, 2 * tj + 1], [2 * a, 2 * b], [2 * a + 2, 2 * b + 2])) clear = false;
          }
        }
        if (clear) seen.add(`${ti},${tj}`);
      }
    }
  }
  return seen;
}

/** The cells a mask marks, as "i,j" strings. */
function marked(grid: Grid, mask: Uint8Array): Set<string> {
  const cells = new Set<string>();
  for (let i = 0; i < grid.width; i++) for (let j = 0; j < grid.depth; j++) if (mask[i * grid.depth + j]) cells.add(`${i},${j}`);
  return cells;
}

describe('fog properties', () => {
  test.prop([scenes])('T25.9 the visible set equals the brute-force Line-of-sight predicate on random Grids and observers', ({ rows, observers, units }) => {
    const state = world(eyes, rows, 2, units);
    for (const factionId of [0, 1, 2]) {
      expect(marked(state.grid, visibleSet(eyes, state, factionId)), `faction ${factionId}`).toEqual(oracle(state.grid, observers, factionId));
    }
  });

  test.prop([scenes])("T26.7 isVisible agrees with the faction's visible set for the same state, off-map included", ({ rows, units }) => {
    const state = world(eyes, rows, 2, units);
    const { width, depth } = state.grid;
    for (const factionId of [0, 1, 2]) {
      const visible = visibleSet(eyes, state, factionId);
      const view = buildFactionView(eyes, state, factionId);
      for (let i = -1; i <= width; i++) {
        for (let j = -1; j <= depth; j++) {
          expect(isVisible(view, cell(i, j)), `faction ${factionId}, (${i}, ${j})`).toBe(onMap(state.grid, cell(i, j)) && visible[i * depth + j] === 1);
        }
      }
    }
  });

  test.prop([scenes, fc.integer({ min: 0, max: 0xffff_ffff })])(
    'T26.1 after the load refresh and after every Tick, every visible cell is explored and its entry equals the live CellData',
    ({ rows, units }, seed) => {
      const match = createMatch(wanderers, level(rows, 2, units), human(1, 2), seed);
      for (let t = 0; t <= 30; t++) {
        const { grid } = match.observerView();
        for (const factionId of [0, 1, 2]) {
          const view = match.factionView(factionId);
          for (let i = 0; i < grid.width; i++) {
            for (let j = 0; j < grid.depth; j++) {
              const c = cell(i, j);
              if (isVisible(view, c)) expect(cellAt(view, c), `Tick ${t}, faction ${factionId}, (${i}, ${j})`).toEqual(packedCellAt(grid, c));
            }
          }
        }
        match.step();
      }
    },
    30_000,
  );
});
