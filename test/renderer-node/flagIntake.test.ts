import { fc, test } from '@fast-check/vitest';
import { describe, expect } from 'vitest';
import { factionColours } from '../../src/renderer/factionColour';
import {
  type AnchorUnit,
  type DrawnFlag,
  FLAG_FADE_MS,
  FLAG_FADE_SIZE,
  FLAG_SPIN_DEG_PER_S,
  type FlagIntake,
  GHOST_CONFIRM_VIEWS,
  GHOST_OPACITY,
  createFlagIntake,
} from '../../src/renderer/flagIntake';
import { rendererView } from '../../src/renderer/rendererView';
import { BLOCK_HEIGHT } from '../../src/renderer/terrain';
import { type Cell, cell, centerOf } from '../../src/sim/coords';
import { type Flag, type FlagAnchor, FlagKind, FlagVolume } from '../../src/sim/flags';
import { loadLevel } from '../../src/sim/level';
import { type PlaceFlagInput, createMatch } from '../../src/sim/match';
import type { UnitId } from '../../src/sim/unit';
import type { FlagView } from '../../src/sim/view';
import { fixtureType } from '../fixtures/registry';
import { rendererViewOf, uniformRows } from '../fixtures/rendererView';
import { human, levelJson } from '../fixtures/world';

const colourOf = factionColours([
  { id: 1, player: 'human', colour: '#e0352b' },
  { id: 2, player: 'human', colour: '#3fe0b5' },
]);

const C = cell(1, 1);
const flag = (id: number, fields: Partial<Flag> = {}): Flag => ({ id, factionId: 1, kind: FlagKind.Attack, volume: FlagVolume.Low, anchor: C, ...fields });
const place = (flagKind: FlagKind, anchor: FlagAnchor): PlaceFlagInput => ({ kind: 'placeFlag', flagKind, volume: FlagVolume.Low, anchor });
/** A 3 × 3 map of visible floor holding `flags`. */
const viewOf = (...flags: Flag[]) => rendererViewOf(uniformRows(3, 3, '.'), [], flags);
type UnitAt = (id: UnitId) => AnchorUnit | undefined;
const noUnits: UnitAt = () => undefined;
const drawn = (i: FlagIntake, now: number, unitAt = noUnits) => i.drawnAt(now, unitAt);
/** The fade and spin of each drawn Flag. */
const looks = (flags: readonly DrawnFlag[]) => flags.map(({ key, opacity, size, spin }) => ({ key, opacity, size, spin }));
const SPIN_PER_MS = (FLAG_SPIN_DEG_PER_S * Math.PI) / 180 / 1000;

