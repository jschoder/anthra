import type { Cell } from './coords';

declare const heightBrand: unique symbol;

/** The highest Height: a view carries heights as bytes. */
export const MAX_HEIGHT = 255;

/** A Cell's terrain height: an integer 0..MAX_HEIGHT. 0 = floor, ≥ 1 = Blocking. Built only through `height`. */
export type Height = number & { readonly [heightBrand]: true };

export function height(value: number): Height {
  if (!Number.isInteger(value) || value < 0 || value > MAX_HEIGHT) {
    throw new Error(`Height must be an integer in 0..${MAX_HEIGHT}, got ${value}`);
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
export const OFF_MAP: CellData = Object.freeze({ height: height(1) });

/** Whether `c` lies on a map of this size. */
export function onMap(size: { readonly width: number; readonly depth: number }, c: Cell): boolean {
  return c.i >= 0 && c.i < size.width && c.j >= 0 && c.j < size.depth;
}

/** Never throws: out of bounds returns the off-map sentinel. */
export function cellAt(grid: Grid, c: Cell): CellData {
  if (!onMap(grid, c)) return OFF_MAP;
  return grid.cells[c.i]![c.j]!;
}

/** A deep copy that shares no mutable state with `grid`. */
export function copyGrid(grid: Grid): Grid {
  return { width: grid.width, depth: grid.depth, cells: grid.cells.map((row) => row.map((c) => ({ ...c }))) };
}

/** A Grid as a view carries it: one typed array per CellData field, Cell (i, j) at index `i * depth + j`. */
export interface PackedGrid {
  readonly width: number;
  readonly depth: number;
  readonly heights: Uint8Array;
}

/** Packs `grid` into fresh buffers, so a view can transfer them. */
export function packGrid(grid: Grid): PackedGrid {
  const heights = new Uint8Array(grid.width * grid.depth);
  grid.cells.forEach((row, i) => row.forEach((c, j) => (heights[i * grid.depth + j] = c.height)));
  return { width: grid.width, depth: grid.depth, heights };
}

/** `cellAt` for the receiving side of a view: never throws, and out of bounds returns the off-map sentinel. */
export function packedCellAt(packed: PackedGrid, c: Cell): CellData {
  if (!onMap(packed, c)) return OFF_MAP;
  return { height: height(packed.heights[c.i * packed.depth + c.j]!) };
}
