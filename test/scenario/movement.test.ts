import { describe, expect, test } from 'vitest';
import { QUARTER_TURN, displacement, turnDelta } from '../../src/sim/angle';
import type { BehaviourResult, MoveIntent } from '../../src/sim/behaviour';
import { cell, cellOf } from '../../src/sim/coords';
import { createMatch } from '../../src/sim/match';
import { MAX_STEP, ROAM_SPEED, decel, turnRate } from '../../src/sim/movement';
import { BLOCKED_REPATH_TICKS } from '../../src/sim/path';
import { MoveOutcome } from '../../src/sim/unit';
import type { UnitType } from '../../src/sim/unitType';
import { arrivalBudget, firstUnit, lightestWeight, ticksToOutcome } from '../fixtures/movement';
import { fixtureType, mover } from '../fixtures/registry';
import { level } from '../fixtures/world';

const human = (...ids: number[]) => ({ factions: ids.map((id) => ({ id, player: 'human' as const })) });
const style = { fogCost: 1, dangerCost: 0, crowdCost: 0 };
const intentTo = (i: number, j: number): MoveIntent => ({ target: cell(i, j), style });

/** A Match of one faction-1 unit of `type`, at (x, z) facing `heading`, on an open grid of `width` × `depth`. */
const alone = (type: UnitType, x: number, z: number, heading = 0, width = 12, depth = 12) =>
  createMatch(
    { [type.id]: type },
    level(Array(width).fill('.'.repeat(depth)), 1, [{ typeId: type.id, factionId: 1, position: { x, z }, heading }]),
    human(1),
    0,
  );

/** A type whose Behaviour returns `script[tick]` on that Tick, and nothing otherwise. */
const scripted = (script: Record<number, BehaviourResult>, fields: Partial<UnitType> = {}) =>
  fixtureType('Scripted', { behavior: { update: (_, view) => script[view.tick] ?? {} }, ...fields });

describe('MoveIntent commit', () => {
  test('a returned intent is committed: the unit holds it, its Path is the target cell alone, and moveOutcome is empty', () => {
    const match = alone(scripted({ 1: { moveIntent: intentTo(7, 3) } }), 500, 500);
    expect(firstUnit(match)).toMatchObject({ moveIntent: null, moveOutcome: null, speed: 0, path: [] });
    match.step();
    expect(firstUnit(match)).toMatchObject({ moveIntent: intentTo(7, 3), moveOutcome: null, path: [{ i: 7, j: 3 }] });
  });

  test('a null intent cancels: the unit holds no intent and an empty Path', () => {
    const match = alone(scripted({ 1: { moveIntent: intentTo(7, 3) }, 2: { moveIntent: null } }), 500, 500);
    match.step();
    match.step();
    expect(firstUnit(match)).toMatchObject({ moveIntent: null, moveOutcome: null, path: [] });
  });
});

