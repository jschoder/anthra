import { type Cell, type Position, SUB_UNITS, cell, cellOf, position } from './coords';
import { type Grid, cellAt } from './grid';
import type { Unit, UnitId } from './unit';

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

/**
 * The broad phase for unit-vs-unit queries ([20]). Contract only: every query returns what a brute-force scan over
 * the units would, and each `move` shows in the very next query, since units move one by one.
 */
export interface UnitIndex {
  /** A circle of radius `r` (≤ MAX_RADIUS) at `p` overlaps a unit other than `self` ([20]). */
  overlapsUnit(p: Position, r: number, self: UnitId): boolean;
  /** Moves `unit` to `to`: sets its Position and re-files it. */
  move(unit: Unit, to: Position): void;
}

/**
 * Files `units` by Cell. A query reads the 3×3 Cells around its point: radii are at most MAX_RADIUS, so an
 * overlapping unit's centre is under 1000 sub-units away. `radiusOf` gives a unit's `collisionRadius`.
 */
export function createUnitIndex(units: Iterable<Unit>, radiusOf: (unit: Unit) => number): UnitIndex {
  const buckets = new Map<number, Unit[]>();
  const fileUnit = (unit: Unit) => {
    const key = keyOf(cellOf(unit.position));
    const bucket = buckets.get(key);
    if (bucket) bucket.push(unit);
    else buckets.set(key, [unit]);
  };
  for (const unit of units) fileUnit(unit);
  return {
    overlapsUnit(p, r, self) {
      const c = cellOf(p);
      for (let i = c.i - 1; i <= c.i + 1; i++) {
        for (let j = c.j - 1; j <= c.j + 1; j++) {
          for (const other of buckets.get(keyOf(cell(i, j))) ?? []) {
            if (other.id !== self && unitsOverlap(p, r, other.position, radiusOf(other))) return true;
          }
        }
      }
      return false;
    },
    move(unit, to) {
      const from = keyOf(cellOf(unit.position));
      unit.position = to;
      if (keyOf(cellOf(to)) === from) return;
      const bucket = buckets.get(from)!;
      bucket.splice(bucket.indexOf(unit), 1);
      fileUnit(unit);
    },
  };
}

/** A bucket key for a Cell. Two Cells sharing a key would only add candidates, which the exact predicate filters. */
function keyOf({ i, j }: Cell): number {
  return i * 65536 + j;
}
