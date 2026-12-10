import { fc, test } from '@fast-check/vitest';
import { describe, expect } from 'vitest';
import type { DrawnUnit } from '../../src/renderer/drawnUnit';
import { CONVERSION_TWEEN_MS, type Rgb, factionColours } from '../../src/renderer/factionColour';
import { CORPSE_RISE_HEIGHT, CORPSE_RISE_MS, CORPSE_STRETCH, CORPSE_WAIT_MS } from '../../src/renderer/corpse';
import { HOP_FINISH_RATE, HOP_K, HOP_MAX, HOP_MIN, HOP_STRIDE } from '../../src/renderer/motion';
import { Motion, type UnitTypeVisual } from '../../src/renderer/unitVisual';
import { MORPH_TWEEN_MS, type ViewIntake, createViewIntake } from '../../src/renderer/viewIntake';
import { SUB_UNITS, position } from '../../src/sim/coords';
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

/** A view showing `units`, with `deaths`. */
const seen = (units: readonly ViewUnit[], deaths: readonly ViewUnit[] = []) => ({ units, deaths });

/** A UnitTypeVisual with no mesh: Node never builds one. */
const visual = (id: string, motion: Motion): UnitTypeVisual => ({
  id,
  motion,
  createMesh: () => {
    throw new Error('no meshes in Node');
  },
});

