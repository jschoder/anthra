import { describe, expect, test } from 'vitest';
import type { MoveIntent, PathStyle } from '../../src/sim/behaviour';
import { type Cell, cell, cellOf, centerOf } from '../../src/sim/coords';
import { height } from '../../src/sim/grid';
import { type Match, createMatch } from '../../src/sim/match';
import { MAX_STEP } from '../../src/sim/movement';
import { BLOCKED_REPATH_TICKS, REPATH_RADIUS, pathUnits } from '../../src/sim/path';
import { MoveOutcome } from '../../src/sim/unit';
import { MAX_RADIUS, type UnitType } from '../../src/sim/unitType';
import { type ViewUnit, cellAt } from '../../src/sim/view';
import { arrivalBudget, firstUnit, lightestWeight, ticksToOutcome } from '../fixtures/movement';
import { eyeRegistry, fixtureType, mover } from '../fixtures/registry';
import { human, level, world } from '../fixtures/world';

const plain: PathStyle = { fogCost: 1000, dangerCost: 0, crowdCost: 0 };
const intentTo = (i: number, j: number, style = plain): MoveIntent => ({ target: cell(i, j), style });

/** A Match of faction-1 units, the first of `type`, on `rows` (see `level`). */
const matchOf = (types: UnitType[], rows: string[], units: { typeId: string; x: number; z: number; factionId?: number }[], factions = 1) =>
  createMatch(
    Object.fromEntries(types.map((t) => [t.id, t])),
    level(rows, factions, units.map(({ typeId, x, z, factionId = 1 }) => ({ typeId, factionId, position: { x, z } }))),
    human(...Array.from({ length: factions }, (_, k) => k + 1)),
    0,
  );

/** A type whose Behaviour returns `script[tick]` on that Tick, and nothing otherwise. */
const scripted = (script: Record<number, object>, fields: Partial<UnitType> = {}) =>
  fixtureType('Scripted', { behavior: { update: (_, view) => script[view.tick] ?? {} }, ...fields });

