import { describe, expect, test } from 'vitest';
import { gameUnitTypes } from '../../src/game/roster';
import { serveFlag } from '../../src/game/serveFlag';
import { UnitTypeId } from '../../src/game/unitTypeId';
import { NEUTRAL } from '../../src/sim/config';
import { type Cell, cell, centerOf } from '../../src/sim/coords';
import { FLAG_ROAM_RANGE, FlagKind, FlagVolume, flagQuota } from '../../src/sim/flags';
import { type InputsByFaction, type Match, type PlayerInput, createMatch } from '../../src/sim/match';
import { MoveOutcome, type UnitId } from '../../src/sim/unit';
import type { BehaviourResult } from '../../src/sim/behaviour';
import type { UnitType, UnitTypeRegistry } from '../../src/sim/unitType';
import type { ViewUnit } from '../../src/sim/view';
import { fixtureType } from '../fixtures/registry';
import { human, level } from '../fixtures/world';

const inputs = (...entries: [number, PlayerInput[]][]): InputsByFaction => new Map(entries);
const place = (flagKind: FlagKind, anchor: Cell | UnitId, volume = FlagVolume.Low): PlayerInput => ({ kind: 'placeFlag', flagKind, volume, anchor });
const remove = (flagId: number): PlayerInput => ({ kind: 'removeFlag', flagId });
const at = (typeId: string, factionId: number, c: Cell) => ({ typeId, factionId, position: centerOf(c) });
/** Each unit's [UnitId, flagAssignment], in ascending UnitId. */
const assignments = (match: Match) => match.observerView().units.map((u) => [u.id, u.flagAssignment]);

/** `Eye` sees 2 cells and never acts. */
const registry: UnitTypeRegistry = { Eye: fixtureType('Eye', { sightRange: () => 2 }) };

/** Two factions on an open 5×5 Grid, each with one Eye in its own corner. */
const corners = (types = registry, extra: ReturnType<typeof at>[] = []): Match =>
  createMatch(types, level(Array(5).fill('.....'), 2, [at('Eye', 1, cell(0, 0)), at('Eye', 2, cell(4, 4)), ...extra]), human(1, 2), 0);

