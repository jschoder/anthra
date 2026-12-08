import { describe, expect, test } from 'vitest';
import { createMatch } from '../../src/sim/match';
import type { BehaviourView, ViewUnit } from '../../src/sim/view';
import { FixtureUnitTypeId, fixtureRegistry, fixtureType } from '../fixtures/registry';
import { level } from '../fixtures/world';

const human = (...ids: number[]) => ({ factions: ids.map((id) => ({ id, player: 'human' as const })) });
const at = (typeId: string, factionId: number, x: number, z: number) => ({ typeId, factionId, position: { x, z } });

describe('Behaviour pipeline', () => {
  test('a scripted Behaviour evolves its UnitState Tick by Tick', () => {
    const lvl = level(['..'], 1, [at(FixtureUnitTypeId.Counter, 1, 500, 500)]);
    const match = createMatch(fixtureRegistry, lvl, human(1), 0);
    expect(match.observerView().units[0]!.state).toMatchObject({ count: 0 });
    match.step();
    match.step();
    match.step();
    expect(match.observerView().units[0]!.state).toMatchObject({ count: 3 });
  });

  test('a Behaviour that rolls evolves its UnitState the same way on every run with the same seed, and differently with another', () => {
    const run = (seed: number) => {
      const units = [at(FixtureUnitTypeId.Roller, 1, 500, 500), at(FixtureUnitTypeId.Counter, 1, 1500, 500)];
      const match = createMatch(fixtureRegistry, level(['.', '.'], 1, units), human(1), seed);
      return Array.from({ length: 4 }, () => {
        match.step();
        return { hash: match.stateHash(), states: match.observerView().units.map((u) => u.state) };
      });
    };
    const first = run(4);
    expect(new Set(first.map((t) => JSON.stringify(t.states[0]))).size).toBe(4);
    expect(run(4)).toEqual(first);
    expect(run(5).map((t) => t.states[0])).not.toEqual(first.map((t) => t.states[0]));
  });

  test('results are committed only after every Behaviour has run: each unit sees every count as it stood at the start of the Tick', () => {
    const lvl = level(['...', '...'], 2, [
      at(FixtureUnitTypeId.Counter, 1, 500, 500),
      at(FixtureUnitTypeId.Counter, 1, 500, 1500),
      at(FixtureUnitTypeId.Counter, 2, 500, 2500),
      at(FixtureUnitTypeId.Counter, 1, 1500, 500),
    ]);
    const match = createMatch(fixtureRegistry, lvl, human(1, 2), 0);
    match.step();
    match.step();
    // At the start of Tick 2 every count is 1; faction 1 has three units, faction 2 one.
    expect(match.observerView().units.map((u) => u.state)).toEqual([
      { count: 2, seen: 3 },
      { count: 2, seen: 3 },
      { count: 2, seen: 1 },
      { count: 2, seen: 3 },
    ]);
  });

  test("a Behaviour gets its faction's view as the faction's Player would have it at the start of the Tick, narrowed to its own type's Doctrine, and its own unit from that view", () => {
    const seen: { unit: ViewUnit; view: Omit<BehaviourView, 'rng'> }[] = [];
    const counter = fixtureRegistry[FixtureUnitTypeId.Counter]!;
    const spy = fixtureType('Spy', {
      initialState: counter.initialState,
      behavior: {
        update(unit, view) {
          const { rng: _, ...data } = view;
          seen.push({ unit, view: data });
          return counter.behavior.update(unit, view);
        },
      },
    });
    const lvl = level(['...', '...'], 2, [
      at(FixtureUnitTypeId.Counter, 2, 500, 500),
      at('Spy', 1, 500, 1500),
      at(FixtureUnitTypeId.Counter, 1, 500, 2500),
      at(FixtureUnitTypeId.Blocker, 0, 1500, 500),
    ]);
    const match = createMatch({ ...fixtureRegistry, Spy: spy }, lvl, human(1, 2), 0);
    match.step();
    const before = match.factionView(1);
    match.step();
    expect(seen).toHaveLength(2);
    expect(seen[1]!.view).toEqual({ ...before, tick: 2, doctrine: before.doctrine.Spy });
    expect(seen[1]!.unit).toEqual(before.ownUnits[0]);
    expect(before.ownUnits.map((u) => u.id)).toEqual([2, 3]);
  });

  test('T22.1 snapshot isolation: the same scene with its UnitIds permuted gives the same Behaviour results', () => {
    const scene = [
      at(FixtureUnitTypeId.Counter, 1, 500, 500),
      at(FixtureUnitTypeId.Counter, 1, 500, 1500),
      at(FixtureUnitTypeId.Blocker, 2, 500, 2500),
      at(FixtureUnitTypeId.Counter, 2, 1500, 500),
      at(FixtureUnitTypeId.Counter, 1, 1500, 1500),
      at(FixtureUnitTypeId.Counter, 0, 1500, 2500),
    ];
    const statesByPlace = (units: typeof scene, ticks: number) => {
      const match = createMatch(fixtureRegistry, level(['...', '...'], 2, units), human(1, 2), 0);
      for (let t = 0; t < ticks; t++) match.step();
      const views = match.observerView().units;
      return new Map(views.map((u) => [`${u.position.x},${u.position.z}`, { factionId: u.factionId, state: u.state }]));
    };
    const permutations = [[5, 4, 3, 2, 1, 0], [2, 0, 4, 1, 5, 3], [3, 5, 0, 4, 2, 1]];
    for (const ticks of [1, 2, 5]) {
      const expected = statesByPlace(scene, ticks);
      for (const order of permutations) expect(statesByPlace(order.map((k) => scene[k]!), ticks)).toEqual(expected);
    }
  });
});

