import { fc, test } from '@fast-check/vitest';
import { describe, expect } from 'vitest';
import { factionColours } from '../../src/renderer/factionColour';
import { type ViewIntake, createViewIntake } from '../../src/renderer/viewIntake';
import { position } from '../../src/sim/coords';
import { TICK_MS } from '../../src/sim/match';
import { HEADING_STEPS } from '../../src/sim/unit';
import type { ViewUnit } from '../../src/sim/view';
import { fixtureType } from '../fixtures/registry';

const colourOf = factionColours([
  { id: 1, player: 'human', colour: '#e0352b' },
  { id: 2, player: 'human', colour: '#3fe0b5' },
]);

const viewUnit = (fields: Partial<ViewUnit> = {}): ViewUnit => ({
  id: 1,
  typeId: 'T',
  factionId: 1,
  position: position(0, 0),
  health: 60,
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

const intake = () => createViewIntake({ T: fixtureType('T', { collisionRadius: 250 }) }, colourOf);

/** Length of the shortest arc between two Headings, in steps (oracle: the long way round is HEADING_STEPS − the short way). */
const arc = (a: number, b: number) => {
  const d = Math.abs(a - b) % HEADING_STEPS;
  return Math.min(d, HEADING_STEPS - d);
};

/** Drawn Position (world units) and Heading of every unit at wall-clock `now`. */
const poses = (i: ViewIntake, now: number) => i.drawnAt(now).map(({ x, z, heading }) => ({ x, z, heading }));

describe('view intake', () => {
  test('a unit appearing in a view is drawn at its current state for the whole Tick', () => {
    const i = intake();
    i.receive([viewUnit({ position: position(1500, 2250), heading: 300, health: 30, factionId: 2 })], 1000);
    for (const now of [1000, 1000 + TICK_MS / 2, 1000 + TICK_MS]) {
      expect(i.drawnAt(now)).toEqual([
        { id: 1, typeId: 'T', x: 1.5, y: 0, z: 2.25, heading: 300, scale: 0.25, colour: colourOf(2), fill: 0.25 },
      ]);
    }
  });

  test('the drawn Position moves from the earlier view to the later one in step with wall-clock time within the Tick', () => {
    const i = intake();
    i.receive([viewUnit({ position: position(0, 2000) })], 500);
    i.receive([viewUnit({ position: position(1000, 1600) })], 600);
    expect(poses(i, 600)).toEqual([{ x: 0, z: 2, heading: 0 }]);
    expect(poses(i, 625)).toEqual([{ x: 0.25, z: 1.9, heading: 0 }]);
    expect(poses(i, 650)).toEqual([{ x: 0.5, z: 1.8, heading: 0 }]);
    expect(poses(i, 600 + TICK_MS)).toEqual([{ x: 1, z: 1.6, heading: 0 }]);
  });

  test('when the next view is late, the unit holds on the newest view: no extrapolation', () => {
    const i = intake();
    i.receive([viewUnit({ position: position(0, 0), heading: 0 })], 0);
    i.receive([viewUnit({ position: position(1000, 0), heading: 100 })], TICK_MS);
    for (const late of [1.01, 1.5, 3]) {
      expect(poses(i, TICK_MS + late * TICK_MS)).toEqual([{ x: 1, z: 0, heading: 100 }]);
    }
  });

  test('Heading turns the short way around the 4096-step circle, across 0 in either direction', () => {
    const drawnHeading = (from: number, to: number, t: number) => {
      const i = intake();
      i.receive([viewUnit({ heading: from })], 0);
      i.receive([viewUnit({ heading: to })], TICK_MS);
      return poses(i, TICK_MS + t * TICK_MS)[0]!.heading;
    };
    expect(drawnHeading(4000, 100, 0.5)).toBe(2);
    expect(drawnHeading(4000, 100, 0.25)).toBe(4049);
    expect(drawnHeading(100, 4000, 0.5)).toBe(2);
    expect(drawnHeading(100, 4000, 0.75)).toBe(4049);
    // 2200 steps apart: the short way, 1896 steps, crosses 0.
    expect(drawnHeading(1000, 3200, 0.5)).toBe(52);
    expect(drawnHeading(3200, 1000, 0.5)).toBe(52);
    expect(drawnHeading(4000, 100, 1)).toBe(100);
  });

  test('a drawn Heading stays in [0, HEADING_STEPS) even a hair into a turn back across 0', () => {
    const i = intake();
    i.receive([viewUnit({ heading: 0 })], -TICK_MS);
    i.receive([viewUnit({ heading: HEADING_STEPS - 1 })], 0);
    for (const now of [1e-13, Number.MIN_VALUE]) {
      const { heading } = poses(i, now)[0]!;
      expect(heading, `at ${now}`).toBeGreaterThanOrEqual(0);
      expect(heading, `at ${now}`).toBeLessThan(HEADING_STEPS);
    }
  });

  test("a vanished unit isn't drawn, and its Renderer state is dropped: when it comes back, it is drawn at its new state", () => {
    const i = intake();
    const stays = viewUnit({ id: 1, position: position(0, 0) });
    i.receive([stays, viewUnit({ id: 2, position: position(5000, 5000), heading: 1000 })], 0);
    i.receive([stays], TICK_MS);
    expect(poses(i, TICK_MS)).toEqual([{ x: 0, z: 0, heading: 0 }]);
    const back = viewUnit({ id: 2, position: position(3000, 1000), heading: 2000 });
    i.receive([stays, back], 2 * TICK_MS);
    for (const now of [2 * TICK_MS, 2.5 * TICK_MS]) {
      expect(poses(i, now)).toEqual([
        { x: 0, z: 0, heading: 0 },
        { x: 3, z: 1, heading: 2000 },
      ]);
    }
  });

  const anyCoord = fc.integer({ min: -1_024_000, max: 1_024_000 });
  const anyHeading = fc.integer({ min: 0, max: HEADING_STEPS - 1 });
  test.prop([anyCoord, anyCoord, anyHeading, anyCoord, anyCoord, anyHeading, fc.integer({ min: 0, max: 1_000_000 }), fc.integer({ min: 0, max: 1000 * TICK_MS })])(
    'drawn Position and Heading equal the earlier view at the start of a Tick and the later view at its end, and never leave the segment between them',
    (x0, z0, h0, x1, z1, h1, arrival, elapsedUs) => {
      const i = intake();
      i.receive([viewUnit({ position: position(x0, z0), heading: h0 })], arrival - TICK_MS);
      i.receive([viewUnit({ position: position(x1, z1), heading: h1 })], arrival);
      expect(poses(i, arrival)).toEqual([{ x: x0 / 1000, z: z0 / 1000, heading: h0 }]);
      expect(poses(i, arrival + TICK_MS)).toEqual([{ x: x1 / 1000, z: z1 / 1000, heading: h1 }]);
      const { x, z, heading: h } = poses(i, arrival + elapsedUs / 1000)[0]!;
      expect(x).toBeGreaterThanOrEqual(Math.min(x0, x1) / 1000);
      expect(x).toBeLessThanOrEqual(Math.max(x0, x1) / 1000);
      expect(z).toBeGreaterThanOrEqual(Math.min(z0, z1) / 1000);
      expect(z).toBeLessThanOrEqual(Math.max(z0, z1) / 1000);
      // Inside the box and on the line through both ends: on the segment.
      expect((x - x0 / 1000) * ((z1 - z0) / 1000) - (z - z0 / 1000) * ((x1 - x0) / 1000)).toBeCloseTo(0, 6);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThan(HEADING_STEPS);
      // On the short arc: going from the earlier Heading to the drawn one, then on to the later one, is no longer than the short arc.
      expect(arc(h0, h) + arc(h, h1)).toBeCloseTo(arc(h0, h1), 9);
    },
  );
});
