import { fc, test } from '@fast-check/vitest';
import { describe, expect } from 'vitest';
import type { PathStyle } from '../../src/sim/behaviour';
import { type Cell, type Position, cell, cellOf, centerOf, position } from '../../src/sim/coords';
import { height } from '../../src/sim/grid';
import type { SimState } from '../../src/sim/match';
import { findRoute, pullString, sweepClear } from '../../src/sim/path';
import { MAX_RADIUS } from '../../src/sim/unitType';
import { type FactionView, buildFactionView } from '../../src/sim/view';
import { eyeRegistry as eyes } from '../fixtures/registry';
import { world } from '../fixtures/world';

/** The largest sight among the scenes' units, and the largest danger radius. */
const MAX_R = 3;

/** The largest width and depth of a scene's Grid. */
const MAX_SIZE = 9;

/**
 * A random scene: a Grid up to MAX_SIZE × MAX_SIZE with about a quarter of its cells Blocking; per cell a memory code (0–1 unexplored,
 * 2 remembered Blocking, 3–5 remembered walkable), stale or not; up to 8 units of factions 0..2 in distinct walkable
 * cells, anywhere inside their cell, each seeing 0..MAX_R cells, moving or not; and a query for the first one: a target
 * on the map or just off it, a PathStyle, a danger radius, a collision radius, and whether it is a stuck re-path.
 */
const scenes = fc
  .record({ width: fc.integer({ min: 1, max: MAX_SIZE }), depth: fc.integer({ min: 1, max: MAX_SIZE }) })
  .chain(({ width, depth }) => {
    const cells = width * depth;
    const cost = (min: number) => fc.oneof(fc.constant(min), fc.integer({ min, max: 3000 }));
    return fc.record({
      width: fc.constant(width),
      depth: fc.constant(depth),
      walls: fc.array(fc.integer({ min: 0, max: 3 }), { minLength: cells, maxLength: cells }),
      memory: fc.array(fc.integer({ min: 0, max: 5 }), { minLength: cells, maxLength: cells }),
      placements: fc.uniqueArray(
        fc.record({
          cell: fc.integer({ min: 0, max: cells - 1 }),
          r: fc.integer({ min: 0, max: MAX_R }),
          factionId: fc.integer({ min: 0, max: 2 }),
          // A radius-250 unit stays inside its cell, so it never penetrates a neighbour or overlaps another unit.
          dx: fc.integer({ min: -250, max: 250 }),
          dz: fc.integer({ min: -250, max: 250 }),
          moving: fc.boolean(),
        }),
        { selector: (p) => p.cell, minLength: 1, maxLength: 8 },
      ),
      target: fc.record({ i: fc.integer({ min: -1, max: width }), j: fc.integer({ min: -1, max: depth }) }),
      style: fc.record({ fogCost: cost(1), dangerCost: cost(0), crowdCost: cost(0) }),
      dangerRadius: fc.integer({ min: 0, max: MAX_R }),
      radius: fc.integer({ min: 1, max: MAX_RADIUS }),
      stuck: fc.boolean(),
    });
  });

type Scene = typeof scenes extends fc.Arbitrary<infer T> ? T : never;

