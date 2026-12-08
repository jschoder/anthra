import { describe, expect, test } from 'vitest';
import { type PathStyle, validateResult } from '../../src/sim/behaviour';
import { type Cell, cell, position } from '../../src/sim/coords';
import type { SimState } from '../../src/sim/match';
import { dangerRadius, findRoute, pullString, sweepClear } from '../../src/sim/path';
import type { UnitId } from '../../src/sim/unit';
import { buildFactionView } from '../../src/sim/view';
import { eyeRegistry as eyes, fixtureType } from '../fixtures/registry';
import { world } from '../fixtures/world';

/** An Eye of range `r` for `factionId` at the centre of Cell (i, j). */
const eye = (r: number, factionId: number, i: number, j: number) => ({
  typeId: `Eye${r}`,
  factionId,
  position: { x: 1000 * i + 500, z: 1000 * j + 500 },
});

/** A grid of `width` rows of `depth` open cells. */
const open = (width: number, depth = width) => Array.from({ length: width }, () => '.'.repeat(depth));

const plain: PathStyle = { fogCost: 1000, dangerCost: 0, crowdCost: 0 };

/** Unit `id`'s route in `state` to `target`, on its faction's view. */
function route(state: SimState, id: UnitId, target: Cell, style = plain, dangerRadius = 0) {
  const unit = state.units.byId.get(id)!;
  return findRoute(buildFactionView(eyes, state, unit.factionId), { unit, intent: { target, style }, dangerRadius });
}

describe('step cost ([34])', () => {
  test('T34.1 a step into a known walkable cell costs b: 1000 orthogonally, 1414 diagonally', () => {
    const state = world(eyes, open(2), 1, [eye(2, 1, 0, 0)]);
    expect(route(state, 1, cell(0, 1))).toMatchObject({ cells: [cell(0, 0), cell(0, 1)], cost: 1000 });
    expect(route(state, 1, cell(1, 1))).toMatchObject({ cells: [cell(0, 0), cell(1, 1)], cost: 1414 });
  });

  test('T34.1 a step into an unexplored cell costs floor(b · fogCost / 1000), above or below 1000', () => {
    const state = world(eyes, open(2), 1, [eye(0, 1, 0, 0)]);
    const fog = (fogCost: number) => ({ ...plain, fogCost });
    expect(route(state, 1, cell(0, 1), fog(1501))).toMatchObject({ cost: 1501 });
    expect(route(state, 1, cell(1, 1), fog(1501))).toMatchObject({ cells: [cell(0, 0), cell(1, 1)], cost: 2122 });
    expect(route(state, 1, cell(1, 1), fog(1))).toMatchObject({ cost: 1 });
    expect(route(state, 1, cell(1, 1), fog(707))).toMatchObject({ cost: 999 });
  });

  test('T34.1 a known Blocking cell and an off-map cell are impassable, as a target or on the way', () => {
    // Cell (1, 0) blocks the only way; (2, 0) behind it is unexplored, so it is no target to give up on at once.
    const state = world(eyes, ['.', '#', '.'], 1, [eye(2, 1, 0, 0)]);
    expect(route(state, 1, cell(1, 0))).toEqual({ cells: null, expanded: 0 });
    expect(route(state, 1, cell(-1, 0))).toEqual({ cells: null, expanded: 0 });
    expect(route(state, 1, cell(0, 1))).toEqual({ cells: null, expanded: 0 });
    expect(route(state, 1, cell(2, 0))).toEqual({ cells: null, expanded: 1 });
  });

  test('T34.1 the route to the unit’s own Cell is that Cell, at cost 0', () => {
    expect(route(world(eyes, open(2), 1, [eye(0, 1, 1, 1)]), 1, cell(1, 1))).toEqual({ cells: [cell(1, 1)], cost: 0, expanded: 1 });
  });
});