describe('re-path triggers', () => {
  // A 1-wide corridor along X with a Blocker in it: the unit pushes against it, so its blockedTicks count up until a
  // re-path resets them.
  const corridor = ['.', '.', '.', '.', '.', '.', '.', '.'];
  const base = intentTo(6, 0);
  /**
   * Steps a unit of `factionId` that wants `base` until its blockedTicks reach 2, then wants `variant`, converting to
   * Neutral too if `converts`: its blockedTicks before, and the unit after.
   */
  const pushAgainstBlocker = (variant: MoveIntent, factionId = 1, converts = false) => {
    const type = fixtureType('Pusher', {
      behavior: {
        update: (unit) => (unit.blockedTicks >= 2 ? { moveIntent: variant, ...(converts ? { convertToNeutral: true as const } : {}) } : { moveIntent: base }),
      },
    });
    const match = matchOf([type, fixtureType('Blocker')], corridor, [
      { typeId: 'Pusher', x: 500, z: 500, factionId },
      { typeId: 'Blocker', x: 3500, z: 500 },
    ]);
    for (let t = 0; t < 100 && firstUnit(match).blockedTicks < 2; t++) match.step();
    const before = firstUnit(match).blockedTicks;
    match.step();
    return [before, firstUnit(match)] as const;
  };

  test('T34.13 re-issuing an identical intent doesn’t re-path', () => {
    // A re-path would reset blockedTicks: at 2 they must not be due for a stuck re-path yet.
    expect(BLOCKED_REPATH_TICKS).toBeGreaterThan(2);
    expect(pushAgainstBlocker(base)).toMatchObject([2, { blockedTicks: 3 }]);
    // fitRadius changes arrival only, not the route.
    expect(pushAgainstBlocker({ ...base, fitRadius: 100 })).toMatchObject([2, { blockedTicks: 3 }]);
  });

  test('T58.3 changing only useMaxSpeed on a held intent doesn’t re-path', () => {
    const roam = { ...base, useMaxSpeed: false };
    expect(pushAgainstBlocker(roam)).toMatchObject([2, { blockedTicks: 3, moveIntent: roam }]);
  });

  test.each([
    ['the target', intentTo(7, 0)],
    ['fogCost', intentTo(6, 0, { ...plain, fogCost: 999 })],
    ['dangerCost', intentTo(6, 0, { ...plain, dangerCost: 1 })],
    ['crowdCost', intentTo(6, 0, { ...plain, crowdCost: 1 })],
  ])('T34.13 changing %s re-paths', (_, variant) => {
    // Pathing resets blockedTicks, then the step is rejected again.
    expect(pushAgainstBlocker(variant)).toMatchObject([2, { blockedTicks: 1 }]);
  });

  test('T34.17 Pathing clears repathPending and resets blockedTicks', () => {
    // The changed intent sets repathPending at commit; Pathing clears it and resets blockedTicks, then the step is
    // rejected again.
    expect(pushAgainstBlocker(intentTo(7, 0))).toMatchObject([2, { repathPending: false, blockedTicks: 1 }]);
  });

  test('T34.17 a Conversion sets repathPending', () => {
    expect(pushAgainstBlocker(base, 1, true)).toMatchObject([2, { factionId: 0, repathPending: false, blockedTicks: 1 }]);
  });

  test('a Neutral unit asking to convert to Neutral changes no faction, so it does not re-path', () => {
    expect(pushAgainstBlocker(base, 0, true)).toMatchObject([2, { factionId: 0, blockedTicks: 3 }]);
  });

  test('T34.17 a converted unit re-paths on Neutral’s Terrain memory in the Tick it converts', () => {
    // From (0, 1) to (4, 1) on open ground but for a wall at (2, 1) that the unit, seeing only its own Cell, doesn't
    // know of. Neutral knows the whole map.
    const pathAfter = (converts: boolean) => {
      const type = scripted({ 1: { moveIntent: intentTo(4, 1) }, 2: converts ? { convertToNeutral: true } : {} });
      const match = matchOf([type], ['...', '...', '.#.', '...', '...'], [{ typeId: 'Scripted', x: 500, z: 1500 }]);
      match.step();
      expect(firstUnit(match).path).toEqual([cell(4, 1)]);
      match.step();
      return firstUnit(match);
    };
    expect(pathAfter(false)).toMatchObject({ factionId: 1, path: [cell(4, 1)] });
    const converted = pathAfter(true);
    expect(converted).toMatchObject({ factionId: 0, repathPending: false });
    // Round the wall: the first turning point is beside it.
    expect(converted.path.length).toBeGreaterThan(1);
    expect([0, 2]).toContain(converted.path[0]!.j);
  });
});