describe('Flag intake', () => {
  describe('colour', () => {
    // Faction 1 sees cells 0–2 of its column, faction 2 those of its own.
    const unitTypes = { Eye: fixtureType('Eye', { sightRange: () => 2 }) };
    const match = () => {
      const json = levelJson(['....', '....', '....'], 2, [
        { typeId: 'Eye', factionId: 1, position: centerOf(cell(0, 0)) },
        { typeId: 'Eye', factionId: 2, position: centerOf(cell(2, 3)) },
      ]);
      const m = createMatch(unitTypes, loadLevel(json), human(1, 2), 7);
      m.step(new Map([[1, [place(FlagKind.Attack, cell(0, 1))]], [2, [place(FlagKind.Guard, cell(2, 2))]]]));
      return m;
    };
    const coloursIn = (i: FlagIntake) => drawn(i, FLAG_FADE_MS).map((f) => [f.kind, f.colour]);

    test("T24.9 a Flag is drawn in its faction's colour, every faction's in the Observer view", () => {
      const i = createFlagIntake(colourOf);
      i.receive(rendererView(structuredClone(match().observerView())), 0);
      expect(coloursIn(i)).toEqual([
        [FlagKind.Attack, colourOf(1)],
        [FlagKind.Guard, colourOf(2)],
      ]);
    });

    test("T24.9 a Flag is drawn in its faction's colour, in that faction's own view", () => {
      for (const factionId of [1, 2]) {
        const i = createFlagIntake(colourOf);
        i.receive(rendererView(structuredClone(match().factionView(factionId))), 0);
        expect(drawn(i, FLAG_FADE_MS).map((f) => f.colour)).toEqual([colourOf(factionId)]);
      }
    });

    test("T24.9 a ghost is drawn in the colour of the faction that placed it", () => {
      const i = createFlagIntake(colourOf);
      i.receive(viewOf(), 0);
      i.placed(2, place(FlagKind.Explore, C), 0);
      expect(drawn(i, FLAG_FADE_MS).map((f) => f.colour)).toEqual([colourOf(2)]);
    });
  });

  describe('anchors', () => {
    const at = (i: FlagIntake, unitAt = noUnits) => drawn(i, 0, unitAt).map(({ x, z, floor, beamFoot, ring }) => ({ x, z, floor, beamFoot, ring }));

    test('a Cell anchor is drawn at the cell centre over the remembered top, floor or block, with its ring and beam foot there', () => {
      const i = createFlagIntake(colourOf);
      i.receive(rendererViewOf(['.:', '#='], [], [flag(1, { anchor: cell(0, 1) }), flag(2, { anchor: cell(1, 1) }), flag(3, { anchor: cell(1, 0) })]), 0);
      expect(at(i)).toEqual([
        { x: 0.5, z: 1.5, floor: 0, beamFoot: 0, ring: true },
        { x: 1.5, z: 1.5, floor: BLOCK_HEIGHT, beamFoot: BLOCK_HEIGHT, ring: true },
        { x: 1.5, z: 0.5, floor: BLOCK_HEIGHT, beamFoot: BLOCK_HEIGHT, ring: true },
      ]);
    });

    test('a ghost on a cell the faction never explored has no ring, and hovers over the floor', () => {
      const i = createFlagIntake(colourOf);
      i.receive(rendererViewOf(['.?']), 0);
      i.placed(1, place(FlagKind.Explore, cell(0, 1)), 0);
      expect(at(i)).toEqual([{ x: 0.5, z: 1.5, floor: 0, beamFoot: 0, ring: false }]);
    });

    test('a Flag on a unit follows the unit as drawn, over the floor whatever the unit height, with no ring, its beam starting at the unit top', () => {
      const i = createFlagIntake(colourOf);
      i.receive(viewOf(flag(1, { kind: FlagKind.Guard, anchor: 7 })), 0);
      const unit = (x: number) => (id: UnitId) => (id === 7 ? { x, z: 1.5, top: 0.4 } : undefined);
      expect(at(i, unit(2.25))).toEqual([{ x: 2.25, z: 1.5, floor: 0, beamFoot: 0.4, ring: false }]);
      expect(at(i, unit(2.5))).toEqual([{ x: 2.5, z: 1.5, floor: 0, beamFoot: 0.4, ring: false }]);
    });

    test('a Flag on a unit never drawn is not drawn', () => {
      const i = createFlagIntake(colourOf);
      i.receive(viewOf(flag(1, { kind: FlagKind.Guard, anchor: 7 })), 0);
      expect(drawn(i, 0)).toEqual([]);
    });

    test('a fading-out Flag stays where it was last drawn, even when its unit moves on or vanishes', () => {
      const i = createFlagIntake(colourOf);
      i.receive(viewOf(flag(1, { kind: FlagKind.Guard, anchor: 7 })), 0);
      expect(drawn(i, 0, () => ({ x: 1, z: 1, top: 0.5 }))).toHaveLength(1);
      i.receive(viewOf(), 100);
      for (const unitAt of [() => ({ x: 2, z: 2, top: 0.5 }), noUnits]) {
        expect(drawn(i, 200, unitAt).map(({ x, z, beamFoot }) => ({ x, z, beamFoot }))).toEqual([{ x: 1, z: 1, beamFoot: 0.5 }]);
      }
    });
  });

  describe('fades', () => {
    test('a Flag new in the view fades in: from FLAG_FADE_SIZE and see-through to full size and opacity over FLAG_FADE_MS', () => {
      const i = createFlagIntake(colourOf);
      i.receive(viewOf(flag(1)), 1000);
      expect(drawn(i, 1000)).toMatchObject([{ opacity: 0, size: FLAG_FADE_SIZE }]);
      expect(drawn(i, 1000 + FLAG_FADE_MS)).toMatchObject([{ opacity: 1, size: 1 }]);
      expect(drawn(i, 5000)).toMatchObject([{ opacity: 1, size: 1 }]);
    });

    test('a Flag gone from the view fades out over FLAG_FADE_MS, then is no longer drawn', () => {
      const i = createFlagIntake(colourOf);
      i.receive(viewOf(flag(1)), 0);
      i.receive(viewOf(), 1000);
      expect(drawn(i, 1000)).toMatchObject([{ opacity: 1, size: 1 }]);
      expect(drawn(i, 1000 + FLAG_FADE_MS - 1)).toHaveLength(1);
      expect(drawn(i, 1000 + FLAG_FADE_MS)).toEqual([]);
    });

    test.prop([fc.integer({ min: 0, max: FLAG_FADE_MS })])('fading in is fading out reversed', (t) => {
      const fadingIn = createFlagIntake(colourOf);
      fadingIn.receive(viewOf(flag(1)), 0);
      const fadingOut = createFlagIntake(colourOf);
      fadingOut.receive(viewOf(flag(1)), 0);
      fadingOut.receive(viewOf(), 1000);
      const [a] = drawn(fadingIn, t);
      const [b] = drawn(fadingOut, 1000 + FLAG_FADE_MS - t);
      if (t === 0) expect(b).toBeUndefined();
      else {
        expect(a!.opacity).toBeCloseTo(b!.opacity, 12);
        expect(a!.size).toBeCloseTo(b!.size, 12);
      }
    });

    test('a Flag replaced on its anchor fades out while the new one fades in', () => {
      const i = createFlagIntake(colourOf);
      i.receive(viewOf(flag(1)), 0);
      i.receive(viewOf(flag(2)), 1000);
      const [old, fresh] = drawn(i, 1000);
      expect(old).toMatchObject({ opacity: 1, size: 1 });
      expect(fresh).toMatchObject({ opacity: 0, size: FLAG_FADE_SIZE });
      expect(fresh!.key).not.toBe(old!.key);
      expect(drawn(i, 1000 + FLAG_FADE_MS)).toMatchObject([{ key: fresh!.key, opacity: 1, size: 1 }]);
    });

    const event = fc.record({
      dt: fc.integer({ min: 0, max: 2 * FLAG_FADE_MS }),
      action: fc.constantFrom('appear', 'vanish', 'same', 'ghost', 'other ghost'),
    });
    test.prop([fc.array(event, { maxLength: 12 })])('nothing jumps: at every event each Flag drawn before and after it shows the same fade and spin', (events) => {
      const i = createFlagIntake(colourOf);
      let now = 0;
      let nextId = 1;
      let shown: Flag[] = [];
      i.receive(viewOf(), now);
      for (const { dt, action } of events) {
        now += dt;
        const before = looks(drawn(i, now));
        if (action === 'appear') shown = [flag(nextId++)];
        if (action === 'vanish') shown = [];
        if (action === 'ghost') i.placed(1, place(FlagKind.Attack, C), now);
        else if (action === 'other ghost') i.placed(1, place(FlagKind.Guard, C), now);
        else i.receive(viewOf(...shown), now);
        const after = new Map(looks(drawn(i, now)).map((f) => [f.key, f]));
        for (const f of before) if (after.has(f.key)) expect(after.get(f.key)).toEqual(f);
      }
    });
  });

  describe('spin', () => {
    test('a Flag in the view spins at FLAG_SPIN_DEG_PER_S, and holds its angle while it fades out', () => {
      const i = createFlagIntake(colourOf);
      i.receive(viewOf(flag(1)), 0);
      const spin = (now: number) => drawn(i, now)[0]!.spin;
      expect(spin(0)).toBe(0);
      expect(spin(1500) - spin(500)).toBeCloseTo(1000 * SPIN_PER_MS, 9);
      i.receive(viewOf(), 2000);
      expect(spin(2000 + FLAG_FADE_MS / 2)).toBe(spin(2000));
      expect(spin(2000)).toBeCloseTo(2000 * SPIN_PER_MS, 9);
    });

    test('a ghost holds still', () => {
      const i = createFlagIntake(colourOf);
      i.placed(1, place(FlagKind.Attack, C), 0);
      expect(drawn(i, 0)[0]!.spin).toBe(0);
      expect(drawn(i, 1000)[0]!.spin).toBe(0);
    });
  });

  describe('ghost', () => {
    test('a placed Flag shows at once as a ghost: it fades in to GHOST_OPACITY at full size', () => {
      const i = createFlagIntake(colourOf);
      i.receive(viewOf(), 0);
      i.placed(1, place(FlagKind.Attack, C), 50);
      expect(drawn(i, 50)).toMatchObject([{ kind: FlagKind.Attack, x: 1.5, z: 1.5, opacity: 0, size: FLAG_FADE_SIZE }]);
      expect(drawn(i, 50 + FLAG_FADE_MS)).toMatchObject([{ opacity: GHOST_OPACITY, size: 1 }]);
    });

    test('the first view with a new Flag of the same faction, kind and anchor turns the ghost solid', () => {
      const i = createFlagIntake(colourOf);
      i.receive(viewOf(), 0);
      i.placed(1, place(FlagKind.Attack, C), 0);
      const [ghost] = drawn(i, FLAG_FADE_MS);
      i.receive(viewOf(flag(1)), 1000);
      expect(looks(drawn(i, 1000))).toEqual([{ key: ghost!.key, opacity: GHOST_OPACITY, size: 1, spin: 0 }]);
      expect(drawn(i, 1000 + FLAG_FADE_MS)).toMatchObject([{ key: ghost!.key, opacity: 1, size: 1 }]);
    });

    test('a ghost on a unit turns solid in the same way', () => {
      const i = createFlagIntake(colourOf);
      const unitAt = () => ({ x: 1, z: 1, top: 0.5 });
      i.placed(1, place(FlagKind.Guard, 7), 0);
      const [ghost] = drawn(i, 0, unitAt);
      i.receive(viewOf(flag(1, { kind: FlagKind.Guard, anchor: 7 })), 100);
      expect(drawn(i, 100 + FLAG_FADE_MS, unitAt)).toMatchObject([{ key: ghost!.key, opacity: 1 }]);
    });

    test('a ghost with no matching new Flag by view GHOST_CONFIRM_VIEWS after it was placed fades out: the input was dropped', () => {
      const i = createFlagIntake(colourOf);
      i.receive(viewOf(), 0);
      i.placed(1, place(FlagKind.Attack, C), 0);
      let now = 0;
      for (let k = 1; k < GHOST_CONFIRM_VIEWS; k++) i.receive(viewOf(), (now += 100));
      expect(drawn(i, now + FLAG_FADE_MS)).toMatchObject([{ opacity: GHOST_OPACITY }]);
      i.receive(viewOf(), (now += 100));
      expect(drawn(i, now)).toHaveLength(1);
      expect(drawn(i, now + FLAG_FADE_MS)).toEqual([]);
    });

    test('a Flag already in the view, another kind, another anchor or another faction confirms no ghost', () => {
      const i = createFlagIntake(colourOf);
      i.receive(viewOf(flag(1)), 0);
      i.placed(1, place(FlagKind.Attack, C), 0);
      const [, ghost] = drawn(i, 0);
      i.receive(viewOf(flag(1), flag(2, { kind: FlagKind.Guard }), flag(3, { anchor: cell(0, 0) }), flag(4, { factionId: 2 })), 100);
      const keys = drawn(i, 100).map((f) => f.key);
      expect(keys).toHaveLength(5);
      expect(drawn(i, 100 + FLAG_FADE_MS).find((f) => f.key === ghost!.key)).toMatchObject({ opacity: GHOST_OPACITY });
    });

    test('two ghosts on one anchor are confirmed in the order they were placed', () => {
      const i = createFlagIntake(colourOf);
      i.receive(viewOf(), 0);
      i.placed(1, place(FlagKind.Attack, C), 0);
      i.placed(1, place(FlagKind.Attack, C), 0);
      const [first, second] = drawn(i, 0);
      const solid = (now: number) => drawn(i, now).filter((f) => f.opacity === 1).map((f) => f.key);
      i.receive(viewOf(flag(1)), 100);
      expect(solid(100 + FLAG_FADE_MS)).toEqual([first!.key]);
      // The second placement replaced the first on the anchor.
      i.receive(viewOf(flag(2)), 1000);
      expect(solid(1000 + FLAG_FADE_MS)).toEqual([second!.key]);
    });
  });

  test('the volume and the assigned count are not drawn: two Flags differing only in those draw alike', () => {
    const i = createFlagIntake(colourOf);
    const [a, b]: Cell[] = [cell(0, 0), cell(2, 2)];
    const assigned = (f: Flag, n: number): FlagView => ({ ...f, assigned: n });
    i.receive(viewOf(assigned(flag(1, { anchor: a! }), 0), assigned(flag(2, { anchor: b!, volume: FlagVolume.High }), 5)), 0);
    const [fa, fb] = drawn(i, 100).map(({ key: _, x: __, z: ___, ...rest }) => rest);
    expect(fa).toEqual(fb);
  });
});