describe('PathStyle ([34])', () => {
  const context = { registry: eyes, type: eyes.Eye0!, bounds: { width: 1, depth: 1 }, lastUnitId: 0 };
  const intent = (style: Partial<PathStyle>) => ({ moveIntent: { target: cell(0, 0), style: { ...plain, ...style } } });

  test.each([
    ['fogCost < 1', { fogCost: 0 }, /^result\.moveIntent\.style\.fogCost: expected an integer ≥ 1, got 0$/],
    ['dangerCost < 0', { dangerCost: -1 }, /^result\.moveIntent\.style\.dangerCost: expected an integer ≥ 0, got -1$/],
    ['crowdCost < 0', { crowdCost: -1 }, /^result\.moveIntent\.style\.crowdCost: expected an integer ≥ 0, got -1$/],
  ])('T34.5 a PathStyle with %s throws, naming the field', (_, style, message) => {
    expect(() => validateResult(intent(style), context)).toThrow(message);
  });

  test('T34.5 fogCost 1 and dangerCost, crowdCost 0 are the bounds, and pass', () => {
    expect(() => validateResult(intent({ fogCost: 1, dangerCost: 0, crowdCost: 0 }), context)).not.toThrow();
  });
});

describe('danger and crowd ([34])', () => {
  // The pathing unit 1 stands in Cell (3, 3), seeing 2 cells; each test reads one step's cost into Cell (3, 4).
  const c = cell(3, 4);

  test('T34.6 dangerRadius is the unit’s sightRange, validated like it', () => {
    const state = world(eyes, open(3), 1, [eye(2, 1, 1, 1)]);
    const unit = state.units.byId.get(1)!;
    expect(dangerRadius(eyes.Eye2!, unit, state.factions[1]!)).toBe(2);
    const bad = fixtureType('Bad', { sightRange: () => -1 });
    expect(() => dangerRadius(bad, unit, state.factions[1]!)).toThrow(/^unitTypes\.Bad\.sightRange: expected an integer ≥ 0, got -1$/);
  });

  test('T34.6 danger(c) counts the hostile units in the Faction view whose Cell is in the dangerRadius disc around c', () => {
    const state = world(eyes, open(7), 2, [
      eye(2, 1, 3, 3),
      eye(0, 2, 3, 2), // hostile, di² + dj² = 4 = R²: counts
      eye(0, 2, 2, 2), // hostile, 5 > R²: doesn't
      eye(0, 2, 3, 6), // hostile in the disc, but in fog: doesn't
      eye(0, 0, 4, 4), // Neutral in the disc: doesn't
      eye(0, 1, 2, 4), // own in the disc: doesn't
    ]);
    const R = dangerRadius(eyes.Eye2!, state.units.byId.get(1)!, state.factions[1]!);
    expect(route(state, 1, c, { ...plain, dangerCost: 7 }, R)).toMatchObject({ cells: [cell(3, 3), c], cost: 1000 + 7 * 1 });
  });

  test('T34.6 for a Neutral pathing unit every visible player unit is hostile, and its fellow Neutrals are not', () => {
    const state = world(eyes, open(7), 2, [eye(2, 0, 3, 3), eye(0, 1, 3, 2), eye(0, 2, 4, 4), eye(0, 0, 2, 4), eye(0, 2, 3, 6)]);
    expect(route(state, 1, c, { ...plain, dangerCost: 7 }, 2)).toMatchObject({ cost: 1000 + 7 * 2 });
  });

  test('T34.7 crowd(c) counts own and visible other units in the 3×3 block around c, moving or not, never the pathing unit', () => {
    const state = world(eyes, open(7), 2, [
      eye(2, 1, 3, 3), // the pathing unit, in the block: doesn't count
      eye(0, 1, 2, 5), // own, moving: counts
      eye(0, 2, 4, 3), // other faction, visible: counts
      eye(0, 0, 2, 3), // Neutral, visible: counts
      eye(0, 2, 4, 5), // other faction in fog: doesn't
      eye(0, 1, 3, 6), // own, outside the block: doesn't
      eye(0, 1, 1, 4), // own, outside the block: doesn't
    ]);
    state.units.byId.get(2)!.speed = 100;
    expect(route(state, 1, c, { ...plain, crowdCost: 5 })).toMatchObject({ cells: [cell(3, 3), c], cost: 1000 + 5 * 3 });
  });
});