/** The scene's Tick-0 state, with the pathing faction's Terrain memory as the scene says when `memory` is set. */
function load(scene: Scene, memory: boolean): SimState {
  const { width, depth, walls, placements } = scene;
  const occupied = new Set(placements.map((p) => p.cell));
  const rows = Array.from({ length: width }, (_, i) =>
    Array.from({ length: depth }, (_, j) => (walls[i * depth + j] === 0 && !occupied.has(i * depth + j) ? '#' : '.')).join(''),
  );
  const units = placements.map((p) => ({
    typeId: `Eye${p.r}`,
    factionId: p.factionId,
    position: { x: 1000 * Math.floor(p.cell / depth) + 500 + p.dx, z: 1000 * (p.cell % depth) + 500 + p.dz },
  }));
  const state = world(eyes, rows, 2, units);
  placements.forEach((p, k) => (state.units.byId.get(k + 1)!.speed = p.moving ? 1 : 0));
  if (memory) {
    const factionId = placements[0]!.factionId;
    const { heights, explored } = state.factions[factionId]!.terrainMemory;
    scene.memory.forEach((code, k) => {
      explored[k] = code >= 2 ? 1 : 0;
      heights[k] = code === 2 ? 1 : 0;
    });
    // As in a Match: each own unit's Cell is visible, so remembered as it is, walkable.
    for (const p of placements.filter((p) => p.factionId === factionId)) [explored[p.cell], heights[p.cell]] = [1, 0];
  }
  return state;
}

/** The scene's query on `state`: the pathing unit's faction view, and the arguments for findRoute. */
function query(scene: Scene, state: SimState) {
  const unit = state.units.byId.get(1)!;
  const view = buildFactionView(eyes, state, unit.factionId);
  const target = cell(scene.target.i, scene.target.j);
  const intent = { target, style: scene.style };
  return { view, unit, target, route: findRoute(view, { unit, intent, dangerRadius: scene.dangerRadius, stuck: scene.stuck }) };
}

/** [34] taken literally: whether Cell (i, j) is known Blocking to `view` (off-map included). */
function knownBlocking(view: FactionView, i: number, j: number): boolean {
  const { width, depth } = view.bounds;
  return i < 0 || i >= width || j < 0 || j >= depth || (view.memory.explored[i * depth + j] === 1 && view.memory.heights[i * depth + j]! >= 1);
}

/** Whether Cell (i, j) blocks a query. */
type Blocked = (i: number, j: number) => boolean;

/**
 * [34] taken literally: whether Cell (i, j) blocks `self`'s query, which starts at `start`: known Blocking, or, in a
 * stuck query, holding the centre of a stationary unit of the view other than `self`, unless it is `start`.
 */
function blockedFor(view: FactionView, self: number, stuck: boolean, start: Cell): Blocked {
  const held = (i: number, j: number) =>
    [...view.ownUnits, ...view.visibleOthers].some((u) => u.id !== self && u.speed === 0 && cellOf(u.position).i === i && cellOf(u.position).j === j);
  return (i, j) => knownBlocking(view, i, j) || (stuck && !(i === start.i && j === start.j) && held(i, j));
}

/** [34]'s cost of a step of length `b` into Cell (i, j), counting danger and crowd from the view's units by brute force. */
function stepCost(view: FactionView, self: number, style: PathStyle, R: number, i: number, j: number, b: number): number {
  const units = [...view.ownUnits, ...view.visibleOthers];
  const at = (u: (typeof units)[number]) => cellOf(u.position);
  const danger = units.filter((u) => u.factionId !== 0 && u.factionId !== view.factionId && (at(u).i - i) ** 2 + (at(u).j - j) ** 2 <= R * R).length;
  const crowd = units.filter((u) => u.id !== self && Math.abs(at(u).i - i) <= 1 && Math.abs(at(u).j - j) <= 1).length;
  const m = view.memory.explored[i * view.bounds.depth + j] ? 1000 : style.fogCost;
  return Math.floor((b * m) / 1000) + style.dangerCost * danger + style.crowdCost * crowd;
}

/** The cost of a legal step from `a` to the adjacent `b` (8-connected, no corner cutting, avoiding `blocked`), or null if it isn't one. */
function step(view: FactionView, self: number, style: PathStyle, R: number, a: Cell, b: Cell, blocked: Blocked): number | null {
  const [di, dj] = [b.i - a.i, b.j - a.j];
  if (Math.max(Math.abs(di), Math.abs(dj)) !== 1 || blocked(b.i, b.j)) return null;
  const diagonal = di !== 0 && dj !== 0;
  if (diagonal && (blocked(a.i + di, a.j) || blocked(a.i, a.j + dj))) return null;
  return stepCost(view, self, style, R, b.i, b.j, diagonal ? 1414 : 1000);
}