const intake = () => createViewIntake({ T: fixtureType('T', { collisionRadius: 250 }) }, { T: visual('T', Motion.Hop) }, colourOf);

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
    i.receive(seen([viewUnit({ position: position(1500, 2250), heading: 300, health: 30, factionId: 2 })]), 1000);
    for (const now of [1000, 1000 + TICK_MS / 2, 1000 + TICK_MS]) {
      expect(i.drawnAt(now)).toEqual([
        { id: 1, typeId: 'T', x: 1.5, y: 0, z: 2.25, heading: 300, scale: 0.25, colour: colourOf(2), fill: 0.25, tiltX: 0, tiltZ: 0, rise: 0, seed: 0, lean: 0, stretch: 1, morph: null },
      ]);
    }
  });

  test('the drawn Position moves from the earlier view to the later one in step with wall-clock time within the Tick', () => {
    const i = intake();
    i.receive(seen([viewUnit({ position: position(0, 2000) })]), 500);
    i.receive(seen([viewUnit({ position: position(1000, 1600) })]), 600);
    expect(poses(i, 600)).toEqual([{ x: 0, z: 2, heading: 0 }]);
    expect(poses(i, 625)).toEqual([{ x: 0.25, z: 1.9, heading: 0 }]);
    expect(poses(i, 650)).toEqual([{ x: 0.5, z: 1.8, heading: 0 }]);
    expect(poses(i, 600 + TICK_MS)).toEqual([{ x: 1, z: 1.6, heading: 0 }]);
  });

  test('when the next view is late, the unit holds on the newest view: no extrapolation', () => {
    const i = intake();
    i.receive(seen([viewUnit({ position: position(0, 0), heading: 0 })]), 0);
    i.receive(seen([viewUnit({ position: position(1000, 0), heading: 100 })]), TICK_MS);
    for (const late of [1.01, 1.5, 3]) {
      expect(poses(i, TICK_MS + late * TICK_MS)).toEqual([{ x: 1, z: 0, heading: 100 }]);
    }
  });

  test('Heading turns the short way around the 4096-step circle, across 0 in either direction', () => {
    const drawnHeading = (from: number, to: number, t: number) => {
      const i = intake();
      i.receive(seen([viewUnit({ heading: from })]), 0);
      i.receive(seen([viewUnit({ heading: to })]), TICK_MS);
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
    i.receive(seen([viewUnit({ heading: 0 })]), -TICK_MS);
    i.receive(seen([viewUnit({ heading: HEADING_STEPS - 1 })]), 0);
    for (const now of [1e-13, Number.MIN_VALUE]) {
      const { heading } = poses(i, now)[0]!;
      expect(heading, `at ${now}`).toBeGreaterThanOrEqual(0);
      expect(heading, `at ${now}`).toBeLessThan(HEADING_STEPS);
    }
  });

  test("a vanished unit isn't drawn, and its Renderer state is dropped: when it comes back, it is drawn at its new state", () => {
    const i = intake();
    const stays = viewUnit({ id: 1, position: position(0, 0) });
    i.receive(seen([stays, viewUnit({ id: 2, position: position(5000, 5000), heading: 1000 })]), 0);
    i.receive(seen([stays]), TICK_MS);
    expect(poses(i, TICK_MS)).toEqual([{ x: 0, z: 0, heading: 0 }]);
    const back = viewUnit({ id: 2, position: position(3000, 1000), heading: 2000 });
    i.receive(seen([stays, back]), 2 * TICK_MS);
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
      i.receive(seen([viewUnit({ position: position(x0, z0), heading: h0 })]), arrival - TICK_MS);
      i.receive(seen([viewUnit({ position: position(x1, z1), heading: h1 })]), arrival);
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

describe('Conversion blend', () => {
  /** Whether each component of `c` lies strictly between those of `a` and `b`. */
  const between = (c: Rgb, a: Rgb, b: Rgb) => c.every((x, k) => x > Math.min(a[k]!, b[k]!) && x < Math.max(a[k]!, b[k]!));
  const colourOfUnit = (i: ViewIntake, now: number, id: number) => i.drawnAt(now).find((u) => u.id === id)!.colour;

  test('T24.6 on Conversion the colour tweens over CONVERSION_TWEEN_MS of wall-clock time, per instance', () => {
    const i = intake();
    const both = (factionId: number) => [viewUnit({ id: 1, factionId }), viewUnit({ id: 2, factionId: 1 })];
    i.receive(seen(both(1)), 0);
    i.receive(seen(both(2)), TICK_MS);
    // Views keep coming during the tween: a factionId already seen doesn't restart it.
    let last = colourOf(1);
    for (let now = TICK_MS; now <= TICK_MS + 2 * CONVERSION_TWEEN_MS; now += 10) {
      if (now % TICK_MS === 0 && now > TICK_MS) i.receive(seen(both(2)), now);
      const shown = colourOfUnit(i, now, 1);
      const s = (now - TICK_MS) / CONVERSION_TWEEN_MS;
      if (s === 0) expect(shown, 'as it converts').toEqual(colourOf(1));
      else if (s < 1) expect(between(shown, colourOf(1), colourOf(2)), `${s} of the tween`).toBe(true);
      else expect(shown, `${s} of the tween`).toEqual(colourOf(2));
      // Never back toward the old colour.
      shown.forEach((x, k) => expect(Math.abs(colourOf(2)[k]! - x)).toBeLessThanOrEqual(Math.abs(colourOf(2)[k]! - last[k]!)));
      last = shown;
      expect(colourOfUnit(i, now, 2), 'the other instance').toEqual(colourOf(1));
    }
  });

  test('T24.7 a second Conversion mid-tween restarts the tween from the colour currently shown', () => {
    const i = intake();
    i.receive(seen([viewUnit({ factionId: 1 })]), 0);
    i.receive(seen([viewUnit({ factionId: 2 })]), TICK_MS);
    const again = TICK_MS + CONVERSION_TWEEN_MS / 2;
    const shown = colourOfUnit(i, again, 1);
    expect(between(shown, colourOf(1), colourOf(2)), 'mid-tween').toBe(true);
    i.receive(seen([viewUnit({ factionId: 0 })]), again);
    expect(colourOfUnit(i, again, 1), 'no jump').toEqual(shown);
    for (const s of [0.25, 0.5, 0.75]) expect(between(colourOfUnit(i, again + s * CONVERSION_TWEEN_MS, 1), shown, colourOf(0)), `${s} of the new tween`).toBe(true);
    expect(colourOfUnit(i, again + CONVERSION_TWEEN_MS, 1)).toEqual(colourOf(0));
  });

  test('T24.8 a newly spawned unit, or one coming out of fog, shows its current colour with no tween', () => {
    const i = intake();
    i.receive(seen([viewUnit({ id: 1, factionId: 1 })]), 0);
    i.receive(seen([]), TICK_MS);
    // Unit 1 converted in fog, unit 2 is new.
    i.receive(seen([viewUnit({ id: 1, factionId: 2 }), viewUnit({ id: 2, factionId: 0 })]), 2 * TICK_MS);
    for (const now of [2 * TICK_MS, 2 * TICK_MS + CONVERSION_TWEEN_MS / 2, 2 * TICK_MS + CONVERSION_TWEEN_MS]) {
      expect(i.drawnAt(now).map((u) => u.colour), `at ${now}`).toEqual([colourOf(2), colourOf(0)]);
    }
  });
});

describe('Morph', () => {
  const morphTypes = { Small: fixtureType('Small', { collisionRadius: 100 }), Big: fixtureType('Big', { collisionRadius: 450 }), Mid: fixtureType('Mid', { collisionRadius: 250 }) };
  const morphIntake = () =>
    createViewIntake(morphTypes, { Small: visual('Small', Motion.Hop), Big: visual('Big', Motion.Hop), Mid: visual('Mid', Motion.Roll) }, colourOf);
  const scaleOf = (typeId: keyof typeof morphTypes) => morphTypes[typeId].collisionRadius / SUB_UNITS;
  const drawn = (i: ViewIntake, now: number, id = 1) => i.drawnAt(now).find((u) => u.id === id)!;

  test('T35.12 on a morph the drawn scale tweens from the old to the new collisionRadius / 1000 over MORPH_TWEEN_MS, hitting both ends exactly', () => {
    const i = morphIntake();
    const both = (typeId: string) => [viewUnit({ id: 1, typeId }), viewUnit({ id: 2, typeId: 'Small' })];
    i.receive(seen(both('Small')), 0);
    i.receive(seen(both('Big')), TICK_MS);
    expect(drawn(i, TICK_MS), 'as it morphs').toMatchObject({ typeId: 'Big', scale: scaleOf('Small'), morph: { fromTypeId: 'Small', share: 0 } });
    // Views keep coming during the tween: a typeId already seen doesn't restart it.
    let last = { scale: scaleOf('Small'), share: 0 };
    for (let now = TICK_MS + 10; now < TICK_MS + MORPH_TWEEN_MS; now += 10) {
      if (now % TICK_MS === 0) i.receive(seen(both('Big')), now);
      const { scale, morph } = drawn(i, now);
      expect(scale, `at ${now}`).toBeGreaterThan(last.scale);
      expect(scale, `at ${now}`).toBeLessThan(scaleOf('Big'));
      expect(morph!.fromTypeId).toBe('Small');
      expect(morph!.share, `at ${now}`).toBeGreaterThan(last.share);
      expect(morph!.share, `at ${now}`).toBeLessThan(1);
      last = { scale, share: morph!.share };
      expect(drawn(i, now, 2), 'the other unit').toMatchObject({ scale: scaleOf('Small'), morph: null });
    }
    for (const now of [TICK_MS + MORPH_TWEEN_MS, TICK_MS + 3 * MORPH_TWEEN_MS]) {
      expect(drawn(i, now), `at ${now}`).toMatchObject({ typeId: 'Big', scale: scaleOf('Big'), morph: null });
    }
  });

  test('T35.12 a second morph mid-tween restarts from the scale shown, cross-fading from the type it was morphing into', () => {
    const i = morphIntake();
    i.receive(seen([viewUnit({ typeId: 'Small' })]), 0);
    i.receive(seen([viewUnit({ typeId: 'Big' })]), TICK_MS);
    const again = TICK_MS + MORPH_TWEEN_MS / 2;
    const shown = drawn(i, again).scale;
    expect(shown).toBeGreaterThan(scaleOf('Small'));
    expect(shown).toBeLessThan(scaleOf('Big'));
    i.receive(seen([viewUnit({ typeId: 'Mid' })]), again);
    expect(drawn(i, again), 'no jump').toMatchObject({ typeId: 'Mid', scale: shown, morph: { fromTypeId: 'Big', share: 0 } });
    for (const s of [0.25, 0.5, 0.75]) {
      const { scale } = drawn(i, again + s * MORPH_TWEEN_MS);
      expect(scale, `${s} of the new tween`).toBeLessThan(shown);
      expect(scale, `${s} of the new tween`).toBeGreaterThan(scaleOf('Mid'));
    }
    expect(drawn(i, again + MORPH_TWEEN_MS)).toMatchObject({ scale: scaleOf('Mid'), morph: null });
  });

  test('T35.13 a unit drawn for the first time mid-morph, new or out of fog, shows its current type and scale with no tween', () => {
    const i = morphIntake();
    i.receive(seen([viewUnit({ id: 1, typeId: 'Small' })]), 0);
    i.receive(seen([]), TICK_MS);
    // Unit 1 morphed in fog, unit 2 is new.
    i.receive(seen([viewUnit({ id: 1, typeId: 'Big' }), viewUnit({ id: 2, typeId: 'Mid' })]), 2 * TICK_MS);
    for (const now of [2 * TICK_MS, 2 * TICK_MS + MORPH_TWEEN_MS / 2, 2 * TICK_MS + MORPH_TWEEN_MS]) {
      expect(i.drawnAt(now).map(({ typeId, scale, morph }) => ({ typeId, scale, morph })), `at ${now}`).toEqual([
        { typeId: 'Big', scale: scaleOf('Big'), morph: null },
        { typeId: 'Mid', scale: scaleOf('Mid'), morph: null },
      ]);
    }
  });

  test('a unit dying mid-morph goes on with its tween as a Corpse', () => {
    const i = morphIntake();
    i.receive(seen([viewUnit({ typeId: 'Small' })]), 0);
    i.receive(seen([viewUnit({ typeId: 'Big' })]), TICK_MS);
    i.receive(seen([], [viewUnit({ typeId: 'Big', health: 0 })]), 2 * TICK_MS);
    const mid = drawn(i, 2 * TICK_MS + 10);
    expect(mid.scale).toBeGreaterThan(scaleOf('Small'));
    expect(mid.morph?.fromTypeId).toBe('Small');
    expect(drawn(i, TICK_MS + MORPH_TWEEN_MS)).toMatchObject({ scale: scaleOf('Big'), morph: null });
  });
});

/** Weights that put `HOP_K / weight` above HOP_MAX, inside the clamp, and below HOP_MIN. */
const LIGHT = 1;
const MID = Math.round(HOP_K / ((HOP_MIN + HOP_MAX) / 2));
const HEAVY = 1e9;
const motionTypes = {
  Light: fixtureType('Light', { weight: LIGHT }),
  Mid: fixtureType('Mid', { weight: MID }),
  Heavy: fixtureType('Heavy', { weight: HEAVY }),
  Roller: fixtureType('Roller', { weight: LIGHT }),
};
const motionIntake = () =>
  createViewIntake(
    motionTypes,
    { Light: visual('Light', Motion.Hop), Mid: visual('Mid', Motion.Hop), Heavy: visual('Heavy', Motion.Hop), Roller: visual('Roller', Motion.Roll) },
    colourOf,
  );

/** The spec's hop arc ([39]): `hopHeight · 4t(1−t)`, with t the part of the current hop done after `distance` cells. */
const hopY = (hopHeight: number, distance: number) => {
  const t = (distance / HOP_STRIDE) % 1;
  return hopHeight * 4 * t * (1 - t);
};

/** Half a stride, in sub-units: the top of the first hop. */
const HALF_STRIDE = Math.round((HOP_STRIDE * SUB_UNITS) / 2);

describe('Hop, Roll and Slosh', () => {
  test('T39.1 a Hop type hops clamp(HOP_K / weight, HOP_MIN, HOP_MAX) high, and a Roll type 0', () => {
    expect(HOP_K / LIGHT).toBeGreaterThan(HOP_MAX);
    expect(HOP_K / MID).toBeGreaterThan(HOP_MIN);
    expect(HOP_K / MID).toBeLessThan(HOP_MAX);
    expect(HOP_K / HEAVY).toBeLessThan(HOP_MIN);
    /** Drawn Y after moving half a stride from rest in one Tick. */
    const halfwayY = (typeId: string) => {
      const i = motionIntake();
      i.receive(seen([viewUnit({ typeId, position: position(0, 0) })]), 0);
      i.drawnAt(0);
      i.receive(seen([viewUnit({ typeId, position: position(HALF_STRIDE, 0) })]), TICK_MS);
      return i.drawnAt(2 * TICK_MS)[0]!.y;
    };
    const halfway = HALF_STRIDE / SUB_UNITS;
    expect(halfwayY('Light')).toBeCloseTo(hopY(HOP_MAX, halfway), 12);
    expect(halfwayY('Mid')).toBeCloseTo(hopY(HOP_K / MID, halfway), 12);
    expect(halfwayY('Heavy')).toBeCloseTo(hopY(HOP_MIN, halfway), 12);
    expect(halfwayY('Roller')).toBe(0);
  });

  test('T39.2 the hop phase advances by the interpolated distance moved / HOP_STRIDE, and a unit standing still at a whole phase is at y = 0', () => {
    const h = HOP_K / MID;
    const i = motionIntake();
    // A bent path, one leg per Tick, drawn at uneven frames.
    const path = [position(0, 0), position(400, 300), position(400, -500), position(-200, -500)];
    i.receive(seen([viewUnit({ typeId: 'Mid', position: path[0] })]), 0);
    let travelled = 0;
    for (let k = 1; k < path.length; k++) {
      i.receive(seen([viewUnit({ typeId: 'Mid', position: path[k] })]), k * TICK_MS);
      const leg = Math.hypot(path[k]!.x - path[k - 1]!.x, path[k]!.z - path[k - 1]!.z) / SUB_UNITS;
      for (const f of [0.13, 0.5, 0.71, 1]) {
        expect(i.drawnAt(k * TICK_MS + f * TICK_MS)[0]!.y, `leg ${k} at ${f}`).toBeCloseTo(hopY(h, travelled + f * leg), 12);
      }
      travelled += leg;
    }
    // Two whole hops, then standing still.
    const still = motionIntake();
    const twoHops = Math.round(2 * HOP_STRIDE * SUB_UNITS);
    still.receive(seen([viewUnit({ typeId: 'Mid', position: position(0, 0) })]), 0);
    still.receive(seen([viewUnit({ typeId: 'Mid', position: position(twoHops, 0) })]), TICK_MS);
    expect(still.drawnAt(1.25 * TICK_MS)[0]!.y, "mid-hop").toBeGreaterThan(0);
    for (let k = 2; k < 20; k++) {
      still.receive(seen([viewUnit({ typeId: 'Mid', position: position(twoHops, 0) })]), k * TICK_MS);
      for (const f of [0, 0.5, 1]) expect(still.drawnAt((k + f) * TICK_MS)[0]!.y, `Tick ${k} at ${f}`).toBeCloseTo(0, 12);
    }
  });

  /** Unit 1 as drawn at each 16 ms frame from `start` for `ms`. The view of Tick k, `unitAt(k)`, arrives at k · TICK_MS. */
  const frames = (i: ViewIntake, unitAt: (tick: number) => ViewUnit, start: number, ms: number) => {
    const drawn: DrawnUnit[] = [];
    for (let now = start; now <= start + ms; now += 16) {
      const tick = Math.floor(now / TICK_MS);
      if (tick > Math.floor((now - 16) / TICK_MS)) i.receive(seen([unitAt(tick)]), tick * TICK_MS);
      drawn.push(i.drawnAt(now)[0]!);
    }
    return drawn;
  };

  test('T39.3 a unit that stops mid-hop finishes the hop, then rests at y = 0', () => {
    const h = HOP_K / MID;
    const i = motionIntake();
    // A quarter of a hop in one Tick, so it stops still rising.
    const stop = position(Math.round((HOP_STRIDE * SUB_UNITS) / 4), 0);
    i.receive(seen([viewUnit({ typeId: 'Mid', position: position(0, 0) })]), 0);
    i.receive(seen([viewUnit({ typeId: 'Mid', position: stop })]), TICK_MS);
    const stopped = i.drawnAt(2 * TICK_MS)[0]!.y;
    expect(stopped).toBeGreaterThan(0);
    const ys = [stopped, ...frames(i, () => viewUnit({ typeId: 'Mid', position: stop }), 2 * TICK_MS + 16, 10_000).map((u) => u.y)];
    const landed = ys.indexOf(0);
    expect(landed, 'lands').toBeGreaterThan(0);
    expect(ys.slice(landed).every((y) => y === 0), 'then rests').toBe(true);
    // Up over the top of the hop and down again, without a jump: the arc is never steeper than 4h per hop.
    expect(Math.max(...ys)).toBeGreaterThan(0.99 * h);
    expect(Math.max(...ys)).toBeLessThanOrEqual(h);
    const finishStep = 4 * h * HOP_FINISH_RATE * (16 / 1000);
    ys.slice(1).forEach((y, k) => expect(Math.abs(y - ys[k]!), `frame ${k + 1}`).toBeLessThanOrEqual(finishStep + 1e-12));
  });

  test("T39.4 a morph mid-hop finishes the hop at the old height, then uses the new type's motion and hopHeight", () => {
    const quarter = Math.round((HOP_STRIDE * SUB_UNITS) / 4);
    const q = quarter / SUB_UNITS;
    for (const [to, h] of [
      ['Mid', HOP_K / MID],
      ['Roller', 0],
    ] as const) {
      const i = motionIntake();
      i.receive(seen([viewUnit({ typeId: 'Light', position: position(0, 0) })]), 0);
      i.receive(seen([viewUnit({ typeId: 'Light', position: position(quarter, 0) })]), TICK_MS);
      expect(i.drawnAt(2 * TICK_MS)[0]!.y, `${to}: before`).toBeCloseTo(hopY(HOP_MAX, q), 12);
      i.receive(seen([viewUnit({ typeId: to, position: position(2 * quarter, 0) })]), 2 * TICK_MS);
      expect(i.drawnAt(3 * TICK_MS)[0]!.y, `${to}: mid-hop, at the old height`).toBeCloseTo(hopY(HOP_MAX, 2 * q), 12);
      i.receive(seen([viewUnit({ typeId: to, position: position(5 * quarter, 0) })]), 3 * TICK_MS);
      expect(i.drawnAt(4 * TICK_MS)[0]!.y, `${to}: the next hop, at the new height`).toBeCloseTo(hopY(h, 5 * q), 12);
    }
    // A roller isn't mid-hop: morphed to a Hop type, it hops from its very next move.
    const i = motionIntake();
    i.receive(seen([viewUnit({ typeId: 'Roller', position: position(0, 0) })]), 0);
    i.receive(seen([viewUnit({ typeId: 'Roller', position: position(quarter, 0) })]), TICK_MS);
    expect(i.drawnAt(2 * TICK_MS)[0]!.y, 'rolling').toBe(0);
    i.receive(seen([viewUnit({ typeId: 'Mid', position: position(2 * quarter, 0) })]), 2 * TICK_MS);
    expect(i.drawnAt(3 * TICK_MS)[0]!.y, 'Roller to Mid').toBeCloseTo(hopY(HOP_K / MID, q), 12);
    // The same after a Hop type turned roller lands on the move.
    const j = motionIntake();
    j.receive(seen([viewUnit({ typeId: 'Light', position: position(0, 0) })]), 0);
    j.receive(seen([viewUnit({ typeId: 'Light', position: position(3 * quarter, 0) })]), TICK_MS);
    j.drawnAt(2 * TICK_MS);
    j.receive(seen([viewUnit({ typeId: 'Roller', position: position(5 * quarter, 0) })]), 2 * TICK_MS);
    expect(j.drawnAt(3 * TICK_MS)[0]!.y, 'landed, rolling').toBe(0);
    j.receive(seen([viewUnit({ typeId: 'Mid', position: position(6 * quarter, 0) })]), 3 * TICK_MS);
    expect(j.drawnAt(4 * TICK_MS)[0]!.y, 'Light to Roller to Mid').toBeCloseTo(hopY(HOP_K / MID, q), 12);
  });

  /** Sub-units at `distance` along Heading `heading` from the origin. */
  const along = (heading: number, distance: number) => {
    const angle = (heading * 2 * Math.PI) / HEADING_STEPS;
    return position(Math.round(distance * Math.cos(angle)), Math.round(distance * Math.sin(angle)));
  };

  test('while a unit speeds up its fill line tilts back, and while it brakes forward, in its own frame', () => {
    // Speeding up for 8 Ticks, then at full speed for 32, then braking to a stop.
    const speeds = Array.from({ length: 60 }, (_, k) => Math.max(0, Math.min(20 * k, 160, 160 - 20 * (k - 40))));
    const travelled = speeds.map((_, k) => speeds.slice(0, k + 1).reduce((a, b) => a + b, 0));
    for (const heading of [0, 600, 3000]) {
      const drawn = frames(motionIntake(), (k) => viewUnit({ typeId: 'Roller', heading, position: along(heading, travelled[Math.min(k, 59)]!) }), 0, 60 * TICK_MS);
      const during = (from: number, to: number) => drawn.filter((_, f) => f * 16 >= from * TICK_MS && f * 16 < to * TICK_MS);
      for (const u of during(2, 8)) {
        expect(u.tiltX, `heading ${heading}: back while speeding up`).toBeLessThan(0);
        expect(Math.abs(u.tiltZ), `heading ${heading}: not sideways`).toBeLessThan(0.1 * Math.abs(u.tiltX));
      }
      for (const u of during(42, 48)) {
        expect(u.tiltX, `heading ${heading}: forward while braking`).toBeGreaterThan(0);
        expect(Math.abs(u.tiltZ), `heading ${heading}: not sideways`).toBeLessThan(0.1 * Math.abs(u.tiltX));
      }
    }
  });

  test('while a unit turns, its fill line is higher on the outer side', () => {
    // Round a circle of radius 2 cells at 0.08 rad per Tick, Heading turning from +X toward +Z: the outer side is −Z.
    const unitAt = (k: number) => {
      const phi = 0.08 * k;
      const heading = Math.round(((phi + Math.PI / 2) * HEADING_STEPS) / (2 * Math.PI)) % HEADING_STEPS;
      return viewUnit({ typeId: 'Roller', heading, position: position(Math.round(2000 * Math.cos(phi)), Math.round(2000 * Math.sin(phi))) });
    };
    // Past the jolt of setting off.
    const settled = frames(motionIntake(), unitAt, 0, 80 * TICK_MS).slice(-120);
    for (const u of settled) {
      expect(u.tiltZ).toBeLessThan(0);
      expect(Math.abs(u.tiltX)).toBeLessThan(0.1 * Math.abs(u.tiltZ));
    }
  });

  const anyTick = fc.record({
    dx: fc.integer({ min: -300, max: 300 }),
    dz: fc.integer({ min: -300, max: 300 }),
    heading: fc.integer({ min: 0, max: HEADING_STEPS - 1 }),
    health: fc.oneof(fc.constant(0), fc.constant(120), fc.integer({ min: 0, max: 120 })),
    typeId: fc.constantFrom('Light', 'Mid', 'Heavy', 'Roller'),
    gaps: fc.array(fc.integer({ min: 0, max: 120 }), { minLength: 1, maxLength: 8 }),
  });
  test.prop([fc.array(anyTick, { minLength: 1, maxLength: 40 })])('T39.5 the Slosh tilt never exceeds min(f, 1−f), so it is 0 at fill 0 and fill 1', (ticks) => {
    const i = motionIntake();
    let [x, z, now] = [0, 0, 0];
    for (const { dx, dz, heading, health, typeId, gaps } of ticks) {
      [x, z] = [x + dx, z + dz];
      i.receive(seen([viewUnit({ typeId, position: position(x, z), heading, health, maxHealth: 120 })]), now);
      for (const gap of gaps) {
        now += gap;
        const { fill, tiltX, tiltZ } = i.drawnAt(now)[0]!;
        const cap = Math.min(fill, 1 - fill);
        const tilt = Math.hypot(tiltX, tiltZ);
        if (cap === 0) expect(tilt, `at fill ${fill}`).toBe(0);
        else expect(tilt, `at fill ${fill}`).toBeLessThanOrEqual(cap + 1e-12);
      }
    }
  });

  test('T39.6 a Roll unit stays at y = 0 and gets no landing kick', () => {
    // Setting off, then many hops' worth at a steady speed: once the jolt of setting off has settled, only landings move the Slosh.
    const steady = (typeId: string) => frames(motionIntake(), (k) => viewUnit({ typeId, position: position(120 * k, 0) }), 0, 100 * TICK_MS);
    const settled = (drawn: DrawnUnit[]) => drawn.filter((_, f) => f * 16 >= 50 * TICK_MS);
    const roller = steady('Roller');
    expect(roller.every((u) => u.y === 0)).toBe(true);
    // A Hop type of the same weight, driven the same way, is kicked forward at each landing: the roller's settled Slosh is a small fraction of that.
    expect(motionTypes.Light.weight).toBe(motionTypes.Roller.weight);
    const kicked = Math.max(...settled(steady('Light')).map((u) => u.tiltX));
    expect(kicked).toBeGreaterThan(0);
    expect(Math.max(...settled(roller).map((u) => Math.hypot(u.tiltX, u.tiltZ)))).toBeLessThan(kicked / 20);
  });

  test('T39.7 a unit drawn for the first time starts at phase 0 with its Slosh at rest', () => {
    const quarter = Math.round((HOP_STRIDE * SUB_UNITS) / 4);
    const i = motionIntake();
    i.receive(seen([viewUnit({ typeId: 'Mid', position: position(0, 0) })]), 0);
    for (const f of [0, 0.5, 1]) expect(i.drawnAt(f * TICK_MS)[0], `appearing, at ${f}`).toMatchObject({ y: 0, tiltX: 0, tiltZ: 0 });
    i.receive(seen([viewUnit({ typeId: 'Mid', position: position(quarter, 0) })]), TICK_MS);
    const moving = i.drawnAt(1.5 * TICK_MS)[0]!;
    expect(moving.y, 'mid-hop').toBeGreaterThan(0);
    expect(moving.tiltX, 'sloshing').not.toBe(0);
    // Out of view, then back elsewhere: drawn for the first time again.
    i.receive(seen([]), 2 * TICK_MS);
    const back = position(5000, 3000);
    i.receive(seen([viewUnit({ typeId: 'Mid', position: back })]), 3 * TICK_MS);
    for (const f of [0, 0.5, 1]) expect(i.drawnAt((3 + f) * TICK_MS)[0], `back, at ${f}`).toMatchObject({ y: 0, tiltX: 0, tiltZ: 0 });
    i.receive(seen([viewUnit({ typeId: 'Mid', position: position(back.x + 2 * quarter, back.z) })]), 4 * TICK_MS);
    expect(i.drawnAt(5 * TICK_MS)[0]!.y, 'its first hop from phase 0').toBeCloseTo(hopY(HOP_K / MID, (2 * quarter) / SUB_UNITS), 12);
  });
});

describe('Corpse', () => {
  /** The Tick the unit dies in: its deaths entry is in that Tick's view. */
  const DEATH = 2;

  /**
   * Feeds `i` the views of Ticks 0, 1, … as wall-clock time passes, view k arriving at `arrival(k)`: the unit
   * `alive(k)` before DEATH, its deaths entry `dead` in Tick DEATH's view, nothing after. Returns the unit as drawn at `now`.
   */
  const timeline = (i: ViewIntake, alive: (tick: number) => ViewUnit, dead: ViewUnit, arrival = (k: number) => k * TICK_MS) => {
    let next = 0;
    return (now: number) => {
      for (; arrival(next) <= now; next++) {
        if (next < DEATH) i.receive(seen([alive(next)]), arrival(next));
        else i.receive(seen([], next === DEATH ? [dead] : []), arrival(next));
      }
      return i.drawnAt(now)[0];
    };
  };

  /** The Corpses seen: each varies its own wait, rise, height and stretch ([55]). */
  const IDS = [1, 2, 3, 4, 5, 6, 7, 8];
  /** The longest any Corpse is drawn after its death: the longest wait, then the longest rise. */
  const LONGEST = CORPSE_WAIT_MS + 200 + 1.2 * CORPSE_RISE_MS;
  /** Frame step of the scans below, in ms. */
  const STEP = 0.25;
  /** 0 or −0: the same lean, the same tilt. */
  const ZERO = expect.closeTo(0, 15);

  /**
   * Unit `id`, a Roller, dying at rest in sight at Tick DEATH: drawn every STEP ms from its last Tick alive until
   * it is dropped. Its own wait and end lie within STEP before `rising` and `gone`.
   */
  const scan = (id: number) => {
    const alive = () => viewUnit({ id, typeId: 'Roller', health: 60, maxHealth: 120, position: position(500, 0), heading: 500 });
    const dead = viewUnit({ id, typeId: 'Roller', health: 0, maxHealth: 120, position: position(500, 0), heading: 700 });
    const at = timeline(motionIntake(), alive, dead);
    // Views arrive on time, so the Tick drawn at wall-clock `now` is now / TICK_MS − 1, and the Corpse's age is now − (DEATH + 1) · TICK_MS.
    const died = (DEATH + 1) * TICK_MS;
    const frames: { age: number; u: DrawnUnit }[] = [];
    for (let age = -TICK_MS / 2; age < 2 * LONGEST; age += STEP) {
      const u = at(died + age);
      if (!u) {
        const rising = frames.find(({ u }) => u.y > 0)!.age;
        return { frames, rising, gone: age, after: (later: number) => at(died + age + later) };
      }
      frames.push({ age, u });
    }
    throw new Error(`unit ${id}: never dropped`);
  };

  test('T55.1 a Corpse shows fill 0 from its death Tick, starts rising after its own wait and is dropped after its own rise, in sim time', () => {
    const timings = IDS.map((id) => {
      const { frames, rising, gone, after } = scan(id);
      for (const { age, u } of frames) {
        // Its last Tick alive: it turns to its death Heading like a living unit, at its last fill.
        if (age < 0) expect(u, `unit ${id} at ${age}`).toMatchObject({ fill: 0.5, y: 0, rise: 0 });
        else expect(u, `unit ${id} at ${age}`).toMatchObject({ fill: 0, tiltX: ZERO, tiltZ: ZERO });
        // Its wait: held as it died.
        if (age >= 0 && age < rising) expect(u, `unit ${id} waiting at ${age}`).toMatchObject({ x: 0.5, z: 0, y: 0, heading: 700, rise: 0, lean: ZERO, stretch: 1 });
      }
      expect(rising, `unit ${id}: wait`).toBeLessThanOrEqual(Math.max(0, CORPSE_WAIT_MS + 200) + STEP);
      expect(gone - rising, `unit ${id}: rise`).toBeGreaterThanOrEqual(CORPSE_RISE_MS * 0.8 - STEP);
      expect(gone - rising, `unit ${id}: rise`).toBeLessThanOrEqual(CORPSE_RISE_MS * 1.2 + STEP);
      expect(frames.at(-1)!.u.rise, `unit ${id}: risen`).toBeGreaterThan(0.999);
      for (const later of [STEP, TICK_MS, 10 * LONGEST]) expect(after(later), `unit ${id}: dropped, ${later} ms later`).toBeUndefined();
      return { wait: rising, rise: gone - rising };
    });
    expect(new Set(timings.map((t) => t.wait)).size, 'each its own wait').toBeGreaterThan(1);
    expect(new Set(timings.map((t) => t.rise)).size, 'each its own rise').toBeGreaterThan(1);
  });

  test('T55.3 at rise progress k a Corpse\'s base is at h + H·k² and it is drawn 1 + S·k² times its mesh height, H and S within their per-unit ranges', () => {
    for (const id of IDS) {
      const { frames, rising, gone } = scan(id);
      // Its wait and end each lie within STEP before `rising` and `gone`, so this k is off by at most STEP / rise.
      const kAt = (age: number) => (age - rising) / (gone - rising);
      const sampled = [0.25, 0.5, 0.75, 0.95].map((k) => frames.find(({ age }) => kAt(age) >= k)!);
      const H = sampled.map(({ age, u }) => u.y / kAt(age) ** 2);
      const S = sampled.map(({ age, u }) => (u.stretch - 1) / kAt(age) ** 2);
      for (const [name, values, centre] of [['H', H, CORPSE_RISE_HEIGHT], ['S', S, CORPSE_STRETCH]] as const) {
        // One curve: the same H (or S) at every k, to within the error of k.
        for (const v of values) expect(v / values[0]!, `unit ${id}: ${name} at every k, ${values}`).toBeCloseTo(1, 2);
        expect(values[0], `unit ${id}: ${name}`).toBeGreaterThanOrEqual(0.75 * centre * 0.99);
        expect(values[0], `unit ${id}: ${name}`).toBeLessThanOrEqual(1.25 * centre * 1.01);
      }
      for (const { u } of sampled) expect(u, `unit ${id}`).toMatchObject({ fill: 0, tiltX: ZERO, tiltZ: ZERO });
    }
  });

  test('pause holds a Corpse and game speed scales it: drawn as each view arrives, it is the same whatever the wall-clock time between views', () => {
    const alive = () => viewUnit({ typeId: 'Mid', health: 90, maxHealth: 120 });
    const dead = viewUnit({ typeId: 'Mid', health: 0, maxHealth: 120 });
    const atArrivals = (gap: number) => {
      const at = timeline(motionIntake(), alive, dead, (k) => k * gap);
      return Array.from({ length: Math.ceil(LONGEST / TICK_MS) + DEATH + 3 }, (_, k) => at(k * gap));
    };
    const onTime = atArrivals(TICK_MS);
    expect(onTime.some((u) => u && u.rise > 0 && u.rise < 1), 'rising').toBe(true);
    expect(onTime.at(-1), 'gone').toBeUndefined();
    expect(atArrivals(TICK_MS / 2), '2×').toEqual(onTime);
    expect(atArrivals(3 * TICK_MS), '⅓×').toEqual(onTime);
    // Paused: no view comes, and once its Tick is drawn the Corpse holds.
    const at = timeline(motionIntake(), alive, dead, (k) => (k <= DEATH + 7 ? k * TICK_MS : Infinity));
    const held = at((DEATH + 8) * TICK_MS);
    expect(held!.fill).toBe(0);
    for (const later of [10_000, 3_600_000]) expect(at((DEATH + 8) * TICK_MS + later), `${later} ms later`).toEqual(held);
  });

  test('a unit first seen at death leaves no Corpse', () => {
    const i = motionIntake();
    i.receive(seen([]), 0);
    i.receive(seen([], [viewUnit({ typeId: 'Mid', health: 0 })]), TICK_MS);
    for (const now of [TICK_MS, 2 * TICK_MS, 10 * TICK_MS]) expect(i.drawnAt(now)).toEqual([]);
  });

  test('a unit dying mid-hop waits at its hop height, its Slosh 0, then rises from it as it would from the floor', () => {
    const quarter = Math.round((HOP_STRIDE * SUB_UNITS) / 4);
    // At rest, then a quarter of a hop in the Tick it dies, or none.
    const corpse = (moves: number) => {
      const alive = () => viewUnit({ typeId: 'Mid', health: 60, maxHealth: 120, position: position(0, 0) });
      const dead = viewUnit({ typeId: 'Mid', health: 0, maxHealth: 120, position: position(moves, 0) });
      return timeline(motionIntake(), alive, dead);
    };
    const [hopping, resting] = [corpse(quarter), corpse(0)];
    const died = (DEATH + 1) * TICK_MS;
    const h = hopY(HOP_K / MID, quarter / SUB_UNITS);
    expect(hopping(died - TICK_MS / 2)!.y, 'still rising').toBeLessThan(h);
    // Held as it is at its death, not as last drawn alive.
    expect(hopping(died)).toMatchObject({ fill: 0, tiltX: ZERO, tiltZ: ZERO });
    expect(hopping(died)!.y).toBeCloseTo(h, 12);
    expect(resting(died)!.y).toBe(0);
    for (let age = 0; age < LONGEST; age += 10) {
      const [u, rest] = [hopping(died + age), resting(died + age)];
      if (!u) break;
      expect(u.y - h, `at ${age}`).toBeCloseTo(rest!.y, 12);
      expect(u, `at ${age}`).toMatchObject({ fill: 0, tiltX: ZERO, tiltZ: ZERO, stretch: rest!.stretch });
    }
    expect(hopping(died + LONGEST), 'dropped').toBeUndefined();
  });
});