describe('corner cutting ([34])', () => {
  test('T34.2 a diagonal step is allowed when both orthogonal neighbours are walkable, known or unexplored', () => {
    expect(route(world(eyes, open(2), 1, [eye(2, 1, 0, 0)]), 1, cell(1, 1))).toMatchObject({ cells: [cell(0, 0), cell(1, 1)] });
    expect(route(world(eyes, open(2), 1, [eye(0, 1, 0, 0)]), 1, cell(1, 1))).toMatchObject({ cells: [cell(0, 0), cell(1, 1)] });
  });

  test.each([
    ['(0, 1) Blocking', ['.#', '..'], [cell(0, 0), cell(1, 0), cell(1, 1)]],
    ['(1, 0) Blocking', ['..', '#.'], [cell(0, 0), cell(0, 1), cell(1, 1)]],
  ])('T34.2 a diagonal step is refused when one orthogonal neighbour is Blocking: %s', (_, rows, cells) => {
    expect(route(world(eyes, rows, 1, [eye(2, 1, 0, 0)]), 1, cell(1, 1))).toMatchObject({ cells, cost: 2000 });
  });

  test('T34.2 a diagonal step through a diagonal seam is refused', () => {
    expect(route(world(eyes, ['.#', '#.'], 1, [eye(2, 1, 0, 0)]), 1, cell(1, 1))).toEqual({ cells: null, expanded: 1 });
  });
});

describe('stuck query ([34])', () => {
  /** Unit 1's stuck route in `state` to `target`. */
  const stuckRoute = (state: SimState, target: Cell) => {
    const unit = state.units.byId.get(1)!;
    return findRoute(buildFactionView(eyes, state, unit.factionId), { unit, intent: { target, style: plain }, dangerRadius: 0, stuck: true });
  };

  // Only reachable with a target in the unit's own Cell: the property's units hold distinct cells, and at the Match seam a
  // unit in its target cell arrives unless its fitRadius fails.
  test('the unit’s own Cell is exempt, as its target too', () => {
    const units = [
      { typeId: 'Eye1', factionId: 1, position: { x: 250, z: 250 } },
      { typeId: 'Eye0', factionId: 1, position: { x: 750, z: 750 } },
    ];
    expect(stuckRoute(world(eyes, open(2), 1, units), cell(0, 0))).toEqual({ cells: [cell(0, 0)], cost: 0, expanded: 1 });
  });
});

