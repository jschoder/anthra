import { describe, expect, test } from 'vitest';
import { HALF_TURN, QUARTER_TURN, bearing } from '../../src/sim/angle';
import { hitsBlocking, unitsOverlap } from '../../src/sim/collision';
import { type Cell, cell, cellOf, centerOf, position } from '../../src/sim/coords';
import { type Match, createMatch } from '../../src/sim/match';
import { MAX_STEP, accel, turnRate } from '../../src/sim/movement';
import { BLOCKED_REPATH_TICKS } from '../../src/sim/path';
import { MoveOutcome } from '../../src/sim/unit';
import { MAX_RADIUS } from '../../src/sim/unitType';
import type { ViewUnit } from '../../src/sim/view';
import { SMALLEST_RADIUS, arrivalBudget, firstUnit, lightestWeight, ticksToOutcome } from '../fixtures/movement';
import { FixtureUnitTypeId, fixtureRegistry, fixtureType, mover } from '../fixtures/registry';
import { human, level } from '../fixtures/world';

/** Grid strings for a corridor along X, one cell deep, `length` cells long, Blocking at the X indices in `walls`. */
const corridor = (length: number, walls: number[] = []) => Array.from({ length }, (_, k) => (walls.includes(k) ? '#' : '.'));

/** A mover of the smallest radius at its lightest weight: it brakes so hard that it meets obstacles at full speed. */
const lightest = (id: string, target: Cell) =>
  fixtureType(id, { collisionRadius: SMALLEST_RADIUS, weight: lightestWeight(SMALLEST_RADIUS), behavior: mover(target) });

/**
 * Steps `match` `ticks` times, calling `check` with the Observer view's units after each Tick. Returns whether some
 * unit had a step rejected while moving at full speed: MAX_STEP, less the sub-unit a re-aim's turnLimit may trim.
 */
function fullSpeedHit(match: Match, ticks: number, check: (units: readonly ViewUnit[]) => void): boolean {
  let before = match.observerView().units;
  let fullSpeedHit = false;
  for (let t = 0; t < ticks; t++) {
    match.step();
    const after = match.observerView().units;
    check(after);
    fullSpeedHit ||= after.some((u, k) => u.blockedTicks === 1 && before[k]!.speed >= MAX_STEP - 1);
    before = after;
  }
  return fullSpeedHit;
}

describe('rejected steps', () => {
  test('T19.4 a blocked step leaves the position unchanged, sets speed to 0, increments blockedTicks, and still applies the turn', () => {
    // A wall at X = 1; the unit touches its −X face, facing +X, with its target beyond the wall and off to the side.
    const target = cell(2, 2);
    const type = fixtureType('Mover', { weight: 20, behavior: mover(target) });
    const units = [{ typeId: 'Mover', factionId: 1, position: { x: 1000 - type.collisionRadius, z: 1500 }, heading: 0 }];
    const match = createMatch({ Mover: type }, level(['...', '###', '...'], 1, units), human(1), 0);
    const start = firstUnit(match).position;
    const goal = centerOf(target);
    const aim = bearing(goal.x - start.x, goal.z - start.z);
    // The turn takes two Ticks: a full turnRate, then the rest.
    expect(aim).toBeGreaterThan(turnRate(20));
    expect(aim).toBeLessThan(2 * turnRate(20));
    const headings = [turnRate(20), aim, aim, aim];
    headings.forEach((heading, t) => {
      match.step();
      expect(firstUnit(match), `Tick ${t + 1}`).toMatchObject({ position: start, speed: 0, blockedTicks: t + 1, heading });
    });
  });

  test('T19.5 when two units contest a gap in one tick, the lower UnitId wins, reproducibly', () => {
    const weight = lightestWeight(250);
    const registry = {
      East: fixtureType('East', { weight, behavior: mover(cell(5, 0)) }),
      West: fixtureType('West', { weight, behavior: mover(cell(0, 0)) }),
    };
    const r = registry.East.collisionRadius;
    // Facing each other across a gap that one first step fits into, but not two.
    const gap = Math.floor((3 * accel(weight)) / 2);
    const east = { typeId: 'East', factionId: 1, position: { x: 1500, z: 500 }, heading: 0 };
    const west = { typeId: 'West', factionId: 1, position: { x: 1500 + 2 * r + gap, z: 500 }, heading: HALF_TURN };
    for (const units of [[east, west], [west, east]]) {
      const scene = () => createMatch(registry, level(corridor(6), 1, units), human(1), 0);
      const match = scene();
      const [first, second] = match.observerView().units;
      match.step();
      const [one, two] = match.observerView().units;
      expect(one, `unit 1 is ${first!.typeId}`).toMatchObject({ id: 1, speed: accel(weight), blockedTicks: 0 });
      expect(one!.position).not.toEqual(first!.position);
      expect(two, `unit 1 is ${first!.typeId}`).toMatchObject({ id: 2, position: second!.position, speed: 0, blockedTicks: 1 });
      const again = scene();
      for (let t = 1; t <= 20; t++) {
        again.step();
        if (t > 1) match.step();
        expect(again.observerView(), `Tick ${t}`).toEqual(match.observerView());
      }
    }
  });
});

