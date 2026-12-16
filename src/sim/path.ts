import type { MoveIntent, PathStyle } from './behaviour';
import { circleHitsCell } from './collision';
import type { FactionId } from './config';
import { type Cell, type Position, SUB_UNITS, cell, cellOf, centerOf } from './coords';
import type { Faction } from './faction';
import { sightRange } from './fog';
import type { SimState } from './match';
import { MoveOutcome, type Unit, type UnitId } from './unit';
import type { UnitType, UnitTypeRegistry } from './unitType';
import { type FactionView, buildFactionView } from './view';

/** Consecutive rejected steps after which a unit is stuck and re-paths ([19], [34]). Tuning. */
export const BLOCKED_REPATH_TICKS = 10;

/** How near, in cells, a unit's remaining path must pass a Terrain memory change for it to re-path ([34]). Tuning. */
export const REPATH_RADIUS = 2;

/**
 * Writes `intent`, or null to cancel, as `unit`'s MoveIntent, a copy: from a committed result, or a Crown's Player
 * ([59]). It empties `moveOutcome`, and sets `repathPending` if it routes differently from the current intent ([34]).
 */
export function setMoveIntent(unit: Unit, intent: MoveIntent | null): void {
  if (!sameRoute(unit.moveIntent, intent)) unit.repathPending = true;
  unit.moveIntent = structuredClone(intent);
  unit.moveOutcome = null;
}

/**
 * Two intents plan the same Path: both null, or the same target and PathStyle ([34]). `fitRadius` only affects arrival,
 * and `useMaxSpeed` only the speed cap ([58]).
 */
function sameRoute(a: MoveIntent | null, b: MoveIntent | null): boolean {
  if (!a || !b) return a === b;
  const [s, t] = [a.style, b.style];
  return (
    a.target.i === b.target.i &&
    a.target.j === b.target.j &&
    s.fogCost === t.fogCost &&
    s.dangerCost === t.dangerCost &&
    s.crowdCost === t.crowdCost
  );
}

/**
 * The Pathing phase ([34], ADR 0014): each unit with `repathPending`, in ascending UnitId, has the flag cleared and,
 * with an intent, gets a fresh Path planned on its faction's view of the state at the start of the phase, and its
 * `blockedTicks` reset; without one, its Path is just emptied. No route ends the intent `Unreachable`. A unit whose
 * `blockedTicks` reached `BLOCKED_REPATH_TICKS` is stuck, whatever else set its flag: its query is a stuck one.
 */
export function pathUnits(registry: UnitTypeRegistry, state: SimState): void {
  // Pathing moves no unit and changes no speed, and queries read nothing else of units, so a view built on first use
  // routes as one built at the start of the phase.
  const views = new Map<FactionId, FactionView>();
  for (const unit of state.units.byId.values()) {
    if (!unit.repathPending) continue;
    unit.repathPending = false;
    const intent = unit.moveIntent;
    if (!intent) {
      unit.path = [];
      continue;
    }
    const stuck = unit.blockedTicks >= BLOCKED_REPATH_TICKS;
    unit.blockedTicks = 0;
    const type = registry[unit.typeId]!;
    const faction = state.factions[unit.factionId]!;
    let view = views.get(faction.id);
    if (!view) views.set(faction.id, (view = buildFactionView(registry, state, faction.id)));
    const route = findRoute(view, { unit, intent, dangerRadius: dangerRadius(type, unit, faction), stuck });
    if (route.cells) {
      unit.path = pullString(view, route.cells, type.collisionRadius);
    } else {
      unit.moveIntent = null;
      unit.path = [];
      unit.moveOutcome = MoveOutcome.Unreachable;
    }
  }
}

/**
 * The Terrain memory trigger ([34]): sets `repathPending` on each unit whose remaining path passes within
 * REPATH_RADIUS cells of a cell in `flipped`, by FactionId, as the end-of-Tick refresh returns them for its faction.
 * The remaining path is the polyline from the unit's Position through its waypoints' centres; within is the sweep
 * predicate at REPATH_RADIUS cells, so some point of the cell lies nearer than that. A unit with no Path has none.
 */
export function repathOnTerrainChange(state: SimState, flipped: readonly (readonly Cell[])[]): void {
  const reach = REPATH_RADIUS * SUB_UNITS;
  for (const unit of state.units.byId.values()) {
    const cells = flipped[unit.factionId]!;
    let from = unit.position;
    for (const waypoint of unit.path) {
      const to = centerOf(waypoint);
      if (cells.some((c) => sweepHits(from, to, reach, c))) {
        unit.repathPending = true;
        break;
      }
      from = to;
    }
  }
}

