import { fc, test } from '@fast-check/vitest';
import { expect } from 'vitest';
import { createUnitIndex, hitsBlocking, unitsOverlap } from '../../src/sim/collision';
import { cell, position } from '../../src/sim/coords';
import { createMatch } from '../../src/sim/match';
import { MAX_STEP } from '../../src/sim/movement';
import { HEADING_STEPS, type Unit } from '../../src/sim/unit';
import { MAX_RADIUS, type UnitType, type UnitTypeRegistry } from '../../src/sim/unitType';
import { SMALLEST_RADIUS, lightestWeight } from '../fixtures/movement';
import { fixtureType, mover } from '../fixtures/registry';
import { human, level, world } from '../fixtures/world';

const radius = fc.integer({ min: SMALLEST_RADIUS, max: MAX_RADIUS });

/** The placements that fit, in order: each kept one penetrates no Blocking cell and overlaps no unit kept before it. */
function fitting<P extends { x: number; z: number }>(rows: string[], placements: readonly P[], radiusOf: (p: P) => number): P[] {
  const { grid } = level(rows);
  const kept: P[] = [];
  for (const p of placements) {
    const at = position(p.x, p.z);
    if (hitsBlocking(grid, at, radiusOf(p))) continue;
    if (kept.some((k) => unitsOverlap(at, radiusOf(p), position(k.x, k.z), radiusOf(k)))) continue;
    kept.push(p);
  }
  return kept;
}

const OPEN = Array(6).fill('......');
const coordinate = fc.integer({ min: -2000, max: 8000 });

/** Units on an open 6×6 Grid, then moves anywhere (off-map included) and queries, often right next to a unit. */
const indexScene = fc.record({
  radii: fc.array(radius, { minLength: 1, maxLength: 3 }),
  placements: fc.array(fc.record({ type: fc.nat(), x: fc.integer({ min: 0, max: 6000 }), z: fc.integer({ min: 0, max: 6000 }) }), {
    maxLength: 20,
  }),
  ops: fc.array(
    fc.oneof(
      fc.record({ kind: fc.constant('move' as const), unit: fc.nat(), x: coordinate, z: coordinate }),
      fc.record({ kind: fc.constant('query' as const), x: coordinate, z: coordinate, r: fc.integer({ min: 1, max: MAX_RADIUS }), self: fc.nat() }),
      fc.record({
        kind: fc.constant('near' as const),
        unit: fc.nat(),
        dx: fc.integer({ min: -2 * MAX_RADIUS, max: 2 * MAX_RADIUS }),
        dz: fc.integer({ min: -2 * MAX_RADIUS, max: 2 * MAX_RADIUS }),
        r: fc.integer({ min: 1, max: MAX_RADIUS }),
        self: fc.nat(),
      }),
    ),
    { maxLength: 80 },
  ),
});

test.prop([indexScene])('T20.9 broad-phase equivalence: on random scenes, the index returns the same result as brute force for every query', ({ radii, placements, ops }) => {
  const registry: UnitTypeRegistry = Object.fromEntries(radii.map((r, k) => [`T${k}`, fixtureType(`T${k}`, { collisionRadius: r, weight: lightestWeight(r) })]));
  const radiusOfType = (p: { type: number }) => radii[p.type % radii.length]!;
  const units = fitting(OPEN, placements, radiusOfType).map((p) => ({ typeId: `T${p.type % radii.length}`, factionId: 1, position: { x: p.x, z: p.z } }));
  const all = [...world(registry, OPEN, 1, units).units.byId.values()];
  const radiusOf = (u: Unit) => registry[u.typeId]!.collisionRadius;
  const index = createUnitIndex(all, radiusOf);
  const bruteForce = (x: number, z: number, r: number, self: number) =>
    all.some((u) => u.id !== self && unitsOverlap(position(x, z), r, u.position, radiusOf(u)));
  for (const op of ops) {
    // UnitId 0 names no unit: a query that excludes nothing.
    const self = 'self' in op ? op.self % (all.length + 1) : 0;
    if (op.kind === 'query') {
      expect(index.overlapsUnit(position(op.x, op.z), op.r, self), JSON.stringify(op)).toBe(bruteForce(op.x, op.z, op.r, self));
    } else if (all.length > 0) {
      const u = all[op.unit % all.length]!;
      if (op.kind === 'move') {
        index.move(u, position(op.x, op.z));
        expect(u.position).toEqual(position(op.x, op.z));
      } else {
        const [x, z] = [u.position.x + op.dx, u.position.z + op.dz];
        expect(index.overlapsUnit(position(x, z), op.r, self), JSON.stringify(op)).toBe(bruteForce(x, z, op.r, self));
      }
    }
  }
});