describe('unit vs unit', () => {
  test('T20.4 every faction pair collides, same faction included', () => {
    // A corridor along X: the mover heads for its far end, through a blocker standing in the way.
    const registry = { Mover: fixtureType('Mover', { behavior: mover(cell(5, 0)) }), Blocker: fixtureRegistry[FixtureUnitTypeId.Blocker]! };
    const reach = registry.Mover.collisionRadius + registry.Blocker.collisionRadius;
    for (const moverFaction of [0, 1, 2]) {
      for (const blockerFaction of [0, 1, 2]) {
        const units = [
          { typeId: 'Mover', factionId: moverFaction, position: { x: 500, z: 500 } },
          { typeId: 'Blocker', factionId: blockerFaction, position: { x: 3500, z: 500 } },
        ];
        const match = createMatch(registry, level(corridor(6), 2, units), human(1, 2), 0);
        let blocked = false;
        for (let t = 0; t < 60; t++) {
          match.step();
          const [m, b] = match.observerView().units;
          expect(b!.position.x - m!.position.x, `factions ${moverFaction} vs ${blockerFaction}`).toBeGreaterThanOrEqual(reach);
          blocked ||= m!.blockedTicks > 0;
        }
        expect(blocked, `factions ${moverFaction} vs ${blockerFaction}`).toBe(true);
      }
    }
  });

  test('T20.6 no tunnelling: a smallest-radius pair moving head-on at MAX_STEP never ends a tick past each other', () => {
    const registry = { East: lightest('East', cell(9, 0)), West: lightest('West', cell(0, 0)) };
    // Every phase of the closing distance against the step length.
    for (let phase = 0; phase < MAX_STEP; phase++) {
      const units = [
        { typeId: 'East', factionId: 1, position: { x: 500, z: 500 }, heading: 0 },
        { typeId: 'West', factionId: 2, position: { x: 9500 - phase, z: 500 }, heading: HALF_TURN },
      ];
      const match = createMatch(registry, level(corridor(10), 2, units), human(1, 2), 0);
      const hit = fullSpeedHit(match, 40, ([east, west]) => expect(east!.position.x, `phase ${phase}`).toBeLessThan(west!.position.x));
      expect(hit, `phase ${phase}: met at full speed`).toBe(true);
    }
  });

  test("T20.8 sequential visibility: when unit 1 moves into a gap, unit 2's step into the same space is rejected in that same tick", () => {
    const weight = lightestWeight(250);
    const a = accel(weight);
    const registry = {
      East: fixtureType('East', { weight, behavior: mover(cell(5, 1)) }),
      North: fixtureType('North', { weight, behavior: mover(cell(1, 5)) }),
      Still: fixtureType('Still', { weight }),
    };
    const r = registry.North.collisionRadius;
    // Unit 1 steps +X and unit 2 steps +Z, each by `a`: either step alone is legal, both together overlap.
    const p1 = position(1000, 1500);
    const p2 = position(1500, 1075);
    expect(unitsOverlap(position(p1.x + a, p1.z), r, p2, r)).toBe(false);
    expect(unitsOverlap(p1, r, position(p2.x, p2.z + a), r)).toBe(false);
    expect(unitsOverlap(position(p1.x + a, p1.z), r, position(p2.x, p2.z + a), r)).toBe(true);
    const scene = (first: string) => {
      const units = [
        { typeId: first, factionId: 1, position: p1, heading: 0 },
        { typeId: 'North', factionId: 1, position: p2, heading: QUARTER_TURN },
      ];
      const match = createMatch(registry, level(Array(6).fill('......'), 1, units), human(1), 0);
      match.step();
      return match.observerView().units;
    };
    const [moved, rejected] = scene('East');
    expect(moved!.position).toEqual(position(p1.x + a, p1.z));
    expect(rejected).toMatchObject({ position: p2, speed: 0, blockedTicks: 1 });
    // Control: with unit 1 standing still, the same step is legal.
    expect(scene('Still')[1]).toMatchObject({ position: position(p2.x, p2.z + a), blockedTicks: 0 });
  });

  test('T20.7 a unit at health = 0 blocks a mover in the same tick and is gone the next', () => {
    // A corridor along X at Z = 0: the mover (unit 1) heads for its far end, through a Neutral blocker (unit 2).
    // From an alcove off the corridor, unit 3 kills the blocker in Tick `killAt`.
    const run = (killAt: number) => {
      const registry = {
        Mover: fixtureType('Mover', { behavior: mover(cell(5, 0)) }),
        Blocker: fixtureType('Blocker'),
        Killer: fixtureType('Killer', {
          behavior: { update: (_, view) => (view.tick === killAt ? { effects: [{ kind: 'damage', target: 2, amount: 100 }] } : {}) },
        }),
      };
      const units = [
        { typeId: 'Mover', factionId: 1, position: centerOf(cell(0, 0)) },
        { typeId: 'Blocker', factionId: 0, position: centerOf(cell(3, 0)) },
        { typeId: 'Killer', factionId: 1, position: centerOf(cell(6, 1)) },
      ];
      return createMatch(registry, level(['.#', '.#', '.#', '.#', '.#', '.#', '..'], 1, units), human(1), 0);
    };
    // Control, with no kill: the first Tick whose step is rejected against the blocker.
    const control = run(0);
    let k = 0;
    while (firstUnit(control).blockedTicks === 0 && k < 60) {
      control.step();
      k++;
    }
    expect(firstUnit(control).blockedTicks).toBe(1);
    // Killed in that Tick, the blocker still rejects the same step, and is gone at its end.
    const match = run(k);
    for (let t = 0; t < k; t++) match.step();
    expect(firstUnit(match)).toEqual(firstUnit(control));
    expect(match.observerView().units.map((u) => u.id)).toEqual([1, 3]);
    // The next Tick, the way is clear.
    match.step();
    expect(firstUnit(match).blockedTicks).toBe(0);
    expect(firstUnit(match).position.x).toBeGreaterThan(firstUnit(control).position.x);
  });
});