/**
 * How far from a cell, in cells, a hostile unit makes it dangerous for `unit` to step into ([34]): for now its
 * `sightRange`, so a later rule (such as weapon ranges) has one place to land.
 */
export function dangerRadius(type: UnitType, unit: Unit, faction: Faction): number {
  return sightRange(type, unit, faction);
}

/** What a faction knows of the terrain ([34], ADR 0014): its Terrain memory on the public map bounds, never the live Grid. */
export type KnownTerrain = Pick<FactionView, 'bounds' | 'memory'>;

/**
 * Cell (i, j) is known Blocking: off the map, or remembered at height ≥ 1. An unexplored cell is passable ([34]).
 * Reads the arrays directly rather than through `cellAt`, which allocates, since searches and sweeps call it per cell.
 */
function blocks({ bounds, memory }: KnownTerrain, i: number, j: number): boolean {
  if (i < 0 || i >= bounds.width || j < 0 || j >= bounds.depth) return true;
  const k = i * bounds.depth + j;
  return memory.explored[k] === 1 && memory.heights[k]! >= 1;
}

/**
 * A circle of radius `r` moved along the segment a → b touches no known Blocking cell ([34]): at no point of the
 * segment does it penetrate one, by [21]'s exact circle-vs-square predicate (strict, so touching is legal).
 * Unexplored cells are always clear; off-map cells block. Candidates are walked column by column from a's end.
 */
export function sweepClear(known: KnownTerrain, a: Position, b: Position, r: number): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const [xLow, xHigh] = [Math.min(a.x, b.x), Math.max(a.x, b.x)];
  const [first, last] = [cellIndex(xLow - r), cellIndex(xHigh + r)];
  const step = dx < 0 ? -1 : 1;
  for (let i = step > 0 ? first : last; i >= first && i <= last; i += step) {
    // The segment's Z range over the column's X span widened by r, rounded outward, then widened by r.
    const x0 = Math.max(xLow, SUB_UNITS * i - r);
    const x1 = Math.min(xHigh, SUB_UNITS * (i + 1) + r);
    const zAt = (x: number, round: (v: number) => number) => a.z + round((dz * (x - a.x)) / dx);
    const [zLow, zHigh] =
      dx === 0
        ? [Math.min(a.z, b.z), Math.max(a.z, b.z)]
        : [Math.min(zAt(x0, Math.floor), zAt(x1, Math.floor)), Math.max(zAt(x0, Math.ceil), zAt(x1, Math.ceil))];
    for (let j = cellIndex(zLow - r); j <= cellIndex(zHigh + r); j++) {
      if (blocks(known, i, j) && sweepHits(a, b, r, cell(i, j))) return false;
    }
  }
  return true;
}

/**
 * The Cell index along one axis of sub-unit coordinate `v`: floor toward −∞. With `zAt`'s, these are the only divisions;
 * they only bound the candidates, and are exact on maps up to 4096 cells: a quotient off an integer is off by at least
 * 1 / divisor, far above a double's error at these magnitudes.
 */
const cellIndex = (v: number) => Math.floor(v / SUB_UNITS);

/**
 * A circle of radius `r` moved along a → b penetrates Cell c's square somewhere: within distance < r of it. Disjoint, a
 * segment and a square are nearest at an end of the segment or at a corner of the square. Integers throughout; the one
 * product that can pass 2^53 on a long segment is compared as BigInt.
 */
function sweepHits(a: Position, b: Position, r: number, c: Cell): boolean {
  if (circleHitsCell(a, r, c) || circleHitsCell(b, r, c)) return true;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const length2 = dx * dx + dz * dz;
  const [x0, z0] = [SUB_UNITS * c.i, SUB_UNITS * c.j];
  let below = 0;
  let above = 0;
  for (const [px, pz] of [[x0, z0], [x0 + SUB_UNITS, z0], [x0, z0 + SUB_UNITS], [x0 + SUB_UNITS, z0 + SUB_UNITS]] as const) {
    // |d| times the corner's signed distance from the line, and |d|² times where it projects along the segment.
    const side = dx * (pz - a.z) - dz * (px - a.x);
    const along = dx * (px - a.x) + dz * (pz - a.z);
    if (along > 0 && along < length2 && BigInt(side) ** 2n < BigInt(r * r) * BigInt(length2)) return true;
    if (side < 0) below++;
    if (side > 0) above++;
  }
  // The segment crosses the closed square: the line has corners on both sides or on it, and the bounding boxes overlap.
  const boxesOverlap =
    Math.min(a.x, b.x) <= x0 + SUB_UNITS && Math.max(a.x, b.x) >= x0 && Math.min(a.z, b.z) <= z0 + SUB_UNITS && Math.max(a.z, b.z) >= z0;
  return below < 4 && above < 4 && boxesOverlap;
}