describe('placing Flags', () => {
  test('a Flag placed on a known Cell shows in its faction’s view with a fresh FlagId, its kind, volume and anchor, and none assigned', () => {
    const match = corners();
    match.step(inputs([1, [place(FlagKind.Attack, cell(1, 1), FlagVolume.High)]]));
    expect(match.factionView(1).flags).toEqual([
      { id: 1, factionId: 1, kind: FlagKind.Attack, volume: FlagVolume.High, anchor: cell(1, 1), assigned: 0 },
    ]);
  });

  test("T37.5 the Observer view contains every faction's Flags", () => {
    const match = corners();
    match.step(inputs([1, [place(FlagKind.Attack, cell(1, 1))]], [2, [place(FlagKind.Persuade, cell(3, 3)), place(FlagKind.Guard, 2)]]));
    expect(match.observerView().flags.map((f) => [f.factionId, f.id, f.kind])).toEqual([
      [1, 1, FlagKind.Attack],
      [2, 2, FlagKind.Persuade],
      [2, 3, FlagKind.Guard],
    ]);
  });

  test('a removed Flag is gone from its faction’s view', () => {
    const match = corners();
    match.step(inputs([1, [place(FlagKind.Attack, cell(1, 1)), place(FlagKind.Explore, cell(2, 0))]]));
    match.step(inputs([1, [remove(1)]]));
    expect(match.factionView(1).flags.map((f) => f.id)).toEqual([2]);
  });

  describe('invalid Flag inputs', () => {
    /** `corners` after Tick 1, in which faction 2 placed Flag 1 on (4, 3). Unit 1 is faction 1's, unit 2 faction 2's. */
    const afterTick1 = () => {
      const match = corners();
      match.step(inputs([2, [place(FlagKind.Attack, cell(4, 3))]]));
      return match;
    };
    const valid: PlayerInput[] = [place(FlagKind.Attack, cell(1, 1)), place(FlagKind.Guard, 1)];
    const invalid: [string, number, unknown][] = [
      ['T44.1 a non-Guard Flag on a UnitId', 1, place(FlagKind.Attack, 1)],
      ['T44.1 a Guard Flag on another faction’s unit', 1, place(FlagKind.Guard, 2)],
      ['a Guard Flag on a UnitId no unit holds', 1, place(FlagKind.Guard, 9)],
      ['T23.3 a Flag for Neutral', 0, place(FlagKind.Attack, cell(1, 1))],
      ['a Flag on a Cell the faction has not explored', 1, place(FlagKind.Attack, cell(4, 4))],
      ['a Flag on an off-map Cell', 1, place(FlagKind.Explore, cell(-1, 0))],
      ['a Flag of no known kind', 1, { ...place(FlagKind.Attack, cell(1, 1)), flagKind: 'Patrol' }],
      ['a Flag of no known volume', 1, { ...place(FlagKind.Attack, cell(1, 1)), volume: 'Max' }],
      ['a Flag whose anchor is neither a Cell nor a UnitId', 1, { ...place(FlagKind.Guard, 1), anchor: 'here' }],
      ['a Flag on a Cell off the integers', 1, { ...place(FlagKind.Attack, cell(1, 1)), anchor: { i: 0.5, j: 0 } }],
      ['a Flag with no anchor', 1, { kind: 'placeFlag', flagKind: FlagKind.Attack, volume: FlagVolume.Low }],
      ['a Flag input with an unknown field', 1, { ...place(FlagKind.Attack, cell(1, 1)), extra: 1 }],
      ['a removal of a FlagId no Flag holds', 1, remove(7)],
      ['a removal of another faction’s Flag', 1, remove(1)],
      ['a removal with no FlagId', 1, { kind: 'removeFlag' }],
    ];

    test.each(invalid)('%s is dropped in the Inputs phase by a drop callback, and changes nothing', (_, factionId, input) => {
      const expected = afterTick1();
      expected.step(inputs([1, valid]));
      const match = afterTick1();
      const mixed = factionId === 1 ? [valid[0]!, input as PlayerInput, valid[1]!] : valid;
      match.step(factionId === 1 ? inputs([1, mixed]) : inputs([factionId, [input as PlayerInput]], [1, valid]), () => {});
      expect(match.stateHash()).toBe(expected.stateHash());
    });

    test.each(invalid)('%s throws by default, naming its faction and index', (_, factionId, input) => {
      const match = afterTick1();
      const before = factionId === 1 ? valid : [];
      expect(() => match.step(inputs([factionId, [...before, input as PlayerInput]]))).toThrow(
        new RegExp(`^faction ${factionId}'s inputs\\[${before.length}\\]`),
      );
    });
  });
});