describe('unit vs Blocking cell', () => {
  test('T21.4 at MAX_STEP with the smallest radius, no Heading ever crosses a diagonal seam', () => {
    // A barrier of Blocking cells (i + j = 7) that meet only at corners: every way across is a diagonal seam.
    const n = 8;
    const rows = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i + j === n - 1 ? '#' : '.')).join(''));
    const { grid } = level(rows);
    const seam = position(4000, 4000); // where Cells (3, 4) and (4, 3) meet
    let runs = 0;
    for (let i = 0; i < n; i++) {
      for (let j = n - i; j < n; j++) {
        // A target beyond the barrier; the unit starts `back` short of the seam on the line from the target
        // through it, so it drives straight at the seam. Over all targets, that sweeps the Headings across it,
        // and over `back`, every phase of the step length against the seam.
        const goal = centerOf(cell(i, j));
        const length = Math.hypot(goal.x - seam.x, goal.z - seam.z);
        for (let back = 2000; back < 2000 + MAX_STEP; back++) {
          const x = Math.round(seam.x - ((goal.x - seam.x) * back) / length);
          const z = Math.round(seam.z - ((goal.z - seam.z) * back) / length);
          if (hitsBlocking(grid, position(x, z), SMALLEST_RADIUS)) continue;
          const units = [{ typeId: 'Mover', factionId: 1, position: { x, z }, heading: bearing(goal.x - x, goal.z - z) }];
          const match = createMatch({ Mover: lightest('Mover', cell(i, j)) }, level(rows, 1, units), human(1), 0);
          const name = `target (${i}, ${j}) from (${x}, ${z})`;
          const hit = fullSpeedHit(match, 20, ([u]) => {
            const here = cellOf(u!.position);
            expect(here.i + here.j, name).toBeLessThan(n - 1);
          });
          expect(hit, `${name}: met at full speed`).toBe(true);
          runs++;
        }
      }
    }
    expect(runs).toBeGreaterThanOrEqual(10 * MAX_STEP);
  }, 30_000);

  test('T21.5 at MAX_STEP with the smallest radius, a head-on unit never crosses a one-cell wall', () => {
    // Every phase of the distance to the wall against the step length.
    for (let phase = 0; phase < MAX_STEP; phase++) {
      const units = [{ typeId: 'Mover', factionId: 1, position: { x: SMALLEST_RADIUS + phase, z: 500 }, heading: 0 }];
      const match = createMatch({ Mover: lightest('Mover', cell(6, 0)) }, level(corridor(7, [3]), 1, units), human(1), 0);
      const hit = fullSpeedHit(match, 30, ([u]) => expect(u!.position.x, `phase ${phase}`).toBeLessThan(3000));
      expect(hit, `phase ${phase}: met at full speed`).toBe(true);
    }
  });
});