describe('T34.12 the Terrain memory trigger', () => {
  /** A field of `REPATH_RADIUS + 2` rows of 7 cells, Blocking only at `walls`. */
  const field = (...walls: Cell[]) =>
    Array.from({ length: REPATH_RADIUS + 2 }, (_, i) => Array.from({ length: 7 }, (_, j) => (walls.some((w) => w.i === i && w.j === j) ? '#' : '.')).join(''));
  /**
   * A unit that never moves, seeing the whole field, wants (0, 6) from (0, 0), then in Tick 2 sets Cell `changed` to
   * height `h`: its `repathPending` and Path after Tick 2, and again after Tick 3.
   */
  const aroundChange = (rows: string[], changed: Cell, h: 0 | 1) => {
    const type = scripted(
      { 1: { moveIntent: intentTo(0, 6) }, 2: { effects: [{ kind: 'terrain', cell: changed, height: h }] } },
      { maxSpeed: () => 0, sightRange: () => REPATH_RADIUS + 4 },
    );
    const match = matchOf([type], rows, [{ typeId: 'Scripted', x: 500, z: 500 }]);
    match.step();
    const before = firstUnit(match).path;
    match.step();
    // The faction saw the change.
    expect(cellAt(match.factionView(1), changed)).toEqual({ height: h });
    const { repathPending, path } = firstUnit(match);
    match.step();
    return { before, changeTick: { repathPending, path }, nextTick: { repathPending: firstUnit(match).repathPending, path: firstUnit(match).path } };
  };

  // The unit's remaining path is the straight line X = 500: column REPATH_RADIUS lies 1000 · REPATH_RADIUS − 500
  // sub-units from it, within REPATH_RADIUS cells, and the next column beyond.
  const near = cell(REPATH_RADIUS, 3);
  const far = cell(REPATH_RADIUS + 1, 3);
  test.each<[string, string[], Cell, 0 | 1, boolean]>([
    ['Blocking→walkable within REPATH_RADIUS re-paths the next Tick', field(near), near, 0, true],
    ['Blocking→walkable outside it doesn’t', field(far), far, 0, false],
    ['walkable→Blocking within REPATH_RADIUS re-paths the next Tick', field(), near, 1, true],
    ['walkable→Blocking outside it doesn’t', field(), far, 1, false],
  ])('T34.12 %s', (_, rows, changed, h, repaths) => {
    expect(REPATH_RADIUS).toBeGreaterThan(0);
    const { before, changeTick, nextTick } = aroundChange(rows, changed, h);
    expect(before).toEqual([cell(0, 6)]);
    expect(changeTick).toEqual({ repathPending: repaths, path: before });
    expect(nextTick.repathPending).toBe(false);
  });

  test('T34.12 a change only another faction sees doesn’t re-path', () => {
    // As above, but the unit sees only its own Cell; a faction-2 Eye sees the wall dug out.
    const type = scripted({ 1: { moveIntent: intentTo(0, 6) }, 2: { effects: [{ kind: 'terrain', cell: near, height: 0 }] } }, { maxSpeed: () => 0 });
    const eye = fixtureType('Eye', { sightRange: () => REPATH_RADIUS + 4 });
    const match = matchOf([type, eye], field(near), [
      { typeId: 'Scripted', x: 500, z: 500 },
      { typeId: 'Eye', ...centerOf(cell(REPATH_RADIUS + 1, 6)), factionId: 2 },
    ], 2);
    match.step();
    match.step();
    expect([cellAt(match.factionView(1), near), cellAt(match.factionView(2), near)]).toEqual([null, { height: 0 }]);
    expect(firstUnit(match)).toMatchObject({ path: [cell(0, 6)], repathPending: false });
  });

  test('T34.12 the remaining path is a polyline: a change beside a later leg, far from the unit, re-paths', () => {
    // A U-shaped corridor of side n = 6 · REPATH_RADIUS round a solid block, a wall column beyond its far leg. A Neutral
    // unit that never moves, at (0, 0), wants (n, 0): up X = 0, across Z = n, down X = n. In Tick 2 it digs out the
    // wall beside the middle of the far leg, which a Neutral Eye sees; that cell is over REPATH_RADIUS cells from the
    // unit and from every straight line between it and a waypoint.
    const n = 6 * REPATH_RADIUS;
    const rows = Array.from({ length: n + 2 }, (_, i) =>
      Array.from({ length: n + 1 }, (_, j) => ((i > 0 && i < n && j < n) || i === n + 1 ? '#' : '.')).join(''),
    );
    const dug = cell(n + 1, n / 2);
    const type = scripted({ 1: { moveIntent: intentTo(n, 0) }, 2: { effects: [{ kind: 'terrain', cell: dug, height: 0 }] } }, { maxSpeed: () => 0 });
    const eye = fixtureType('Eye', { sightRange: () => 1 });
    const match = matchOf([type, eye], rows, [
      { typeId: 'Scripted', x: 500, z: 500, factionId: 0 },
      { typeId: 'Eye', ...centerOf(cell(n, n / 2)), factionId: 0 },
    ], 0);
    match.step();
    expect(firstUnit(match)).toMatchObject({ path: [cell(0, n), cell(n, n), cell(n, 0)], repathPending: false });
    match.step();
    expect(cellAt(match.factionView(0), dug)).toEqual({ height: 0 });
    expect(firstUnit(match).repathPending).toBe(true);
  });

  test('T34.12 a wall dug out beside the path re-routes it through the gap the next Tick', () => {
    const { before, changeTick, nextTick } = aroundChange(['...#...', '.......'], cell(0, 3), 0);
    // Round the wall at first.
    expect(before.length).toBeGreaterThan(1);
    expect(changeTick).toEqual({ repathPending: true, path: before });
    expect(nextTick).toEqual({ repathPending: false, path: [cell(0, 6)] });
  });

  test.each([
    ['unexplored→walkable never re-paths', ['..........', '..........', '..........'], 0],
    ['unexplored→Blocking within REPATH_RADIUS re-paths once', ['..........', '..........', '....#.....'], 1],
  ])('T34.12 %s', (_, rows, repaths) => {
    // A unit seeing 1 cell walks the middle row into the unexplored field, each Tick seeing new cells beside its path.
    const type = fixtureType('Walker', { sightRange: () => 1, behavior: mover(cell(1, 9)) });
    const match = matchOf([type], rows, [{ typeId: 'Walker', x: 1500, z: 500 }]);
    const explored = () => match.factionView(1).memory.explored.reduce((sum, v) => sum + v, 0);
    const start = explored();
    let pending = 0;
    for (let t = 0; t < 200 && firstUnit(match).moveOutcome === null; t++) {
      match.step();
      if (firstUnit(match).repathPending) pending++;
    }
    expect(firstUnit(match).moveOutcome).toBe(MoveOutcome.Arrived);
    expect(explored()).toBeGreaterThan(start);
    expect(pending).toBe(repaths);
  });
});

