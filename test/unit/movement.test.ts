import { fc, test } from '@fast-check/vitest';
import { describe, expect } from 'vitest';
import { HALF_TURN, QUARTER_TURN, SIN_SCALE, bearing, cos, displacement, sin, turnDelta } from '../../src/sim/angle';
import { roundHalfAwayFromZero } from '../../src/sim/coords';
import { accel, decel, stopTurnAngle, turnRate } from '../../src/sim/movement';
import { HEADING_STEPS } from '../../src/sim/unit';

const headings = Array.from({ length: HEADING_STEPS }, (_, h) => h);
const radians = (h: number) => (2 * Math.PI * h) / HEADING_STEPS;

describe('trig through the table (ADR 0006)', () => {
  test('sin and cos at every Heading are the true values rounded at SIN_SCALE', () => {
    for (const h of headings) {
      expect(sin(h), `sin ${h}`).toBe(roundHalfAwayFromZero(Math.sin(radians(h)) * SIN_SCALE));
      expect(cos(h), `cos ${h}`).toBe(roundHalfAwayFromZero(Math.cos(radians(h)) * SIN_SCALE));
    }
  });

  test.prop([fc.integer({ min: -5_000_000, max: 5_000_000 }), fc.integer({ min: -5_000_000, max: 5_000_000 })])(
    'the bearing of a vector is its true angle to within one Heading step',
    (dx, dz) => {
      fc.pre(dx !== 0 || dz !== 0);
      const truth = roundHalfAwayFromZero((Math.atan2(dz, dx) * HEADING_STEPS) / (2 * Math.PI));
      const b = bearing(dx, dz);
      expect(Number.isInteger(b) && b >= 0 && b < HEADING_STEPS).toBe(true);
      expect(Math.abs(turnDelta(truth, b))).toBeLessThanOrEqual(1);
    },
  );
});

describe('displacement', () => {
  test('T19.2 at speed 1 and every Heading, a step moves at least 1 sub-unit, and mirrored Headings give mirrored displacements', () => {
    for (const h of headings) {
      const { dx, dz } = displacement(1, h);
      expect(Math.max(Math.abs(dx), Math.abs(dz)), `Heading ${h}`).toBeGreaterThanOrEqual(1);
      // Mirrored in X (−h) and in Z (HALF_TURN − h).
      expect(displacement(1, (HEADING_STEPS - h) % HEADING_STEPS), `Heading ${h}`).toEqual({ dx, dz: -dz + 0 });
      expect(displacement(1, (HEADING_STEPS + HALF_TURN - h) % HEADING_STEPS), `Heading ${h}`).toEqual({ dx: -dx + 0, dz });
    }
  });
});

describe('movement formulas', () => {
  const formulas = { turnRate, accel, decel, stopTurnAngle };

  test('T19.1 weight formulas hold their floors at weight = 1 and at a huge weight', () => {
    for (const weight of [1, Number.MAX_SAFE_INTEGER]) {
      for (const [name, formula] of Object.entries(formulas)) {
        const value = formula(weight);
        expect(Number.isSafeInteger(value) && value >= 1, `${name}(${weight}) = ${value}`).toBe(true);
      }
    }
    expect(stopTurnAngle(1)).toBeLessThanOrEqual(QUARTER_TURN);
    expect(Object.values(formulas).map((f) => f(Number.MAX_SAFE_INTEGER))).toEqual([1, 1, 1, 1]);
  });
});