describe('steering', () => {
  describe('T19.3 a unit with a target directly behind or beside it reaches Arrived within a bounded tick count (no orbiting)', () => {
    // From the centre of Cell (5, 5) facing +X: the target two cells behind, to the left and to the right.
    const targets = { behind: cell(3, 5), left: cell(5, 7), right: cell(5, 3) };
    for (const weight of [lightestWeight(250), 7, 20, 100, 1000]) {
      for (const maxSpeed of [1, 40, MAX_STEP]) {
        test(`weight ${weight}, maxSpeed ${maxSpeed}`, () => {
          for (const [side, target] of Object.entries(targets)) {
            const type = fixtureType('Mover', { weight, maxSpeed: () => maxSpeed, behavior: mover(target) });
            const match = alone(type, 5500, 5500);
            const limit = arrivalBudget(weight, maxSpeed, 2000);
            expect(ticksToOutcome(match, limit), `${side}: no outcome within ${limit} Ticks`).not.toBeNull();
            const unit = firstUnit(match);
            expect(unit, side).toMatchObject({ moveOutcome: MoveOutcome.Arrived, moveIntent: null, path: [], speed: 0 });
            expect(cellOf(unit.position), side).toEqual(target);
          }
        });
      }
    }
  });

  test('a unit already at its target cell centre arrives in the first Movement phase, without turning or moving', () => {
    const match = alone(fixtureType('Mover', { behavior: mover(cell(2, 1)) }), 2500, 1500, 777);
    match.step();
    expect(firstUnit(match)).toMatchObject({ moveOutcome: MoveOutcome.Arrived, moveIntent: null, path: [], speed: 0, heading: 777, position: { x: 2500, z: 1500 } });
  });

  test('a unit turns toward its target by at most turnRate per Tick, and each step is its speed along its new Heading', () => {
    const match = alone(fixtureType('Mover', { weight: 20, behavior: mover(cell(5, 11)) }), 5500, 5500, 0);
    let before = firstUnit(match);
    for (let t = 0; t < 20; t++) {
      match.step();
      const after = firstUnit(match);
      expect(Math.abs(turnDelta(before.heading, after.heading))).toBeLessThanOrEqual(turnRate(20));
      if (t === 0) expect(after.heading).toBe(turnRate(20));
      const { dx, dz } = displacement(after.speed, after.heading);
      expect(after.position).toEqual({ x: before.position.x + dx, z: before.position.z + dz });
      before = after;
    }
    expect(before.speed).toBeGreaterThan(0);
    expect(Math.abs(turnDelta(before.heading, QUARTER_TURN))).toBeLessThan(turnRate(20));
  });

  test('T19.6 a cancelled unit coasts to a stop along its Heading, losing decel each Tick, with no outcome', () => {
    const type = scripted({ 1: { moveIntent: intentTo(11, 0) }, 12: { moveIntent: null } }, { weight: 20 });
    const match = alone(type, 500, 500, 0);
    for (let t = 0; t < 12; t++) match.step();
    const speeds = [firstUnit(match).speed];
    expect(speeds[0]).toBeGreaterThan(decel(20));
    while (speeds.at(-1)! > 0) {
      const before = firstUnit(match);
      match.step();
      const after = firstUnit(match);
      expect(after.speed).toBe(Math.max(0, before.speed - decel(20)));
      expect(after.position).toEqual({ x: before.position.x + after.speed, z: 500 });
      expect(after).toMatchObject({ heading: 0, moveIntent: null, moveOutcome: null });
      speeds.push(after.speed);
    }
  });

  test('T19.6 a new intent after Arrived resets moveOutcome and sets off again', () => {
    const type = scripted({ 1: { moveIntent: intentTo(0, 0) }, 3: { moveIntent: intentTo(0, 4) } });
    const match = alone(type, 500, 500, QUARTER_TURN);
    match.step();
    match.step();
    expect(firstUnit(match).moveOutcome).toBe(MoveOutcome.Arrived);
    match.step();
    expect(firstUnit(match)).toMatchObject({ moveOutcome: null, moveIntent: intentTo(0, 4), path: [{ i: 0, j: 4 }] });
    expect(firstUnit(match).speed).toBeGreaterThan(0);
  });
});

describe('T19.6 lifecycle', () => {
  test('T19.6 a unit with a reachable target ends Arrived; one with a known-Blocking target ends Unreachable at once, and a new intent resets it', () => {
    const type = scripted({ 1: { moveIntent: intentTo(-1, 0) }, 2: { moveIntent: intentTo(0, 1) } });
    const match = alone(type, 500, 500, QUARTER_TURN);
    match.step();
    expect(firstUnit(match)).toMatchObject({ moveOutcome: MoveOutcome.Unreachable, moveIntent: null, path: [] });
    match.step();
    expect(firstUnit(match)).toMatchObject({ moveOutcome: null, moveIntent: intentTo(0, 1) });
    expect(ticksToOutcome(match, 100)).not.toBeNull();
    expect(firstUnit(match)).toMatchObject({ moveOutcome: MoveOutcome.Arrived, moveIntent: null, path: [] });
  });

  test('T19.6 a stuck unit re-paths after BLOCKED_REPATH_TICKS rejected steps, and ends Unreachable when no way is left', () => {
    // A 1-wide corridor along X with a Blocker standing in it.
    const units = [
      { typeId: 'Mover', factionId: 1, position: { x: 500, z: 500 } },
      { typeId: 'Blocker', factionId: 1, position: { x: 3500, z: 500 } },
    ];
    const registry = { Mover: fixtureType('Mover', { behavior: mover(cell(5, 0)) }), Blocker: fixtureType('Blocker') };
    const match = createMatch(registry, level(['.', '.', '.', '.', '.', '.'], 1, units), human(1), 0);
    const blocked: number[] = [];
    while (firstUnit(match).moveOutcome === null && blocked.length < 200) {
      match.step();
      blocked.push(firstUnit(match).blockedTicks);
    }
    // Rejected steps count up to the threshold, which flags the re-path; that Pathing phase finds no way.
    expect(blocked.slice(-BLOCKED_REPATH_TICKS - 1)).toEqual([...Array.from({ length: BLOCKED_REPATH_TICKS }, (_, k) => k + 1), 0]);
    expect(firstUnit(match)).toMatchObject({ moveOutcome: MoveOutcome.Unreachable, moveIntent: null, path: [], repathPending: false });
  });
});