describe('following a Path', () => {
  test('T34.16 a MAX_RADIUS type at the alignment bound traverses a 1-wide L-corridor and reaches Arrived within a bounded tick count', () => {
    // Along X from Cell (0, 0) to (4, 0), then along Z to (4, 4).
    const rows = ['.####', '.####', '.####', '.####', '.....'];
    const weight = lightestWeight(MAX_RADIUS);
    const type = fixtureType('Giant', { collisionRadius: MAX_RADIUS, weight, behavior: mover(cell(4, 4)) });
    // Neutral, whose Terrain memory starts as the full Grid.
    const match = matchOf([type], rows, [{ typeId: 'Giant', x: 500, z: 500, factionId: 0 }], 0);
    // Each leg: a turn, speeding up, braking, and 4 cells at MAX_STEP.
    const limit = 2 * arrivalBudget(weight, MAX_STEP, 4000);
    expect(ticksToOutcome(match, limit), `no outcome within ${limit} Ticks`).not.toBeNull();
    expect(firstUnit(match)).toMatchObject({ moveOutcome: MoveOutcome.Arrived, path: [] });
    expect(cellOf(firstUnit(match).position)).toEqual(cell(4, 4));
  });
});

describe('route choice', () => {
  /**
   * The Path after Tick 1 of a unit of `factionId` and `sight` at the centre of `start` that wants `target` with
   * `style`, among `others` (Level unit entries) on a two-player Level.
   */
  const firstPath = (rows: string[], start: Cell, target: Cell, style: PathStyle, others: object[], factionId = 1, sight = 0) => {
    const type = scripted({ 1: { moveIntent: { target, style } } }, { sightRange: () => sight });
    const self = { typeId: 'Scripted', factionId, position: centerOf(start) };
    const match = createMatch({ ...eyeRegistry, Scripted: type }, level(rows, 2, [self, ...others]), human(1, 2), 0);
    match.step();
    return firstUnit(match).path;
  };
  const eyeAt = (r: number, factionId: number, c: Cell) => ({ typeId: `Eye${r}`, factionId, position: centerOf(c) });
  /** Which side of a wall at Z = 1 the Path goes round: the Z of its first waypoint. */
  const side = (path: Cell[]) => path[0]!.j;

  test('T34.10 with a fog shortcut and a longer known route, a high fogCost takes the known route and fogCost = 1000 takes the shortcut', () => {
    // From (0, 1) to (4, 1) round a wall at Z = 1 (string-pulling keeps a route's side only past a known wall):
    // along Z = 0 through fog in 6 steps, or along Z = 2..3 round a bump at (2, 2), explored by Eyes (6828).
    const rows = ['....', '.#..', '.##.', '.#..', '....'];
    const eyes = [cell(0, 2), cell(1, 2), cell(3, 2), cell(4, 2), cell(2, 3)].map((c) => eyeAt(1, 1, c));
    expect(side(firstPath(rows, cell(0, 1), cell(4, 1), plain, eyes))).toBe(0);
    expect(side(firstPath(rows, cell(0, 1), cell(4, 1), { ...plain, fogCost: 2000 }, eyes))).toBeGreaterThanOrEqual(2);
  });

  describe('T34.11 of two equally long routes', () => {
    // From (0, 1) to (4, 1) round a wall at Z = 1: along Z = 0 or along Z = 2, 6 steps either way. A Neutral pathing
    // unit knows the whole map.
    const rows = ['...', '.#.', '.#.', '.#.', '...'];

    test('T34.11 crowdCost > 0 picks the one that brushes fewer units', () => {
      const crowded = { ...plain, crowdCost: 1 };
      expect(side(firstPath(rows, cell(0, 1), cell(4, 1), crowded, [eyeAt(0, 0, cell(2, 0))], 0))).toBe(2);
      expect(side(firstPath(rows, cell(0, 1), cell(4, 1), crowded, [eyeAt(0, 0, cell(2, 2))], 0))).toBe(0);
    });

    test('T34.11 dangerCost > 0 picks the one farther from visible hostiles', () => {
      // From (0, 2) to (4, 2) round a wall at Z = 2, along Z = 1 or Z = 3, each with an alcove off the route at
      // (2, 0) or (2, 4). A hostile in one alcove is seen by the Eye beside it, and is within the unit's
      // dangerRadius (its sight, 2) of only the near route.
      const alcoves = ['#...#', '#.#.#', '..#..', '#.#.#', '#...#'];
      const dangerous = { ...plain, dangerCost: 1 };
      const eyes = [eyeAt(1, 0, cell(2, 1)), eyeAt(1, 0, cell(2, 3))];
      expect(side(firstPath(alcoves, cell(0, 2), cell(4, 2), dangerous, [...eyes, eyeAt(0, 1, cell(2, 0))], 0, 2))).toBe(3);
      expect(side(firstPath(alcoves, cell(0, 2), cell(4, 2), dangerous, [...eyes, eyeAt(0, 1, cell(2, 4))], 0, 2))).toBe(1);
    });
  });
});

