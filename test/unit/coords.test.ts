import { fc, test } from '@fast-check/vitest';
import { describe, expect } from 'vitest';
import {
  cell,
  cellOf,
  centerOf,
  position,
  roundHalfAwayFromZero,
} from '../../src/sim/coords';

describe('coordinates', () => {
  test('T13.1 cellOf derives the Cell at every boundary, flooring toward −∞', () => {
    const cases: [number, number][] = [
      [0, 0],
      [999, 0],
      [1000, 1],
      [-1, -1],
      [-1000, -1],
      [-1001, -2],
    ];
    for (const [sub, expected] of cases) {
      expect(cellOf(position(sub, sub))).toEqual(cell(expected, expected));
    }
    expect(cellOf(position(-1, 1000))).toEqual(cell(-1, 1));
  });

  describe('T13.8 position and cell accept only safe integers', () => {
    const constructors = { position, cell };
    for (const [name, make] of Object.entries(constructors)) {
      for (const bad of [1500.5, NaN, Infinity, 2 ** 53]) {
        test(`${name} throws on ${bad} in either component`, () => {
          expect(() => make(bad, 0)).toThrow(/safe integer/);
          expect(() => make(0, bad)).toThrow(/safe integer/);
        });
      }
      test(`${name} accepts negative and off-map components`, () => {
        expect(make(-1, 5_000_000)).toMatchObject(name === 'position' ? { x: -1, z: 5_000_000 } : { i: -1, j: 5_000_000 });
      });
    }
  });

  test('T13.4 centerOf(i, j) = (1000i + 500, 1000j + 500)', () => {
    expect(centerOf(cell(0, 0))).toEqual(position(500, 500));
    expect(centerOf(cell(3, -2))).toEqual(position(3500, -1500));
  });

  test.prop([fc.integer({ min: -5000, max: 5000 }), fc.integer({ min: -5000, max: 5000 })])(
    'T13.4 cellOf(centerOf(c)) = c',
    (i, j) => {
      expect(cellOf(centerOf(cell(i, j)))).toEqual(cell(i, j));
    },
  );

  test('T13.5 float→sub-unit rounding is half away from zero on the scaled value', () => {
    expect(roundHalfAwayFromZero(-0.5)).toBe(-1);
    expect(roundHalfAwayFromZero(0.5)).toBe(1);
    expect(roundHalfAwayFromZero(2.5)).toBe(3);
    expect(roundHalfAwayFromZero(-2.5)).toBe(-3);
    expect(roundHalfAwayFromZero(2.4)).toBe(2);
    expect(roundHalfAwayFromZero(-0.4)).toBe(0);
  });

});
