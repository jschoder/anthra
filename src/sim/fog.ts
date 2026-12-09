import type { FactionId } from './config';
import { type Cell, cell, cellOf } from './coords';
import type { Faction } from './faction';
import type { Grid } from './grid';
import type { SimState } from './match';
import type { Unit } from './unit';
import type { UnitType, UnitTypeRegistry } from './unitType';

/** The type's `sightRange` for `unit`, in whole cells; throws unless it is an integer ≥ 0 ([25]). */
export function sightRange(type: UnitType, unit: Unit, faction: Faction): number {
  const value = type.sightRange(unit, faction);
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`unitTypes.${type.id}.sightRange: expected an integer ≥ 0, got ${value}`);
  return value;
}

/**
 * Line of sight ([25]): no Blocking cell other than the two ends touches the closed segment between the centres of
 * Cells (oi, oj) and (ti, tj), edges and corners included. Both ends are on the map, so the candidates are the cells
 * under the segment's bounding box, all on the map. In doubled coordinates every centre and corner is an integer.
 */
function lineOfSight(grid: Grid, oi: number, oj: number, ti: number, tj: number): boolean {
  const di = ti - oi;
  const dj = tj - oj;
  for (let a = Math.min(oi, ti); a <= Math.max(oi, ti); a++) {
    for (let b = Math.min(oj, tj); b <= Math.max(oj, tj); b++) {
      if ((a === oi && b === oj) || (a === ti && b === tj) || grid.cells[a]![b]!.height < 1) continue;
      // Which side of the segment each corner of the square [2a, 2a+2] × [2b, 2b+2] lies on, relative to the origin
      // centre (2oi+1, 2oj+1), halved: the corners give side, side + 2di, side − 2dj and side + 2di − 2dj. The square
      // overlaps the segment's bounding box, so the segment touches it unless all four lie strictly on one side.
      const side = di * (2 * (b - oj) - 1) - dj * (2 * (a - oi) - 1);
      if (side + 2 * Math.min(0, di) - 2 * Math.max(0, dj) <= 0 && side + 2 * Math.max(0, di) - 2 * Math.min(0, dj) >= 0) return false;
    }
  }
  return true;
}

/**
 * The Visible set of `factionId` in `state` ([25]): the union over its units of the cells within `sightRange` of the
 * unit's Cell (a disc `di² + dj² ≤ R²` from the Cell's centre, whatever the Position or Heading) that are in Line of
 * sight. Units never block sight. Derived, never stored: 1 at index `i * depth + j` for each visible Cell (i, j).
 */
export function visibleSet(registry: UnitTypeRegistry, state: SimState, factionId: FactionId): Uint8Array {
  const { grid } = state;
  const visible = new Uint8Array(grid.width * grid.depth);
  const faction = state.factions[factionId]!;
  // Observers in one Cell with one range see the same cells.
  const done = new Set<string>();
  for (const unit of state.units.byId.values()) {
    if (unit.factionId !== factionId) continue;
    const r = sightRange(registry[unit.typeId]!, unit, faction);
    const { i: oi, j: oj } = cellOf(unit.position);
    const key = `${oi},${oj},${r}`;
    if (done.has(key)) continue;
    done.add(key);
    for (let i = Math.max(0, oi - r); i <= Math.min(grid.width - 1, oi + r); i++) {
      for (let j = Math.max(0, oj - r); j <= Math.min(grid.depth - 1, oj + r); j++) {
        const k = i * grid.depth + j;
        if (!visible[k] && (i - oi) ** 2 + (j - oj) ** 2 <= r * r && lineOfSight(grid, oi, oj, i, j)) visible[k] = 1;
      }
    }
  }
  return visible;
}

/**
 * The Terrain memory refresh ([26]): every faction remembers the live terrain of each cell in its Visible set. Returns,
 * by FactionId, the cells whose remembered Blocking flipped, for the re-path trigger ([34]): unexplored or walkable
 * before and Blocking now, or Blocking before and walkable now. Unexplored → walkable is no flip: both are passable.
 */
export function refreshTerrainMemory(registry: UnitTypeRegistry, state: SimState): Cell[][] {
  const { grid } = state;
  return state.factions.map((faction) => {
    const visible = visibleSet(registry, state, faction.id);
    const { heights, explored } = faction.terrainMemory;
    const flipped: Cell[] = [];
    grid.cells.forEach((row, i) =>
      row.forEach((data, j) => {
        const k = i * grid.depth + j;
        if (visible[k]) {
          if ((data.height >= 1) !== (explored[k] === 1 && heights[k]! >= 1)) flipped.push(cell(i, j));
          heights[k] = data.height;
          explored[k] = 1;
        }
      }),
    );
    return flipped;
  });
}