describe('fitRadius', () => {
  /** A unit of radius 100 and `weight` in Cell (1, 1) at (x, z) facing `heading`, wanting its own Cell with `fitRadius`. */
  const fitting = (rows: string[], x: number, z: number, fitRadius: number | undefined, weight = 20, heading = 0) => {
    const intent = { target: cell(1, 1), style: { fogCost: 1, dangerCost: 0, crowdCost: 0 }, fitRadius };
    const type = fixtureType('Fitter', {
      collisionRadius: 100,
      weight,
      behavior: { update: (u) => (u.moveIntent === null && u.moveOutcome === null ? { moveIntent: intent } : {}) },
    });
    return createMatch({ Fitter: type }, level(rows, 1, [{ typeId: 'Fitter', factionId: 1, position: { x, z }, heading }]), human(1), 0);
  };

  test('T21.7 with fitRadius set, Arrived is withheld until the fit holds', () => {
    // A wall on the -X side of Cell (1, 1): a circle of 400 fits only from x = 1400 on. Facing away from the centre,
    // the unit must turn in place before it moves, so without fitRadius it arrives where it stands.
    const rows = ['###', '...', '...'];
    const control = fitting(rows, 1200, 1500, undefined, 20, HALF_TURN);
    control.step();
    expect(firstUnit(control)).toMatchObject({ moveOutcome: MoveOutcome.Arrived, position: { x: 1200, z: 1500 } });
    const match = fitting(rows, 1200, 1500, 400, 20, HALF_TURN);
    for (let t = 0; t < 100 && firstUnit(match).moveOutcome === null; t++) {
      match.step();
      const { position, moveOutcome } = firstUnit(match);
      expect(moveOutcome === MoveOutcome.Arrived, `Tick ${t + 1} at ${position.x}`).toBe(position.x >= 1400 && firstUnit(match).speed === 0);
    }
    expect(firstUnit(match).moveOutcome).toBe(MoveOutcome.Arrived);
  });

  test('T21.8 a unit in a cell whose 8 neighbours all block, with fitRadius = MAX_RADIUS, converges to the cell centre and arrives within a bounded tick count', () => {
    // Only within 500 − MAX_RADIUS of the centre on each axis does a MAX_RADIUS circle fit; the unit steers to the centre itself.
    for (const weight of [lightestWeight(100), 20, 200]) {
      for (const [x, z] of [[1100, 1100], [1900, 1100], [1100, 1900], [1900, 1900], [1500, 1100]]) {
        const match = fitting(['###', '#.#', '###'], x!, z!, MAX_RADIUS, weight);
        const limit = arrivalBudget(weight, MAX_STEP, 600);
        expect(ticksToOutcome(match, limit), `weight ${weight} from (${x}, ${z}): no outcome within ${limit} Ticks`).not.toBeNull();
        const { position, moveOutcome } = firstUnit(match);
        expect(moveOutcome).toBe(MoveOutcome.Arrived);
        expect(position, `weight ${weight} from (${x}, ${z})`).toEqual(centerOf(cell(1, 1)));
      }
    }
  });
});

