import { fc, test } from '@fast-check/vitest';
import { expect } from 'vitest';
import { cell, cellOf, centerOf } from '../../src/sim/coords';
import { createMatch } from '../../src/sim/match';
import { MAX_STEP } from '../../src/sim/movement';
import { HEADING_STEPS, MoveOutcome } from '../../src/sim/unit';
import { arrivalBudget, firstUnit, lightestWeight, ticksToOutcome } from '../fixtures/movement';
import { fixtureType, mover } from '../fixtures/registry';
import { level } from '../fixtures/world';

const RADIUS = 250;

/** An open Grid up to 6×6, a start Position the unit fits at, a Heading, a target Cell, and a legal weight and maxSpeed. */
const scene = fc
  .record({ width: fc.integer({ min: 1, max: 6 }), depth: fc.integer({ min: 1, max: 6 }) })
  .chain(({ width, depth }) =>
    fc.record({
      width: fc.constant(width),
      depth: fc.constant(depth),
      x: fc.integer({ min: RADIUS, max: 1000 * width - RADIUS }),
      z: fc.integer({ min: RADIUS, max: 1000 * depth - RADIUS }),
      heading: fc.integer({ min: 0, max: HEADING_STEPS - 1 }),
      target: fc.record({ i: fc.integer({ min: 0, max: width - 1 }), j: fc.integer({ min: 0, max: depth - 1 }) }),
      weight: fc.oneof(fc.integer({ min: lightestWeight(RADIUS), max: 30 }), fc.integer({ min: lightestWeight(RADIUS), max: 2000 })),
      maxSpeed: fc.integer({ min: 10, max: 2 * MAX_STEP }),
    }),
  );

/** A light unit just off its target's centre, which circles it forever if stopTurnAngle may exceed a quarter turn. */
const orbiter = { width: 1, depth: 1, x: 488, z: 453, heading: 0, target: { i: 0, j: 0 }, weight: 6, maxSpeed: 71 };

test.prop([scene], { examples: [[orbiter]] })(
  'a scripted fixture mover reaches any reachable open-field target: Arrived at rest in the target cell, within a bounded tick count',
  ({ width, depth, x, z, heading, target, weight, maxSpeed }) => {
    const type = fixtureType('Mover', { collisionRadius: RADIUS, weight, maxSpeed: () => maxSpeed, behavior: mover(cell(target.i, target.j)) });
    const units = [{ typeId: 'Mover', factionId: 1, position: { x, z }, heading }];
    const match = createMatch({ Mover: type }, level(Array(width).fill('.'.repeat(depth)), 1, units), { factions: [{ id: 1, player: 'human' }] }, 0);
    const goal = centerOf(cell(target.i, target.j));
    const dist = Math.ceil(Math.hypot(goal.x - x, goal.z - z));
    const limit = arrivalBudget(weight, Math.min(maxSpeed, MAX_STEP), dist);
    expect(ticksToOutcome(match, limit), `no outcome within ${limit} Ticks`).not.toBeNull();
    const unit = firstUnit(match);
    expect(unit).toMatchObject({ moveOutcome: MoveOutcome.Arrived, speed: 0 });
    expect(cellOf(unit.position)).toEqual(target);
  },
);