describe('T34.8 routing uses Terrain memory', () => {
  test('T34.8 a corridor that is open live but remembered as Blocking is not used', () => {
    // From (0, 1) to (4, 1) round a wall at Z = 1, which Neutral remembers. Opened live behind its back, before any
    // refresh, the straight way is open but stays unused.
    const type = fixtureType('Walker', { behavior: mover(cell(4, 1)) });
    const state = world({ Walker: type }, ['...', '.#.', '.#.', '.#.', '...'], 0, [{ typeId: 'Walker', factionId: 0, position: centerOf(cell(0, 1)) }]);
    for (const i of [1, 2, 3]) state.grid.cells[i]![1] = { height: height(0) };
    const unit = state.units.byId.get(1)!;
    unit.moveIntent = intentTo(4, 1);
    unit.repathPending = true;
    pathUnits({ Walker: type }, state);
    expect(unit.path.length).toBeGreaterThan(1);
    expect(unit.path[0]!.j).not.toBe(1);
  });

  test('T34.8 an unexplored live wall is routed through, then re-pathed once seen', () => {
    // From (0, 1) to (4, 1) on open ground but for a wall at (2, 1) that the unit, seeing 1 cell, hasn't seen yet.
    const type = fixtureType('Walker', { sightRange: () => 1, behavior: mover(cell(4, 1)) });
    const match = matchOf([type], ['...', '...', '.#.', '...', '...'], [{ typeId: 'Walker', x: 500, z: 1500 }]);
    const wallKnown = () => cellAt(match.factionView(1), cell(2, 1)) !== null;
    expect(wallKnown()).toBe(false);
    match.step();
    expect(firstUnit(match).path).toEqual([cell(4, 1)]);
    let rerouted = false;
    for (let t = 0; t < 200 && firstUnit(match).moveOutcome === null; t++) {
      const seen = wallKnown();
      match.step();
      const { path } = firstUnit(match);
      if (path.length > 1 && !rerouted) {
        rerouted = true;
        expect(seen, 'the wall was seen before the re-path').toBe(true);
        // Round the wall: the first turning point is beside it.
        expect([0, 2]).toContain(path[0]!.j);
      }
    }
    expect(rerouted).toBe(true);
    expect(firstUnit(match).moveOutcome).toBe(MoveOutcome.Arrived);
    expect(cellOf(firstUnit(match).position)).toEqual(cell(4, 1));
  });
});

