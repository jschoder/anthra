import type { Cell } from './coords';

declare const heightBrand: unique symbol;

/** A Cell's terrain height: a non-negative integer. 0 = floor, ≥ 1 = Blocking. Built only through `height`. */
export type Height = number & { readonly [heightBrand]: true };

export function height(value: number): Height {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`Height must be a non-negative safe integer, got ${value}`);
  }
  return value as Height;
}

export interface CellData {
  height: Height;
  // TBD: extension point for future per-cell fields (terrain type, resources, …).
}

/** `cells[i][j]` is Cell (i, j): outer index X, inner index Z. */
export interface Grid {
  readonly width: number;
  readonly depth: number;
  readonly cells: CellData[][];
}

/** The shared off-map cell: beyond the edge is a permanent wall (ADR 0002). */
const OFF_MAP: CellData = Object.freeze({ height: height(1) });

/** Never throws: out of bounds returns the off-map sentinel. */
export function cellAt(grid: Grid, c: Cell): CellData {
  if (c.i < 0 || c.i >= grid.width || c.j < 0 || c.j >= grid.depth) return OFF_MAP;
  return grid.cells[c.i]![c.j]!;
}

/** A deep copy that shares no mutable state with `grid`. */
export function copyGrid(grid: Grid): Grid {
  return { width: grid.width, depth: grid.depth, cells: grid.cells.map((row) => row.map((c) => ({ ...c }))) };
}