describe('Recruitment', () => {
  /**
   * Faction 1's units on a 7×1 corridor, one per entry, at Cell (x, 0) and seeing the whole corridor. `Joiner`s accept
   * every Flag, `Decliner`s none. `asks` records each `considerFlag` as [Tick, FlagId, UnitId].
   */
  const corridor = (...units: [string, number][]) => {
    const asks: [number, number, number][] = [];
    const asking = (accepts: (unit: ViewUnit) => boolean) =>
      ({ update: () => ({}), considerFlag: (unit: ViewUnit, flag: { id: number }, view: { tick: number }) => (asks.push([view.tick, flag.id, unit.id]), accepts(unit)) });
    const types: UnitTypeRegistry = {
      Joiner: fixtureType('Joiner', { sightRange: () => 6, behavior: asking(() => true) }),
      Decliner: fixtureType('Decliner', { sightRange: () => 6, behavior: asking(() => false) }),
    };
    const match = createMatch(types, level(Array(7).fill('.'), 1, units.map(([typeId, x]) => at(typeId, 1, cell(x, 0)))), human(1), 0);
    return { match, asks };
  };

  test('T22.3 a Flag under its Quota recruits at most one unit per Tick, nearest first, and each Flag its own', () => {
    const { match } = corridor(['Joiner', 4], ['Joiner', 1], ['Joiner', 2], ['Joiner', 6], ['Joiner', 5]);
    expect(flagQuota(FlagVolume.High, 5)).toBeGreaterThanOrEqual(3);
    match.step(inputs([1, [place(FlagKind.Attack, cell(0, 0), FlagVolume.High), place(FlagKind.Guard, cell(6, 0), FlagVolume.High)]]));
    expect(assignments(match)).toEqual([[1, null], [2, 1], [3, null], [4, 2], [5, null]]);
    match.step();
    expect(assignments(match)).toEqual([[1, null], [2, 1], [3, 1], [4, 2], [5, 2]]);
    expect(match.factionView(1).flags.map((f) => [f.id, f.assigned])).toEqual([[1, 2], [2, 2]]);
  });

  test('T22.3 a decline moves on to the next candidate in the same Tick', () => {
    const { match, asks } = corridor(['Joiner', 3], ['Decliner', 1], ['Decliner', 2]);
    match.step(inputs([1, [place(FlagKind.Attack, cell(0, 0), FlagVolume.High)]]));
    expect(asks).toEqual([[1, 1, 2], [1, 1, 3], [1, 1, 1]]);
    expect(assignments(match)).toEqual([[1, 1], [2, null], [3, null]]);
  });

  test('T22.3 unassigned units are asked before units assigned to another Flag, and accepting moves them', () => {
    // Flag 1 takes unit 2, the nearest to (0, 0). Flag 2 at (1, 0) asks unassigned unit 1 first, though unit 2 stands on
    // its anchor; unit 1 declines, so it asks unit 2 next, which moves.
    const { match, asks } = corridor(['Decliner', 6], ['Joiner', 1]);
    match.step(inputs([1, [place(FlagKind.Attack, cell(0, 0), FlagVolume.High)]]));
    asks.length = 0;
    match.step(inputs([1, [place(FlagKind.Guard, cell(1, 0), FlagVolume.High)]]));
    expect(asks).toEqual([[2, 1, 1], [2, 2, 1], [2, 2, 2]]);
    expect(assignments(match)).toEqual([[1, null], [2, 2]]);
  });

  test("considerFlag gets its faction's view with its own type's Doctrine, and draws keyed by Tick, unit and FlagId, apart from update's", () => {
    const seen: { flag: number; unit: number; draw: number; doctrine: unknown; flags: number[] }[] = [];
    const updates: number[] = [];
    const roller = fixtureType('Roller', {
      sightRange: () => 6,
      defaultDoctrine: () => ({ zeal: 1 }),
      behavior: {
        update: (_, view) => (updates.push(view.rng(0)), {}),
        considerFlag: (unit, flag, view) => (seen.push({ flag: flag.id, unit: unit.id, draw: view.rng(0), doctrine: view.doctrine, flags: view.flags.map((f) => f.id) }), false),
      },
    });
    const run = () => {
      seen.length = 0;
      updates.length = 0;
      const match = createMatch({ Roller: roller }, level(Array(3).fill('.'), 1, [at('Roller', 1, cell(0, 0)), at('Roller', 1, cell(2, 0))]), human(1), 3);
      match.step(inputs([1, [place(FlagKind.Attack, cell(1, 0)), place(FlagKind.Explore, cell(0, 0))]]));
      return { seen: [...seen], updates: [...updates] };
    };
    const first = run();
    expect(first.seen.map(({ flag, unit, doctrine, flags }) => [flag, unit, doctrine, flags])).toEqual([
      [1, 1, { zeal: 1 }, [1, 2]],
      [1, 2, { zeal: 1 }, [1, 2]],
      [2, 1, { zeal: 1 }, [1, 2]],
      [2, 2, { zeal: 1 }, [1, 2]],
    ]);
    const draws = [...first.seen.map((s) => s.draw), ...first.updates];
    expect(new Set(draws).size).toBe(draws.length);
    expect(run()).toEqual(first);
  });

  test('a considerFlag that answers anything but a boolean throws, naming the unit and the Flag', () => {
    const vague = fixtureType('Vague', { sightRange: () => 6, behavior: { update: () => ({}), considerFlag: () => 1 as unknown as boolean } });
    const match = createMatch({ Vague: vague }, level(['.', '.'], 1, [at('Vague', 1, cell(0, 0))]), human(1), 0);
    expect(() => match.step(inputs([1, [place(FlagKind.Attack, cell(1, 0))]]))).toThrow(/^unit 1's considerFlag\(flag 1\): expected a boolean, got 1$/);
  });

  test('T22.3 a Flag over its Quota, after its army shrinks, recruits nobody and keeps its units', () => {
    // Ten faction-1 units on a 12×1 corridor; faction 2's unit 11 kills unit 10, the farthest and unassigned, in Tick 5.
    const [before, after] = [flagQuota(FlagVolume.Low, 10), flagQuota(FlagVolume.Low, 9)];
    expect(after).toBeLessThan(before);
    expect(before).toBeLessThan(5);
    const asks: number[] = [];
    const types: UnitTypeRegistry = {
      Joiner: fixtureType('Joiner', { sightRange: () => 6, behavior: { update: () => ({}), considerFlag: (unit) => (asks.push(unit.id), unit.flagAssignment === null) } }),
      Killer: fixtureType('Killer', { behavior: { update: (_, view) => (view.tick === 5 ? { effects: [{ kind: 'damage', target: 10, amount: 100 }] } : {}) } }),
    };
    const units = [...Array.from({ length: 10 }, (_, x) => at('Joiner', 1, cell(x, 0))), at('Killer', 2, cell(11, 0))];
    const match = createMatch(types, level(Array(12).fill('.'), 2, units), human(1, 2), 0);
    match.step(inputs([1, [place(FlagKind.Attack, cell(0, 0))]]));
    for (let t = 2; t <= 8; t++) match.step();
    expect(match.observerView().units).toHaveLength(10);
    expect(match.factionView(1).flags[0]!.assigned).toBe(before);
    expect(asks).toHaveLength(before);
  });

  test('T22.3 a Flag at its Quota recruits nobody, and asks nobody', () => {
    const { match, asks } = corridor(['Joiner', 1], ['Joiner', 2], ['Joiner', 3]);
    const quota = flagQuota(FlagVolume.Low, 3);
    expect(quota).toBeLessThan(3);
    match.step(inputs([1, [place(FlagKind.Attack, cell(0, 0), FlagVolume.Low)]]));
    for (let t = 1; t < 5; t++) match.step();
    expect(match.factionView(1).flags[0]!.assigned).toBe(quota);
    expect(asks).toHaveLength(quota);
  });
});

describe('Flags dying', () => {
  /** Joiners accept every Flag and see 6 cells; `factions` gives each unit's faction, at Cell (k, 0) on a 5×1 corridor. */
  const joiners = (...factions: number[]) => {
    const types: UnitTypeRegistry = { Joiner: fixtureType('Joiner', { sightRange: () => 6, behavior: { update: () => ({}), considerFlag: () => true } }) };
    const units = factions.map((factionId, k) => at('Joiner', factionId, cell(k, 0)));
    return createMatch(types, level(Array(5).fill('.'), 2, units), human(1, 2), 0);
  };

  test('T44.2 placing a Flag on an anchor the faction already flags kills the old one, clears its assignees and adds one with a fresh FlagId; another faction’s Flag on the Cell is untouched', () => {
    const match = joiners(1, 1, 2, 2);
    match.step(inputs([1, [place(FlagKind.Attack, cell(2, 0))]], [2, [place(FlagKind.Attack, cell(2, 0))]]));
    expect(assignments(match)).toEqual([[1, null], [2, 1], [3, 2], [4, null]]);
    // Unit 2, released, is unassigned again: the new Flag asks it first, as the nearest unassigned unit.
    match.step(inputs([1, [place(FlagKind.Guard, cell(2, 0), FlagVolume.Mid)]]));
    expect(assignments(match)).toEqual([[1, null], [2, 3], [3, 2], [4, null]]);
    expect(match.observerView().flags).toEqual([
      { id: 3, factionId: 1, kind: FlagKind.Guard, volume: FlagVolume.Mid, anchor: cell(2, 0), assigned: 1 },
      { id: 2, factionId: 2, kind: FlagKind.Attack, volume: FlagVolume.Low, anchor: cell(2, 0), assigned: 1 },
    ]);
  });

  test('a removed Flag releases its units', () => {
    const match = joiners(1, 1);
    match.step(inputs([1, [place(FlagKind.Attack, cell(4, 0))]]));
    expect(assignments(match)).toEqual([[1, null], [2, 1]]);
    match.step(inputs([1, [remove(1)]]));
    expect(assignments(match)).toEqual([[1, null], [2, null]]);
  });
});

describe('commit and Deaths', () => {
  /**
   * A type that sees 6 cells, accepts a Flag only while unassigned, and returns `script[unit][tick]`: so a unit serving
   * one Flag stays with it.
   */
  const scripted = (id: string, script: Record<UnitId, Record<number, BehaviourResult>>, fields: Partial<UnitType> = {}) =>
    fixtureType(id, {
      sightRange: () => 6,
      behavior: { update: (unit, view) => script[unit.id]?.[view.tick] ?? {}, considerFlag: (unit) => unit.flagAssignment === null },
      ...fields,
    });
  /** `typeId` units of faction 1 at Cell (x, 0) on a 7×1 corridor, plus faction-2 units given as [typeId, x]. */
  const corridorOf = (types: UnitType[], ones: [string, number][], twos: [string, number][] = []) =>
    createMatch(
      Object.fromEntries(types.map((t) => [t.id, t])),
      level(Array(7).fill('.'), 2, [...ones.map(([t, x]) => at(t, 1, cell(x, 0))), ...twos.map(([t, x]) => at(t, 2, cell(x, 0)))]),
      human(1, 2),
      0,
    );
  const flagsOf = (match: Match) => match.observerView().flags.map((f) => [f.id, f.assigned]);

  test('T22.4 leaveFlag clears the assignment at commit, and the Flag lives on', () => {
    const match = corridorOf([scripted('Leaver', { 1: { 2: { leaveFlag: true } } })], [['Leaver', 0]]);
    match.step(inputs([1, [place(FlagKind.Attack, cell(3, 0))]]));
    expect(assignments(match)).toEqual([[1, 1]]);
    match.step();
    expect(assignments(match)).toEqual([[1, null]]);
    expect(flagsOf(match)).toEqual([[1, 0]]);
  });

  test('T44.3 completeFlag at commit kills the unit’s Flag and clears all its assignees; two completing in one Tick kill it once', () => {
    const type = scripted('Worker', { 1: { 4: { completeFlag: true } }, 2: { 4: { completeFlag: true } } });
    const match = corridorOf([type], [['Worker', 0], ['Worker', 1], ['Worker', 2], ['Worker', 6]]);
    expect(flagQuota(FlagVolume.High, 4)).toBeGreaterThanOrEqual(3);
    match.step(inputs([1, [place(FlagKind.Attack, cell(0, 0), FlagVolume.High), place(FlagKind.Guard, cell(6, 0))]]));
    match.step();
    match.step();
    expect(assignments(match)).toEqual([[1, 1], [2, 1], [3, 1], [4, 2]]);
    match.step();
    expect(assignments(match)).toEqual([[1, null], [2, null], [3, null], [4, 2]]);
    expect(flagsOf(match)).toEqual([[2, 1]]);
  });

  test('T44.3 an unassigned unit’s completeFlag changes nothing', () => {
    // Unit 1 declines every Flag; unit 2 serves Flag 1.
    const hashAfter = (completes: boolean) => {
      const idler = fixtureType('Idler', { sightRange: () => 6, behavior: { update: (_, view) => (completes && view.tick === 2 ? { completeFlag: true } : {}) } });
      const match = corridorOf([idler, scripted('Joiner', {})], [['Idler', 0], ['Joiner', 1]]);
      match.step(inputs([1, [place(FlagKind.Attack, cell(3, 0))]]));
      match.step();
      return { hash: match.stateHash(), assignments: assignments(match) };
    };
    const completing = hashAfter(true);
    expect(completing.assignments).toEqual([[1, null], [2, 1]]);
    expect(completing.hash).toBe(hashAfter(false).hash);
  });

  test('T23.2 T22.5 a to-Neutral Conversion at commit clamps health to Neutral’s max, clears flagAssignment and kills any Flags anchored to the unit, clearing their assignees; the UnitId is unchanged', () => {
    const turncoat = scripted('Turncoat', { 1: { 2: { convertToNeutral: true } } }, { maxHealth: (f) => (f.id === 0 ? 60 : 100) });
    const match = corridorOf([turncoat], [['Turncoat', 0], ['Turncoat', 1]]);
    // Flag 1, on unit 1, takes unit 2; Flag 2 then takes unit 1.
    match.step(inputs([1, [place(FlagKind.Guard, 1), place(FlagKind.Attack, cell(6, 0))]]));
    expect(assignments(match)).toEqual([[1, 2], [2, 1]]);
    match.step();
    expect(match.observerView().units.map(({ id, factionId, health, flagAssignment }) => [id, factionId, health, flagAssignment])).toEqual([
      [1, 0, 60, null],
      [2, 1, 100, null],
    ]);
    expect(flagsOf(match)).toEqual([[2, 0]]);
  });

  test('T22.5 a Flag whose anchor unit dies dies with it at Deaths, releasing its units', () => {
    const killer = scripted('Killer', { 3: { 2: { effects: [{ kind: 'damage', target: 1, amount: 100 }] } } });
    const match = corridorOf([scripted('Guarded', {}), killer], [['Guarded', 0], ['Guarded', 1]], [['Killer', 6]]);
    match.step(inputs([1, [place(FlagKind.Guard, 1), place(FlagKind.Attack, cell(5, 0))]]));
    expect(assignments(match)).toEqual([[1, 2], [2, 1], [3, null]]);
    match.step();
    expect(assignments(match)).toEqual([[2, null], [3, null]]);
    expect(flagsOf(match)).toEqual([[2, 0]]);
  });

  test('T22.5 a morph keeps the Flag anchored to the unit and the Flag it serves, with all their assignees, as its UnitId is unchanged', () => {
    const match = corridorOf([scripted('Larva', { 1: { 2: { morph: 'Adult' } } }), scripted('Adult', {})], [['Larva', 0], ['Larva', 1]]);
    // Flag 1, on unit 1, takes unit 2; Flag 2 then takes unit 1.
    match.step(inputs([1, [place(FlagKind.Guard, 1), place(FlagKind.Attack, cell(6, 0))]]));
    expect(assignments(match)).toEqual([[1, 2], [2, 1]]);
    match.step();
    expect(match.observerView().units.map((u) => [u.id, u.typeId, u.flagAssignment])).toEqual([[1, 'Adult', 2], [2, 'Larva', 1]]);
    expect(flagsOf(match)).toEqual([[1, 1], [2, 1]]);
  });
});

describe('ids', () => {
  test('T23.6 FlagIds are global and never reused, through removal, replacement and death; FactionIds stay', () => {
    const killer = fixtureType('Killer', { behavior: { update: (_, view) => (view.tick === 3 ? { effects: [{ kind: 'damage', target: 1, amount: 100 }] } : {}) } });
    const match = corners({ ...registry, Killer: killer }, [at('Killer', 2, cell(4, 0))]);
    match.step(inputs([1, [place(FlagKind.Attack, cell(1, 1)), place(FlagKind.Guard, 1)]], [2, [place(FlagKind.Attack, cell(3, 3))]]));
    match.step(inputs([1, [remove(1), place(FlagKind.Attack, cell(1, 1))]], [2, [place(FlagKind.Explore, cell(3, 3))]]));
    // Tick 3: unit 1, Flag 2's anchor and faction 1's last unit, dies. Faction 1 still knows (0, 1) and places on it.
    match.step(inputs([1, [place(FlagKind.Explore, cell(0, 1))]]));
    match.step(inputs([1, [place(FlagKind.Explore, cell(0, 1))]]));
    expect(match.observerView().flags.map((f) => [f.factionId, f.id])).toEqual([[1, 4], [1, 7], [2, 5]]);
    expect([0, 1, 2].map((id) => match.factionView(id).factionId)).toEqual([0, 1, 2]);
  });
});

/** What T44.4 runs over: `serveFlag` on its own, and every game UnitType's Behaviour, which serves through it. */
const servants: [string, UnitTypeId | undefined][] = [['serveFlag', undefined], ...Object.values(UnitTypeId).map((id): [string, UnitTypeId] => [`game UnitType ${id}`, id])];

describe.each(servants)('T44.4 serving a Flag: %s', (_, gameTypeId) => {
  const style = { fogCost: 1, dangerCost: 0, crowdCost: 0 };
  /** What a Servant's Behaviour saw and returned in one Tick. */
  interface Seen {
    readonly tick: number;
    readonly outcome: MoveOutcome | null;
    readonly target: Cell | undefined;
    readonly completes: boolean;
  }

  /**
   * The Servant: a fixture type serving through `serveFlag` alone, or the game UnitType `gameTypeId` with its own
   * Behaviour. Either sees 14 cells and takes any Flag while it serves none: T44.4 is a contract of `update`. Its
   * Behaviour logs, into `seen`, what it saw and returned while it served.
   */
  const servantOf = (seen: Seen[]): UnitType => {
    const base = gameTypeId === undefined ? fixtureType('Servant', { behavior: { update: (unit, view) => serveFlag(unit, view, style) ?? {} } }) : gameUnitTypes[gameTypeId]!;
    return {
      ...base,
      sightRange: () => 14,
      behavior: {
        update: (unit, view) => {
          expect(view.visibleOthers.filter((o) => o.factionId !== NEUTRAL), 'T44.4 asks for no foe in sight').toEqual([]);
          const result = base.behavior.update(unit, view);
          if (unit.flagAssignment !== null) {
            seen.push({ tick: view.tick, outcome: unit.moveOutcome, target: result.moveIntent?.target, completes: result.completeFlag === true });
          }
          return result;
        },
        considerFlag: (unit) => unit.flagAssignment === null,
      },
    };
  };

  /**
   * A Servant (unit 1) at (0, 0) of an open 10×10 Grid, seeing all of it, serves a Flag of `kind` on (8, 8), or with
   * `onUnit` on an inert unit standing there, or with `walled` on a Blocking (8, 8). Steps `ticks` Ticks: what its
   * Behaviour saw and returned while it served, and the Flags left. Faction 1 is alone, so no foe is ever in sight, as
   * T44.4 asks: a game type would engage one first ([56]).
   */
  const serve = (kind: FlagKind, { onUnit = false, walled = false, ticks = 1000 } = {}) => {
    const seen: Seen[] = [];
    const servant = servantOf(seen);
    const rows = Array.from({ length: 10 }, (_, i) => (i === 8 && walled ? '........#.' : '..........'));
    const units = [at(servant.id, 1, cell(0, 0)), ...(onUnit ? [at('Post', 1, cell(8, 8))] : [])];
    // A game type may spawn or morph into the others ([35]); serveFlag alone runs on fixture types only (ADR 0013).
    const types = { ...(gameTypeId === undefined ? {} : gameUnitTypes), Post: fixtureType('Post'), [servant.id]: servant };
    const match = createMatch(types, level(rows, 1, units), human(1), 0);
    match.step(inputs([1, [place(kind, onUnit ? 2 : cell(8, 8))]]));
    for (let t = 1; t < ticks; t++) match.step();
    return { seen, flags: match.observerView().flags };
  };
  const anchor = cell(8, 8);
  const inRange = (c: Cell) => (c.i - anchor.i) ** 2 + (c.j - anchor.j) ** 2 <= FLAG_ROAM_RANGE ** 2;

  const roaming: [string, FlagKind, { onUnit?: boolean; walled?: boolean }, MoveOutcome][] = [
    ['an Attack Flag', FlagKind.Attack, {}, MoveOutcome.Arrived],
    ['a Guard Flag on a Cell', FlagKind.Guard, {}, MoveOutcome.Arrived],
    ['a Persuade Flag', FlagKind.Persuade, {}, MoveOutcome.Arrived],
    ['a Guard Flag on a unit', FlagKind.Guard, { onUnit: true }, MoveOutcome.Arrived],
    ['an Attack Flag on a Blocking Cell', FlagKind.Attack, { walled: true }, MoveOutcome.Unreachable],
  ];

  for (const [name, kind, options, ending] of roaming) {
    // Engine limitation (issue 27): the Pyramid wedges against the Post it guards. Its stuck re-path keeps the same
    // route, so its roam never ends Arrived or Unreachable. This flips to a pass once 27 is fixed.
    const wedged = gameTypeId === UnitTypeId.Pyramid && options.onUnit === true;
    (wedged ? test.fails : test)(
      `T44.4 a unit serving ${name} moves toward its anchor until its approach ends, then roams to ever-changing targets within FLAG_ROAM_RANGE`,
      () => {
        const { seen, flags } = serve(kind, options);
        const end = seen.findIndex((s) => s.outcome !== null);
        expect(seen[end]?.outcome).toBe(ending);
        const approach = seen.slice(0, end).flatMap((s) => (s.target ? [s.target] : []));
        expect(approach.length).toBeGreaterThan(0);
        for (const target of approach) expect(target).toEqual(anchor);
        const roams = seen.slice(end).flatMap((s) => (s.target ? [s.target] : []));
        for (const target of roams) expect(inRange(target), `(${target.i}, ${target.j})`).toBe(true);
        expect(new Set(roams.map((c) => `${c.i},${c.j}`)).size).toBeGreaterThanOrEqual(3);
        roams.slice(1).forEach((target, k) => expect(target).not.toEqual(roams[k]));
        expect(seen.every((s) => !s.completes)).toBe(true);
        expect(flags).toHaveLength(1);
      },
    );
  }

  test.each([
    ['on arrival', false, MoveOutcome.Arrived],
    ['when Unreachable', true, MoveOutcome.Unreachable],
  ] as const)('T44.4 an Explore assignee completes its Flag %s instead of roaming', (_, walled, ending) => {
    const { seen, flags } = serve(FlagKind.Explore, { walled, ticks: 600 });
    const last = seen.at(-1)!;
    expect(last).toMatchObject({ outcome: ending, completes: true, target: undefined });
    for (const s of seen.slice(0, -1)) expect(s.target ?? anchor).toEqual(anchor);
    expect(flags).toEqual([]);
  });
});