/**
 * `route` reduced to its turning points ([34]): from the route's first Cell, keep the farthest later route Cell whose
 * segment from the last kept one, centre to centre, is sweep-clear for `radius`, until the target. The path leaves the
 * first Cell out and ends at the target, which is the whole path when the route is one Cell.
 */
export function pullString(known: KnownTerrain, route: readonly Cell[], radius: number): Cell[] {
  const last = route.length - 1;
  const path: Cell[] = [];
  let kept = 0;
  do {
    // A route step needs no check: radius < 500 and no corner cutting keep every step sweep-clear.
    let next = last;
    while (next > kept + 1 && !sweepClear(known, centerOf(route[kept]!), centerOf(route[next]!), radius)) next--;
    path.push(route[next]!);
    kept = next;
  } while (kept < last);
  return path;
}

/** A step's length `b`, orthogonal and diagonal ([34]). */
const ORTHOGONAL = 1000;
const DIAGONAL = 1414;

/** The 8 neighbours. */
const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

/** `floor(b · m / 1000)`: a step of length `b` into a cell of per-mille multiplier `m` ([34]). */
const scaled = (b: number, m: number) => Math.floor((b * m) / 1000);

export interface RouteQuery {
  /** The pathing unit, one of the view's own units: the route starts at its Cell, and it never counts as crowd. */
  readonly unit: Pick<Unit, 'id' | 'position'>;
  readonly intent: Pick<MoveIntent, 'target' | 'style'>;
  /** The unit's `dangerRadius`, in cells. */
  readonly dangerRadius: number;
  /**
   * A stuck re-path ([34]): a Cell holding the centre of a stationary (speed 0) other unit in the view also blocks,
   * the unit's own Cell aside. These obstacles shape the route only: string-pulling still sweeps terrain alone.
   */
  readonly stuck?: boolean;
}

/** A query's outcome: how many cells it expanded, and the route with its cost, or null if unreachable as far as the faction knows. */
export type Route = { readonly expanded: number } & ({ readonly cells: Cell[]; readonly cost: number } | { readonly cells: null });

/**
 * A minimum-cost route ([34]) for `query.unit` to its target on `view`'s Terrain memory: 8-connected, with no corner
 * cutting, from the unit's Cell to the target, both included. A step into Cell c costs
 * `floor(b · m(c) / 1000) + dangerCost · danger(c) + crowdCost · crowd(c)`, where `m(c)` is `fogCost` for an unexplored
 * cell and 1000 otherwise. A known Blocking target, or in a stuck query a held one (overcrowded), is unreachable at once.
 *
 * A* with a consistent heuristic, so each cell is expanded at most once, which is asserted: at most `width × depth`.
 */
export function findRoute(view: FactionView, { unit, intent: { target, style }, dangerRadius, stuck = false }: RouteQuery): Route {
  const { depth } = view.bounds;
  const size = view.bounds.width * depth;
  const start = cellOf(unit.position);
  const held = new Uint8Array(size);
  if (stuck) {
    for (const u of [...view.ownUnits, ...view.visibleOthers]) {
      const c = cellOf(u.position);
      if (u.id !== unit.id && u.speed === 0) held[c.i * depth + c.j] = 1;
    }
    held[start.i * depth + start.j] = 0;
  }
  // Known Blocking, or held by a stationary unit in a stuck query; `blocks` rules out off-map before the index.
  const blocked = (i: number, j: number) => blocks(view, i, j) || held[i * depth + j] === 1;
  if (blocked(target.i, target.j)) return { cells: null, expanded: 0 };
  const { explored } = view.memory;
  const unitCost = unitCosts(view, unit.id, style, dangerRadius);
  // Octile distance at the cheapest step costs: consistent, since every step costs at least that ([34]).
  const cheapest = Math.min(1000, style.fogCost);
  const [hOrthogonal, hDiagonal] = [scaled(ORTHOGONAL, cheapest), scaled(DIAGONAL, cheapest)];
  const estimate = (i: number, j: number) => {
    const di = Math.abs(i - target.i);
    const dj = Math.abs(j - target.j);
    return hDiagonal * Math.min(di, dj) + hOrthogonal * Math.abs(di - dj);
  };
  const best = new Float64Array(size).fill(Infinity);
  const from = new Int32Array(size).fill(-1);
  const closed = new Uint8Array(size);
  const open: Entry[] = [];
  best[start.i * depth + start.j] = 0;
  push(open, { i: start.i, j: start.j, g: 0, h: estimate(start.i, start.j) });
  let expanded = 0;
  while (open.length > 0) {
    const { i, j, g } = pop(open);
    const k = i * depth + j;
    if (g > best[k]!) continue;
    /* v8 ignore next -- @preserve unreachable: the heuristic is consistent, so no closed cell gets cheaper ([34]) */
    if (closed[k]) throw new Error(`pathfinder: Cell (${i}, ${j}) expanded twice`);
    closed[k] = 1;
    expanded++;
    if (i === target.i && j === target.j) return { cells: walkBack(from, k, depth), cost: g, expanded };
    for (const [di, dj] of STEPS) {
      const [ni, nj] = [i + di, j + dj];
      const diagonal = di !== 0 && dj !== 0;
      if (blocked(ni, nj) || (diagonal && (blocked(ni, j) || blocked(i, nj)))) continue;
      const nk = ni * depth + nj;
      const cost = g + scaled(diagonal ? DIAGONAL : ORTHOGONAL, explored[nk] ? 1000 : style.fogCost) + unitCost[nk]!;
      if (cost < best[nk]!) {
        best[nk] = cost;
        from[nk] = k;
        push(open, { i: ni, j: nj, g: cost, h: estimate(ni, nj) });
      }
    }
  }
  return { cells: null, expanded };
}