describe('anticipation', () => {
  test('probes along Heading slow a unit before contact, then it creeps up to the obstacle', () => {
    const type = fixtureType('Mover', { weight: 20, behavior: mover(cell(7, 0)) });
    const blocker = fixtureRegistry[FixtureUnitTypeId.Blocker]!;
    const registry = { Mover: type, Blocker: blocker };
    const start = { typeId: 'Mover', factionId: 1, position: { x: 500, z: 500 }, heading: 0 };
    const trace = (rows: string[], units: unknown[]) => {
      const match = createMatch(registry, level(rows, 1, units), human(1), 0);
      return Array.from({ length: 150 }, () => (match.step(), firstUnit(match)));
    };
    const open = trace(corridor(8), [start]);
    // The furthest the unit's centre can get: against a wall face at x = 6000, or against a unit at x = 6500.
    const scenes = {
      wall: { trace: trace(corridor(8, [6]), [start]), limit: 6000 - type.collisionRadius },
      unit: {
        trace: trace(corridor(8), [start, { typeId: 'Blocker', factionId: 1, position: { x: 6500, z: 500 } }]),
        limit: 6500 - type.collisionRadius - blocker.collisionRadius,
      },
    };
    for (const [name, { trace: ticks, limit }] of Object.entries(scenes)) {
      // The first Tick it falls behind the open-corridor run, it is slower than full speed and has hit nothing yet.
      const k = ticks.findIndex((u, t) => u.speed !== open[t]!.speed);
      expect(open[k]!.speed, name).toBe(MAX_STEP);
      expect(ticks[k]!.speed, name).toBeLessThan(MAX_STEP);
      expect(ticks.slice(0, k + 1).every((u) => u.blockedTicks === 0), name).toBe(true);
      // At rest, it is less than one accel step short of the obstacle, and every step is rejected until it is stuck.
      const stuck = ticks.findIndex((u) => u.blockedTicks === BLOCKED_REPATH_TICKS);
      expect(stuck, name).toBeGreaterThan(k);
      const last = ticks.slice(stuck - BLOCKED_REPATH_TICKS + 1, stuck + 1);
      for (const [t, u] of last.entries()) {
        expect(u.position, name).toEqual(last[0]!.position);
        expect(u.blockedTicks, name).toBe(last[0]!.blockedTicks + t);
      }
      expect(limit - last[0]!.position.x, name).toBeGreaterThanOrEqual(0);
      expect(limit - last[0]!.position.x, name).toBeLessThan(accel(20));
    }
  });
});