/** The oracle: a brute-force Dijkstra (linear scan for the next cell) from `from` to `target`; Infinity if unreachable. */
function dijkstra(view: FactionView, self: number, style: PathStyle, R: number, from: Cell, target: Cell, blocked: Blocked): number {
  const { width, depth } = view.bounds;
  if (blocked(target.i, target.j)) return Infinity;
  const dist = new Array<number>(width * depth).fill(Infinity);
  const done = new Array<boolean>(width * depth).fill(false);
  dist[from.i * depth + from.j] = 0;
  for (;;) {
    let k = -1;
    for (let x = 0; x < dist.length; x++) if (!done[x] && dist[x]! < Infinity && (k === -1 || dist[x]! < dist[k]!)) k = x;
    if (k === -1) return Infinity;
    done[k] = true;
    const a = cell(Math.floor(k / depth), k % depth);
    if (a.i === target.i && a.j === target.j) return dist[k]!;
    for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        const cost = step(view, self, style, R, a, cell(a.i + di, a.j + dj), blocked);
        if (cost !== null) dist[(a.i + di) * depth + a.j + dj] = Math.min(dist[(a.i + di) * depth + a.j + dj]!, dist[k]! + cost);
      }
    }
  }
}

/** `a / b ≤ c / d`, for `b, d > 0`. */
const atMost = ([a, b]: readonly [number, number], [c, d]: readonly [number, number]) => a * d <= c * b;

/** Whether the segment o → t touches the closed box [lo, hi]: Liang–Barsky clipping with exact fractions. */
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
 * [34]'s sweep taken literally, as the oracle: no known Blocking cell anywhere on the map or in the off-map ring
 * around it lies at distance < r from the segment. Disjoint, they are nearest at an end of the segment (clamped to the
 * square) or at a corner of the square (clamped onto the segment), compared as exact fractions.
 */
function oracleSweepClear(view: FactionView, a: Position, b: Position, r: number): boolean {
  const r2 = BigInt(r * r);
  for (let i = -1; i <= view.bounds.width; i++) {
    for (let j = -1; j <= view.bounds.depth; j++) {
      if (!knownBlocking(view, i, j)) continue;
      const [x0, z0, x1, z1] = [1000 * i, 1000 * j, 1000 * i + 1000, 1000 * j + 1000];
      if (segmentTouchesBox([a.x, a.z], [b.x, b.z], [x0, z0], [x1, z1])) return false;
      for (const p of [a, b]) {
        const ex = p.x - Math.min(Math.max(p.x, x0), x1);
        const ez = p.z - Math.min(Math.max(p.z, z0), z1);
        if (BigInt(ex * ex + ez * ez) < r2) return false;
      }
      const [dx, dz] = [b.x - a.x, b.z - a.z];
      const dd = dx * dx + dz * dz;
      for (const [qx, qz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]] as const) {
        const [wx, wz] = [qx - a.x, qz - a.z];
        const t = wx * dx + wz * dz;
        if (dd === 0 || t <= 0 || t >= dd) continue; // nearest at an end: covered above
        if (BigInt(wx * dz - wz * dx) ** 2n < r2 * BigInt(dd)) return false;
      }
    }
  }
  return true;
}