/**
 * `dangerCost · danger(c) + crowdCost · crowd(c)` for every Cell c of `view`, from the units in it ([34]):
 * - danger(c): the hostile units (of a player faction other than the view's) whose Cell lies within
 *   `di² + dj² ≤ R²` of c. Neutral units are never hostile; to a Neutral, every player unit is.
 * - crowd(c): the units other than `self` whose Cell lies in the 3×3 block around c, own included, moving or not.
 * Both discs are symmetric, so each unit adds to the cells around its own Cell.
 */
function unitCosts(view: FactionView, self: UnitId, style: PathStyle, R: number): Float64Array {
  const { width, depth } = view.bounds;
  const costs = new Float64Array(width * depth);
  const spread = (c: Cell, reach: number, inside: (di: number, dj: number) => boolean, amount: number) => {
    for (let i = Math.max(0, c.i - reach); i <= Math.min(width - 1, c.i + reach); i++) {
      for (let j = Math.max(0, c.j - reach); j <= Math.min(depth - 1, c.j + reach); j++) {
        if (inside(i - c.i, j - c.j)) costs[i * depth + j]! += amount;
      }
    }
  };
  for (const u of [...view.ownUnits, ...view.visibleOthers]) {
    const c = cellOf(u.position);
    if (u.id !== self) spread(c, 1, () => true, style.crowdCost);
    if (u.factionId !== 0 && u.factionId !== view.factionId) spread(c, R, (di, dj) => di * di + dj * dj <= R * R, style.dangerCost);
  }
  return costs;
}

/** The cells from the start to index `k`, following `from`. */
function walkBack(from: Int32Array, k: number, depth: number): Cell[] {
  const cells: Cell[] = [];
  for (let at = k; at !== -1; at = from[at]!) cells.push(cell(Math.floor(at / depth), at % depth));
  return cells.reverse();
}

/** An open-list entry: Cell (i, j) reached at cost `g`, `h` from the target. */
interface Entry {
  readonly i: number;
  readonly j: number;
  readonly g: number;
  readonly h: number;
}

/** Lower f = g + h first; of equal f, the one nearer the target. */
function before(a: Entry, b: Entry): boolean {
  return a.g + a.h < b.g + b.h || (a.g + a.h === b.g + b.h && a.h < b.h);
}

/** Binary min-heap insert. */
function push(heap: Entry[], entry: Entry): void {
  heap.push(entry);
  for (let c = heap.length - 1; c > 0; ) {
    const p = (c - 1) >> 1;
    if (!before(heap[c]!, heap[p]!)) break;
    [heap[c], heap[p]] = [heap[p]!, heap[c]!];
    c = p;
  }
}

/** Binary min-heap removal of the first entry; `heap` is not empty. */
function pop(heap: Entry[]): Entry {
  const top = heap[0]!;
  const last = heap.pop()!;
  if (heap.length === 0) return top;
  heap[0] = last;
  for (let p = 0; ; ) {
    const [l, r] = [2 * p + 1, 2 * p + 2];
    let m = p;
    if (l < heap.length && before(heap[l]!, heap[m]!)) m = l;
    if (r < heap.length && before(heap[r]!, heap[m]!)) m = r;
    if (m === p) return top;
    [heap[m], heap[p]] = [heap[p]!, heap[m]!];
    p = m;
  }
}