describe('speed limits', () => {
  test('T20.5 a unit with maxSpeed > MAX_STEP steps at most MAX_STEP', () => {
    // Along an axis, and off it, where rounding each component can lengthen a step past MAX_STEP but never to MAX_STEP + 1.
    for (const [maxSpeed, target] of [[MAX_STEP + 50, cell(11, 0)], [10 * MAX_STEP, cell(11, 6)]] as const) {
      const match = alone(fixtureType('Mover', { weight: 20, maxSpeed: () => maxSpeed, behavior: mover(target) }), 500, 500);
      const speeds: number[] = [];
      let before = firstUnit(match);
      while (before.moveOutcome === null) {
        match.step();
        const after = firstUnit(match);
        const dx = after.position.x - before.position.x;
        const dz = after.position.z - before.position.z;
        expect(dx * dx + dz * dz).toBeLessThan((MAX_STEP + 1) ** 2);
        speeds.push(after.speed);
        before = after;
      }
      expect(Math.max(...speeds)).toBe(MAX_STEP);
    }
  });

  describe('roam speed', () => {
    /** The top speed of a weight-20 unit of `maxSpeed` on its way 11 cells along X, to arrival, with `useMaxSpeed` if given. */
    const topSpeed = (maxSpeed: number, useMaxSpeed?: boolean) => {
      const intent = useMaxSpeed === undefined ? intentTo(11, 0) : { ...intentTo(11, 0), useMaxSpeed };
      const match = alone(scripted({ 1: { moveIntent: intent } }, { weight: 20, maxSpeed: () => maxSpeed }), 500, 500);
      const limit = arrivalBudget(20, Math.min(ROAM_SPEED, maxSpeed), 11000);
      let top = 0;
      for (let t = 0; t < limit && firstUnit(match).moveOutcome === null; t++) {
        match.step();
        top = Math.max(top, firstUnit(match).speed);
      }
      expect(firstUnit(match).moveOutcome).toBe(MoveOutcome.Arrived);
      return top;
    };
    // A MaxSpeed below ROAM_SPEED.
    const slow = Math.floor(ROAM_SPEED / 2);

    test('T58.2 with useMaxSpeed false, a unit never exceeds min(ROAM_SPEED, MaxSpeed, MAX_STEP), also for a type whose MaxSpeed is below ROAM_SPEED', () => {
      expect(slow).toBeGreaterThan(0);
      expect(topSpeed(MAX_STEP, false)).toBe(Math.min(ROAM_SPEED, MAX_STEP));
      expect(topSpeed(slow, false)).toBe(slow);
    });

    test.each([['without useMaxSpeed', undefined], ['with useMaxSpeed true', true]])('T58.2 %s, the cap stays min(MaxSpeed, MAX_STEP)', (_, useMaxSpeed) => {
      expect(topSpeed(MAX_STEP, useMaxSpeed)).toBe(MAX_STEP);
      expect(topSpeed(slow, useMaxSpeed)).toBe(slow);
    });

    test('T58.3 changing only useMaxSpeed on a held intent applies the new cap from that Tick', () => {
      const roam = { ...intentTo(11, 0), useMaxSpeed: false };
      const match = alone(scripted({ 1: { moveIntent: intentTo(11, 0) }, 20: { moveIntent: roam } }, { weight: 20 }), 500, 500);
      for (let t = 1; t < 20; t++) match.step();
      const before = firstUnit(match);
      expect(before.speed).toBeGreaterThan(ROAM_SPEED + decel(20));
      match.step();
      // It brakes at its own decel, as for any drop in the speed it wants.
      expect(firstUnit(match)).toMatchObject({ moveIntent: roam, speed: before.speed - decel(20) });
    });
  });

  test('an immobile unit (maxSpeed 0) turns toward its target but never moves', () => {
    const match = alone(fixtureType('Mover', { maxSpeed: () => 0, behavior: mover(cell(5, 9)) }), 5500, 5500, 0);
    for (let t = 0; t < 30; t++) match.step();
    expect(firstUnit(match)).toMatchObject({ position: { x: 5500, z: 5500 }, speed: 0, heading: QUARTER_TURN, moveOutcome: null });
  });

  test.each([1.5, -1, NaN, 2 ** 53])('a maxSpeed of %s throws, naming the UnitType', (maxSpeed) => {
    const match = alone(fixtureType('Mover', { maxSpeed: () => maxSpeed, behavior: mover(cell(5, 9)) }), 5500, 5500);
    expect(() => match.step()).toThrow(new RegExp(`^unitTypes\\.Mover\\.maxSpeed: expected an integer ≥ 0, got ${maxSpeed}$`));
  });

  test("another faction sees a unit's speed", () => {
    const type = fixtureType('Mover', { behavior: mover(cell(5, 0)), sightRange: () => 9 });
    const units = [
      { typeId: 'Mover', factionId: 1, position: { x: 500, z: 500 } },
      { typeId: 'Mover', factionId: 2, position: { x: 500, z: 1500 } },
    ];
    const match = createMatch({ Mover: type }, level(['..', '..', '..', '..', '..', '..'], 2, units), human(1, 2), 0);
    match.step();
    match.step();
    const speed = firstUnit(match).speed;
    expect(speed).toBeGreaterThan(0);
    expect(match.factionView(2).visibleOthers[0]).toMatchObject({ id: 1, speed });
  });
});
