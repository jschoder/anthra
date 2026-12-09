import { fc, test } from '@fast-check/vitest';
import { describe, expect } from 'vitest';
import { factionColours } from '../../src/renderer/factionColour';
import { INSTANCE_DATA_STRIDE, INSTANCE_MATRIX_STRIDE, INSTANCE_SINK_STRIDE, INSTANCE_TILT_STRIDE, drawnUnit, writeInstance } from '../../src/renderer/drawnUnit';
import { position } from '../../src/sim/coords';
import type { ViewUnit } from '../../src/sim/view';
import { HEADING_STEPS } from '../../src/sim/unit';
import { FULL_TRAIT_RANGES, fixtureType } from '../fixtures/registry';

const colourOf = factionColours([
  { id: 1, player: 'human', colour: '#e0352b' },
  { id: 2, player: 'human', colour: '#3fe0b5' },
]);

const viewUnit = (fields: Partial<ViewUnit> = {}): ViewUnit => ({
  id: 1,
  typeId: 'T',
  factionId: 1,
  position: position(2500, 7250),
  health: 30,
  maxHealth: 120,
  heading: 0,
  traits: { courage: 0, sociability: 0, loyalty: 0, charisma: 0 },
  flagAssignment: null,
  state: {},
  moveIntent: null,
  moveOutcome: null,
  speed: 0,
  blockedTicks: 0,
  path: [],
  repathPending: false,
  ...fields,
});

/** The instance written for `unit`: its matrix (Babylon's layout, row vectors) and its data vec4. */
function instance(unit: ViewUnit, collisionRadius = 250) {
  const matrices = new Float32Array(2 * INSTANCE_MATRIX_STRIDE).fill(NaN);
  const data = new Float32Array(2 * INSTANCE_DATA_STRIDE).fill(NaN);
  const tilts = new Float32Array(2 * INSTANCE_TILT_STRIDE).fill(NaN);
  const sinks = new Float32Array(2 * INSTANCE_SINK_STRIDE).fill(NaN);
  writeInstance(drawnUnit(unit, fixtureType('T', { collisionRadius, traitRanges: FULL_TRAIT_RANGES }), colourOf), matrices, data, tilts, sinks, 1);
  const m = [...matrices.subarray(INSTANCE_MATRIX_STRIDE)];
  /** A local point (x, y, z) through the matrix. */
  const apply = (x: number, y: number, z: number) => [0, 1, 2].map((c) => x * m[c]! + y * m[4 + c]! + z * m[8 + c]! + m[12 + c]!);
  return { m, apply, data: [...data.subarray(INSTANCE_DATA_STRIDE)], untouched: [...matrices.subarray(0, INSTANCE_MATRIX_STRIDE), ...data.subarray(0, INSTANCE_DATA_STRIDE), ...tilts.subarray(0, INSTANCE_TILT_STRIDE), ...sinks.subarray(0, INSTANCE_SINK_STRIDE)] };
}

describe('per-instance data of a drawn unit', () => {
  test('T24.5 the colour passed to the fill component follows the unit\'s current factionId through the table', () => {
    expect(instance(viewUnit({ factionId: 1 })).data.slice(0, 3)).toEqual([...new Float32Array(colourOf(1))]);
    expect(instance(viewUnit({ factionId: 2 })).data.slice(0, 3)).toEqual([...new Float32Array(colourOf(2))]);
    expect(instance(viewUnit({ factionId: 0 })).data.slice(0, 3)).toEqual([...new Float32Array(colourOf(0))]);
  });

  test('the fill component is Health / MaxHealth', () => {
    expect(instance(viewUnit({ health: 30, maxHealth: 120 })).data[3]).toBe(0.25);
    expect(instance(viewUnit({ health: 120, maxHealth: 120 })).data[3]).toBe(1);
    expect(instance(viewUnit({ health: 0, maxHealth: 120 })).data[3]).toBe(0);
  });

  test.prop([fc.integer({ min: 1, max: 450 }), fc.integer({ min: 0, max: HEADING_STEPS - 1 })])(
    "T29.2 a unit's drawn X/Z scale equals collisionRadius / 1000, at any Heading",
    (radius, heading) => {
      const { apply } = instance(viewUnit({ heading }), radius);
      const centre = apply(0, 0, 0);
      for (const axis of [apply(1, 0, 0), apply(0, 0, 1)]) {
        expect(Math.hypot(axis[0]! - centre[0]!, axis[2]! - centre[2]!)).toBeCloseTo(radius / 1000, 6);
        expect(axis[1]).toBeCloseTo(centre[1]!, 6);
      }
    },
  );

  test('the mesh origin goes to the unit\'s Position in world units, on the floor, and its height scales with it', () => {
    const { apply } = instance(viewUnit({ position: position(2500, 7250) }), 400);
    expect(apply(0, 0, 0)).toEqual([2.5, 0, 7.25]);
    expect(apply(0, 1, 0)[1]).toBeCloseTo(0.4, 6);
  });

  test('the mesh front (+X) turns with Heading: 0 = +X, a quarter turn = +Z ([13], ADR 0006)', () => {
    const front = (heading: number) => {
      const { apply } = instance(viewUnit({ heading, position: position(0, 0) }), 1000);
      return apply(1, 0, 0).map((c) => Math.round(c * 1e6) / 1e6 + 0);
    };
    expect(front(0)).toEqual([1, 0, 0]);
    expect(front(HEADING_STEPS / 4)).toEqual([0, 0, 1]);
    expect(front(HEADING_STEPS / 2)).toEqual([-1, 0, 0]);
    expect(front((3 * HEADING_STEPS) / 4)).toEqual([0, 0, -1]);
  });

  test('writing one instance touches only its own slot', () => {
    expect(instance(viewUnit()).untouched.every(Number.isNaN)).toBe(true);
  });
});