describe('keyed RNG', () => {
  const roller = (factionId: number, x: number, z: number) => at(FixtureUnitTypeId.Roller, factionId, x, z);
  const units = [roller(1, 500, 500), roller(2, 500, 1500), roller(1, 1500, 500)];
  /** Each unit's rolls after each of `ticks` Ticks. */
  const rollsOf = (scene: typeof units, seed: number, ticks: number) => {
    const match = createMatch(fixtureRegistry, level(['...', '...'], 2, scene), human(1, 2), seed);
    return Array.from({ length: ticks }, () => {
      match.step();
      return match.observerView().units.map((u) => u.state.rolls as number[]);
    });
  };

  test("T22.6 adding an unrelated unit leaves every other unit's rolls unchanged", () => {
    const withExtra = rollsOf([...units, roller(1, 1500, 1500)], 11, 3);
    expect(withExtra.map((tick) => tick.slice(0, 3))).toEqual(rollsOf(units, 11, 3));
  });

  test('rolls are uint32s, and differ by draw, unit (same faction included), Tick and seed', () => {
    const rolls = [...rollsOf(units, 11, 2).flat(2), ...rollsOf(units, 12, 1).flat(2)];
    expect(rolls).toHaveLength(3 * 3 * 3);
    for (const r of rolls) expect(r >>> 0).toBe(r);
    expect(new Set(rolls).size).toBe(rolls.length);
  });

  test('a draw index gives the same draw every time it is asked for, and one that is not a safe integer throws', () => {
    const drawing = (draw: (rng: (n: number) => number) => unknown) =>
      createMatch(
        { ...fixtureRegistry, Drawer: fixtureType('Drawer', { initialState: () => ({ rolls: [] }), behavior: { update: (_, view) => ({ state: { rolls: draw(view.rng) } }) } }) },
        level(['.'], 1, [at('Drawer', 1, 500, 500)]),
        human(1),
        0,
      );
    const match = drawing((rng) => [rng(5), rng(5), rng(-1), rng(1)]);
    match.step();
    const [a, b, minusOne, one] = match.observerView().units[0]!.state.rolls as number[];
    expect(a).toBe(b);
    expect(minusOne).not.toBe(one);
    for (const n of [0.5, NaN, 2 ** 53]) expect(() => drawing((rng) => [rng(n)]).step()).toThrow(/safe integer/);
  });
});