describe('pathfinder properties', () => {
  test.prop([scenes])('T34.18 on random memories, PathStyles and unit placements, the route cost equals a brute-force Dijkstra’s', (scene) => {
    const { view, unit, target, route } = query(scene, load(scene, true));
    const blocked = blockedFor(view, unit.id, scene.stuck, cellOf(unit.position));
    const best = dijkstra(view, unit.id, scene.style, scene.dangerRadius, cellOf(unit.position), target, blocked);
    if (route.cells === null) {
      expect(best).toBe(Infinity);
      return;
    }
    expect(route.cells[0]).toEqual(cellOf(unit.position));
    expect(route.cells.at(-1)).toEqual(target);
    let cost = 0;
    for (let k = 1; k < route.cells.length; k++) {
      const s = step(view, unit.id, scene.style, scene.dangerRadius, route.cells[k - 1]!, route.cells[k]!, blocked);
      expect(s, `step ${k}`).not.toBeNull();
      cost += s!;
    }
    expect(cost).toBe(best);
    expect(route.cost).toBe(best);
  });

  test.prop([scenes])('T34.19 on random maps, no query expands more than width × depth cells', (scene) => {
    const { route } = query(scene, load(scene, true));
    expect(route.expanded).toBeLessThanOrEqual(scene.width * scene.depth);
  });

  test.prop([scenes])('T34.20 every consecutive waypoint pair of a path is sweep-clear against the memory it was built on', (scene) => {
    const { view, unit, target, route } = query(scene, load(scene, true));
    fc.pre(route.cells !== null);
    const path = pullString(view, route.cells!, scene.radius);
    expect(path.at(-1)).toEqual(target);
    const points = [cellOf(unit.position), ...path].map(centerOf);
    for (let k = 1; k < points.length; k++) {
      expect(oracleSweepClear(view, points[k - 1]!, points[k]!, scene.radius), `waypoint ${k}`).toBe(true);
    }
    // The waypoints are later route cells, in route order; a one-cell route's path is that cell, the target.
    const indices = path.map((c) => route.cells!.findIndex((r) => r.i === c.i && r.j === c.j));
    const first = route.cells!.length === 1 ? 0 : 1;
    expect(indices.every((k, n) => k >= (n === 0 ? first : indices[n - 1]! + 1))).toBe(true);
  });

  test.prop([scenes, fc.array(fc.integer({ min: 0, max: 1 }), { minLength: MAX_SIZE ** 2, maxLength: MAX_SIZE ** 2 })])(
    'T34.21 no leak: changing a faction’s unexplored live cells arbitrarily never changes its units’ routes or paths',
    (scene, heights) => {
      const state = load(scene, false);
      const before = query(scene, state);
      const { explored } = state.factions[before.unit.factionId]!.terrainMemory;
      const occupied = new Set(scene.placements.map((p) => p.cell));
      state.grid.cells.forEach((row, i) =>
        row.forEach((data, j) => {
          const k = i * scene.depth + j;
          if (!explored[k] && !occupied.has(k)) data.height = height(heights[k]!);
        }),
      );
      const after = query(scene, state);
      // Opening or closing a cell nobody has seen can change Line of sight, and with it which units are visible: that
      // is fog working, not the pathfinder leaking, so such scenes say nothing here.
      fc.pre(after.view.visible.every((v, k) => v === before.view.visible[k]));
      expect(after.route).toEqual(before.route);
      if (before.route.cells !== null) {
        expect(pullString(after.view, before.route.cells, scene.radius)).toEqual(pullString(before.view, before.route.cells, scene.radius));
      }
    },
  );

  test.prop([scenes, fc.array(fc.integer({ min: 0, max: 10_000 }), { minLength: 4, maxLength: 4 })])(
    'the sweep equals the brute-force sweep over every cell, on random memories, segments and radii',
    (scene, [ax, az, bx, bz]) => {
      const { view } = query(scene, load(scene, true));
      // Each end anywhere on the map, edges included, in steps of a tenth of a sub-unit per cell.
      const a = position(Math.floor((ax! * scene.width) / 10), Math.floor((az! * scene.depth) / 10));
      const b = position(Math.floor((bx! * scene.width) / 10), Math.floor((bz! * scene.depth) / 10));
      expect(sweepClear(view, a, b, scene.radius)).toBe(oracleSweepClear(view, a, b, scene.radius));
    },
  );
});