describe('sweep ([34])', () => {
  /** Faction 1's view of a grid with an Eye of range `r` at Cell (i, j). */
  const known = (rows: string[], r: number, i: number, j: number) => buildFactionView(eyes, world(eyes, rows, 1, [eye(r, 1, i, j)]), 1);
  const p = position;

  // 4096 cells along X and 3 along Z, with a seen Blocking cell (2048, 2): its square spans Z 2000..3000.
  const long = known(
    open(4096, 3).map((row, i) => (i === 2048 ? '..#' : row)),
    2,
    2048,
    0,
  );
  // 5 × 5 with a seen Blocking cell (2, 2).
  const small = known(['.....', '.....', '..#..', '.....', '.....'], 6, 0, 0);

  test('T34.3 a segment whose closest approach to a known Blocking cell is exactly r is clear, and r − 1 isn’t: along a face', () => {
    expect(sweepClear(long, p(500, 1750), p(4095500, 1750), 250)).toBe(true);
    expect(sweepClear(long, p(500, 1751), p(4095500, 1751), 250)).toBe(false);
    expect(sweepClear(long, p(4095500, 1751), p(500, 1751), 250)).toBe(false);
  });

  test('T34.3 … past a corner', () => {
    // A 3-4-5 segment whose nearest point to the corner (2000, 2000) is (1850, 1800), at distance 250, mid-segment.
    expect(sweepClear(small, p(650, 2700), p(3050, 900), 250)).toBe(true);
    expect(sweepClear(small, p(650, 2700), p(3050, 900), 251)).toBe(false);
    expect(sweepClear(small, p(3050, 900), p(650, 2700), 251)).toBe(false);
  });

  test('T34.3 … at an end', () => {
    expect(sweepClear(small, p(500, 2500), p(1750, 2500), 250)).toBe(true);
    expect(sweepClear(small, p(500, 2500), p(1751, 2500), 250)).toBe(false);
    expect(sweepClear(small, p(1751, 2500), p(1751, 2500), 250)).toBe(false);
  });

  test('T34.3 a segment through the middle of a known Blocking cell isn’t clear, however far its ends and corners are', () => {
    expect(sweepClear(long, p(500, 2500), p(4095500, 2500), 250)).toBe(false);
  });

  test('T34.3 off the map counts as known Blocking', () => {
    expect(sweepClear(long, p(500, 250), p(4095500, 250), 250)).toBe(true);
    expect(sweepClear(long, p(500, 249), p(4095500, 249), 250)).toBe(false);
    expect(sweepClear(long, p(4095750, 500), p(4095750, 2500), 250)).toBe(true);
    expect(sweepClear(long, p(4095751, 500), p(4095751, 2500), 250)).toBe(false);
  });

  test('T34.3 unexplored cells are always clear', () => {
    const rows = ['.....', '.....', '..#..', '.....', '.....'];
    expect(sweepClear(known(rows, 0, 0, 0), p(2500, 500), p(2500, 4500), 450)).toBe(true);
    expect(sweepClear(known(rows, 6, 0, 0), p(2500, 500), p(2500, 4500), 450)).toBe(false);
  });
});

describe('string-pulling ([34])', () => {
  test('on open ground the path is the target alone', () => {
    const state = world(eyes, open(5), 1, [eye(6, 1, 0, 0)]);
    const view = buildFactionView(eyes, state, 1);
    const { cells } = route(state, 1, cell(4, 3));
    expect(cells).toHaveLength(5);
    expect(pullString(view, cells!, 450)).toEqual([cell(4, 3)]);
  });

  // A Neutral pathing unit: its Terrain memory holds the whole Grid.
  test('in an L-corridor the path keeps the corner', () => {
    const state = world(eyes, ['...', '##.', '##.'], 0, [eye(0, 0, 0, 0)]);
    const { cells } = route(state, 1, cell(2, 2));
    expect(pullString(buildFactionView(eyes, state, 0), cells!, 250)).toEqual([cell(0, 2), cell(2, 2)]);
  });

  test('a one-cell route gives the target', () => {
    const state = world(eyes, open(2), 1, [eye(0, 1, 0, 0)]);
    expect(pullString(buildFactionView(eyes, state, 1), [cell(0, 0)], 250)).toEqual([cell(0, 0)]);
  });

  test('it keeps the farthest clear route cell, not the last one before the first blocked segment', () => {
    // From (0, 0), (0, 2) is clear, (1, 3), (2, 2) and (2, 1) are behind the Blocking (1, 1), and (2, 0) is clear again.
    const view = buildFactionView(eyes, world(eyes, ['....', '.#..', '....', '....'], 0, [eye(0, 0, 0, 0)]), 0);
    const loop = [cell(0, 0), cell(0, 1), cell(0, 2), cell(1, 3), cell(2, 2), cell(2, 1), cell(2, 0)];
    expect(pullString(view, loop, 100)).toEqual([cell(2, 0)]);
  });
});