/**
 * A Grid up to 6×6 with random walls, and units of random radius, weight and maxSpeed, each its own type. A unit
 * heads for a random Cell (a wall included) or stays put. Placements that don't fit are dropped.
 */
const movementScene = fc
  .record({ width: fc.integer({ min: 1, max: 6 }), depth: fc.integer({ min: 1, max: 6 }) })
  .chain(({ width, depth }) =>
    fc.record({
      rows: fc.array(fc.array(fc.constantFrom('.', '.', '.', '#'), { minLength: depth, maxLength: depth }).map((r) => r.join('')), {
        minLength: width,
        maxLength: width,
      }),
      units: fc.array(
        fc.record({
          radius,
          extraWeight: fc.oneof(fc.integer({ min: 0, max: 3 }), fc.integer({ min: 0, max: 300 })),
          maxSpeed: fc.integer({ min: 0, max: 2 * MAX_STEP }),
          factionId: fc.integer({ min: 0, max: 2 }),
          x: fc.integer({ min: 0, max: 1000 * width }),
          z: fc.integer({ min: 0, max: 1000 * depth }),
          heading: fc.integer({ min: 0, max: HEADING_STEPS - 1 }),
          target: fc.option(fc.record({ i: fc.integer({ min: 0, max: width - 1 }), j: fc.integer({ min: 0, max: depth - 1 }) })),
        }),
        { maxLength: 8 },
      ),
    }),
  );

const TICKS = 40;

type MovementScene = typeof movementScene extends fc.Arbitrary<infer S> ? S : never;

/** Runs `scene` for TICKS Ticks, calling `check` with the Match's units and their types after every Tick. */
function runScene(
  { rows, units }: MovementScene,
  check: (units: readonly { position: Unit['position']; type: UnitType }[], tick: number) => void,
) {
  const kept = fitting(rows, units, (u) => u.radius);
  const registry: UnitTypeRegistry = Object.fromEntries(
    kept.map((u, k) => [
      `U${k}`,
      fixtureType(`U${k}`, {
        collisionRadius: u.radius,
        weight: lightestWeight(u.radius) + u.extraWeight,
        maxSpeed: () => u.maxSpeed,
        ...(u.target && { behavior: mover(cell(u.target.i, u.target.j)) }),
      }),
    ]),
  );
  const placements = kept.map((u, k) => ({ typeId: `U${k}`, factionId: u.factionId, position: { x: u.x, z: u.z }, heading: u.heading }));
  const match = createMatch(registry, level(rows, 2, placements), human(1, 2), 0);
  for (let t = 1; t <= TICKS; t++) {
    match.step();
    check(match.observerView().units.map((u) => ({ position: u.position, type: registry[u.typeId]! })), t);
  }
}

test.prop([movementScene])('T21.9 on random scenes, no tick ever ends with a unit penetrating a Blocking cell', (scene) => {
  const { grid } = level(scene.rows);
  runScene(scene, (units, t) => {
    for (const u of units) {
      expect(hitsBlocking(grid, u.position, u.type.collisionRadius), `${u.type.id} at Tick ${t}`).toBe(false);
    }
  });
});

test.prop([movementScene])('T21.10 on random scenes, no tick ever ends with an overlapping pair of units', (scene) => {
  runScene(scene, (units, t) => {
    units.forEach((a, k) => {
      for (const b of units.slice(k + 1)) {
        expect(unitsOverlap(a.position, a.type.collisionRadius, b.position, b.type.collisionRadius), `${a.type.id}, ${b.type.id} at Tick ${t}`).toBe(false);
      }
    });
  });
});