describe('stuck re-path', () => {
  /** Steps `match` until its first unit has an outcome: the Observer views of every Tick, the first one at Tick 0. */
  const history = (match: Match, limit: number) => {
    const views = [match.observerView()];
    while (views.at(-1)!.units[0]!.moveOutcome === null && views.length <= limit) {
      match.step();
      views.push(match.observerView());
    }
    return views.map((v) => v.units);
  };

  test('T34.14 a stationary unit in the only 1-wide corridor makes a stuck unit behind it Unreachable', () => {
    const type = fixtureType('Follower', { behavior: mover(cell(7, 0)) });
    const match = matchOf([type, fixtureType('Blocker')], ['.', '.', '.', '.', '.', '.', '.', '.'], [
      { typeId: 'Follower', x: 500, z: 500 },
      { typeId: 'Blocker', x: 4500, z: 500 },
    ]);
    const ticks = history(match, 200);
    const [before, after] = ticks.slice(-2).map((units) => units[0]!);
    expect(after).toMatchObject({ moveOutcome: MoveOutcome.Unreachable, moveIntent: null, path: [], repathPending: false, blockedTicks: 0 });
    // It was the stuck re-path: the Tick before, the unit had just reached the threshold, against the Blocker.
    expect(before).toMatchObject({ blockedTicks: BLOCKED_REPATH_TICKS, repathPending: true, speed: 0 });
    expect(after!.position).toEqual(before!.position);
    expect(cellOf(after!.position).i).toBeLessThan(4);
  });

  test('T34.14 a moving unit in the only 1-wide corridor is no obstacle', () => {
    // A light follower catches up with a slow lead heading past its target, and keeps getting stuck behind it.
    const follower = fixtureType('Follower', { weight: lightestWeight(250), behavior: mover(cell(9, 0)) });
    const lead = fixtureType('Lead', { maxSpeed: () => 10, behavior: mover(cell(11, 0)) });
    const match = matchOf([follower, lead], Array<string>(12).fill('.'), [
      { typeId: 'Follower', x: 500, z: 500 },
      { typeId: 'Lead', x: 2500, z: 500 },
    ]);
    const ticks = history(match, 2000);
    expect(ticks.at(-1)![0]).toMatchObject({ moveOutcome: MoveOutcome.Arrived });
    // The follower was stuck behind the lead while it moved: those re-paths found the corridor open.
    const stuckBehindMover = ticks.filter(([f, l]) => f!.repathPending && f!.blockedTicks === BLOCKED_REPATH_TICKS && l!.speed > 0);
    expect(stuckBehindMover.length).toBeGreaterThan(0);
  });

  // Engine limitation (issue 27): a unit touching a standing unit that lies between it and its waypoint can neither
  // step nor be routed round it. Its stuck re-path keeps the same route, so the move never ends. This flips to a pass
  // once 27 is fixed.
  test.fails('engine issue 27: a unit wedged against a standing unit still ends its move, Arrived or Unreachable', () => {
    // As the Pyramid in T44.4 met it: exactly touching a Post on (8, 8), headed for (9, 7) along a line into the Post.
    const wedged = fixtureType('Wedged', { collisionRadius: 400, weight: 60, maxSpeed: () => 40, sightRange: () => 14, behavior: mover(cell(9, 7)) });
    const units = [
      { typeId: 'Wedged', factionId: 1, position: { x: 8092, z: 7994 }, heading: 3876 },
      { typeId: 'Post', factionId: 1, position: centerOf(cell(8, 8)) },
    ];
    const match = createMatch({ Wedged: wedged, Post: fixtureType('Post') }, level(Array<string>(10).fill('.'.repeat(10)), 1, units), human(1), 0);
    expect(ticksToOutcome(match, 10 * BLOCKED_REPATH_TICKS)).not.toBeNull();
  });

  test('T34.15 overcrowded target: units fill the target cell until one stalls at its edge, and that one ends Unreachable while the rest end Arrived', () => {
    // Four small units queue along a 1-wide corridor for its last Cell, nearest first.
    const type = fixtureType('Queuer', { collisionRadius: 100, behavior: mover(cell(9, 0)) });
    const match = matchOf([type], Array<string>(10).fill('.'), [8500, 7500, 6500, 5500].map((x) => ({ typeId: 'Queuer', x, z: 500 })));
    const ticks: ViewUnit[][] = [];
    for (let t = 0; t < 500 && match.observerView().units.some((u) => u.moveOutcome === null); t++) {
      match.step();
      ticks.push([...match.observerView().units]);
    }
    const last = ticks.at(-1)!;
    for (const unit of last.slice(0, 3)) {
      expect(unit.moveOutcome).toBe(MoveOutcome.Arrived);
      expect(cellOf(unit.position)).toEqual(cell(9, 0));
    }
    const staller = last[3]!;
    expect(staller).toMatchObject({ moveOutcome: MoveOutcome.Unreachable, speed: 0 });
    expect(cellOf(staller.position)).toEqual(cell(8, 0));
    // Its last re-path was the stuck one.
    const end = ticks.findIndex((units) => units[3]!.moveOutcome !== null);
    expect(ticks[end - 1]![3]).toMatchObject({ repathPending: true, blockedTicks: BLOCKED_REPATH_TICKS });
  });
});

describe('Unreachable', () => {
  test('T34.9 a known-Blocking target gives Unreachable in that Tick’s Pathing phase and clears the intent', () => {
    // A wall the unit sees, and an off-map cell.
    for (const target of [cell(2, 0), cell(-1, 0)]) {
      const type = scripted({ 1: { moveIntent: intentTo(target.i, target.j) } }, { sightRange: () => 3 });
      const match = matchOf([type], ['...', '...', '#..'], [{ typeId: 'Scripted', x: 500, z: 500 }]);
      match.step();
      expect(firstUnit(match)).toMatchObject({ moveIntent: null, moveOutcome: MoveOutcome.Unreachable, path: [], speed: 0, position: { x: 500, z: 500 } });
    }
  });
});
