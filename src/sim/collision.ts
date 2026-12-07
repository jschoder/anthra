import { type Cell, type Position, SUB_UNITS, cell, cellOf, position } from './coords';
import { type Grid, cellAt } from './grid';

/** Units of radii `ra` and `rb` at `a` and `b` overlap: strict, so touching is legal ([20]). Every pair blocks, whatever the faction. */
export function unitsOverlap(a: Position, ra: number, b: Position, rb: number): boolean {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  const reach = ra + rb;
  return dx * dx + dz * dz < reach * reach;
}

/** A circle of radius `r` at `p` penetrates Cell `c`'s square: exact closest point, strict, so touching is legal ([21]). */
export function circleHitsCell(p: Position, r: number, c: Cell): boolean {
  const dx = p.x - Math.min(Math.max(p.x, SUB_UNITS * c.i), SUB_UNITS * (c.i + 1));
  const dz = p.z - Math.min(Math.max(p.z, SUB_UNITS * c.j), SUB_UNITS * (c.j + 1));
  return dx * dx + dz * dz < r * r;
}

/**
 * A circle of radius `r` at `p` penetrates a Blocking cell (height ≥ 1) of `grid`, off-map included ([21]).
 * Candidates are the cells under the circle's bounding box: at most 3×3, since `r ≤ MAX_RADIUS`.
 */
export function hitsBlocking(grid: Grid, p: Position, r: number): boolean {
  const low = cellOf(position(p.x - r, p.z - r));
  const high = cellOf(position(p.x + r, p.z + r));
  for (let i = low.i; i <= high.i; i++) {
    for (let j = low.j; j <= high.j; j++) {
      const c = cell(i, j);
      if (cellAt(grid, c).height >= 1 && circleHitsCell(p, r, c)) return true;
    }
  }
  return false;
}
