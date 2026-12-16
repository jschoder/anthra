import { describe, expect, test } from 'vitest';
import type { AiPlayerFactory } from '../../src/ai/player';
import type { Recorder } from '../../src/harness/recorder';
import { type Registries, runMatch } from '../../src/harness/run';
import { replayMatch } from '../../src/harness/replay';
import type { BehaviourResult } from '../../src/sim/behaviour';
import { type Cell, cell, cellOf, centerOf } from '../../src/sim/coords';
import { FlagKind, FlagVolume } from '../../src/sim/flags';
import { CROWN_PATH_STYLE } from '../../src/sim/inputs';
import { type InputsByFaction, type Match, type PlayerInput, createMatch } from '../../src/sim/match';
import { ROAM_SPEED } from '../../src/sim/movement';
import { MoveOutcome } from '../../src/sim/unit';
import type { UnitTypeRegistry } from '../../src/sim/unitType';
import { FixtureUnitTypeId, fixtureRegistry, fixtureType } from '../fixtures/registry';
import { human, level, levelJson } from '../fixtures/world';

const at = (typeId: string, factionId: number, c: Cell) => ({ typeId, factionId, position: centerOf(c) });
const inputs = (...entries: [number, PlayerInput[]][]): InputsByFaction => new Map(entries);
const moveCrown = (target: Cell): PlayerInput => ({ kind: 'moveCrown', target });
/** Unit `id` as the Observer view shows it. */
const unitOf = (match: Match, id: number) => match.observerView().units.find((u) => u.id === id)!;

/** `King` is a crown, `Eye` is not. Both see 2 cells and never act. */
const registry: UnitTypeRegistry = {
  King: fixtureType('King', { crown: true, sightRange: () => 2 }),
  Eye: fixtureType('Eye', { sightRange: () => 2 }),
};

/** A Match on an open 5×5 Grid with `playerFactions` factions, placing `units`. */
const open = (units: ReturnType<typeof at>[], playerFactions = 2, types = registry) =>
  createMatch(types, level(Array(5).fill('.....'), playerFactions, units), human(...Array.from({ length: playerFactions }, (_, k) => k + 1)), 0);

describe('T59.1 with a crown type in the registry, each player faction places exactly one crown and Neutral none', () => {
  const kings = [at('King', 1, cell(0, 0)), at('King', 2, cell(4, 4))];

  test('a Level with one crown per player faction loads', () => {
    expect(() => open([...kings, at('Eye', 0, cell(2, 2)), at('Eye', 1, cell(1, 0))])).not.toThrow();
  });

  test.each<[string, ReturnType<typeof at>[], RegExp]>([
    ['a player faction places no crown', [kings[0]!, at('Eye', 2, cell(4, 4))], /^level\.units: faction 2 places no crown$/],
    ['a player faction places two crowns', [...kings, at('King', 1, cell(2, 0))], /^level\.units\[2\]: faction 1's second crown$/],
    ['Neutral places one', [...kings, at('King', 0, cell(2, 2))], /^level\.units\[2\]: a crown for Neutral$/],
  ])('%s: a load error', (_, units, message) => {
    expect(() => open(units)).toThrow(message);
  });

  test('with no crown type in the registry, a Level needs no crown', () => {
    expect(() => open([at(FixtureUnitTypeId.Blocker, 1, cell(0, 0))], 2, fixtureRegistry)).not.toThrow();
  });
});

describe('T59.2 a crown changes only by its Player and the Effects on it', () => {
  /** Faction 1's King and faction 2's Eye, beside faction 2's King. Unit 1 (the King) or unit 2 (the Eye) returns `result`. */
  const returning = (result: unknown, by: 'King' | 'Eye') => {
    const update = () => result as BehaviourResult;
    const types: UnitTypeRegistry = {
      King: fixtureType('King', { crown: true, behavior: by === 'King' ? { update } : undefined }),
      Eye: fixtureType('Eye', { behavior: by === 'Eye' ? { update } : undefined }),
    };
    const units = by === 'King' ? [at('King', 1, cell(0, 0)), at('King', 2, cell(4, 4))] : [at('King', 1, cell(0, 0)), at('Eye', 2, cell(2, 2)), at('King', 2, cell(4, 4))];
    const id = by === 'King' ? 1 : 2;
    return { match: open(units, 2, types), id };
  };
  const style = { fogCost: 1, dangerCost: 0, crowdCost: 0 };
  const spawnOf = (typeId: string) => ({ effects: [{ kind: 'spawn', typeId, position: centerOf(cell(2, 0)) }] });

  test.each<[string, 'King' | 'Eye', unknown, RegExp]>([
    ["a crown's result holding a moveIntent", 'King', { moveIntent: { target: cell(1, 1), style } }, /result\.moveIntent: expected none \(a crown's MoveIntent comes from its Player\), got an object$/],
    ["a crown's result holding a null moveIntent", 'King', { moveIntent: null }, /result\.moveIntent: expected none .*, got null$/],
    ["a crown's result holding convertToNeutral", 'King', { convertToNeutral: true }, /result\.convertToNeutral: expected none \(a crown never converts\), got true$/],
    ["a crown's result holding a morph", 'King', { morph: 'Eye' }, /result\.morph: expected none \(a crown never morphs\), got "Eye"$/],
    ['a Spawn Effect of a crown type, from a crown', 'King', spawnOf('King'), /result\.effects\[0\]\.typeId: expected a UnitTypeId of a type that is no crown, got "King"$/],
    ['a Spawn Effect of a crown type, from another unit', 'Eye', spawnOf('King'), /result\.effects\[0\]\.typeId: expected a UnitTypeId of a type that is no crown, got "King"$/],
    ['a morph into a crown type', 'Eye', { morph: 'King' }, /result\.morph: expected a UnitTypeId of a type that is no crown, got "King"$/],
  ])('%s is malformed and throws', (_, by, result, message) => {
    const { match, id } = returning(result, by);
    expect(() => match.step()).toThrow(new RegExp(`^unit ${id}'s ${message.source}`));
  });

  test.each<[string, 'King' | 'Eye', unknown]>([
    ['a crown striking, healing and keeping state', 'King', { state: {}, effects: [{ kind: 'damage', target: 2, amount: 1 }, { kind: 'heal', target: 1, amount: 1 }] }],
    ['a crown spawning another type', 'King', spawnOf('Eye')],
    ['another unit moving, morphing and converting', 'Eye', { moveIntent: { target: cell(1, 1), style }, morph: 'Eye', convertToNeutral: true }],
  ])('%s passes', (_, by, result) => {
    expect(returning(result, by).match.step()).toBe(1);
  });
});

/** Faction 1's King (unit 1) at (0, 0) and faction 2's King (unit 2) at (4, 4), on an open 5×5 Grid. */
const twoKings = () => open([at('King', 1, cell(0, 0)), at('King', 2, cell(4, 4))]);

describe('T59.3 a moveCrown input is invalid unless its faction has a living crown and an explored on-map target', () => {
  const invalid: [string, number, unknown][] = [
    ['a moveCrown for Neutral', 0, moveCrown(cell(1, 1))],
    ['a target the faction has not explored', 1, moveCrown(cell(4, 4))],
    ['an off-map target', 1, moveCrown(cell(-1, 0))],
    ['a target past the far edge', 1, moveCrown(cell(5, 0))],
    ['a target off the integers', 1, { kind: 'moveCrown', target: { i: 0.5, j: 0 } }],
    ['no target', 1, { kind: 'moveCrown' }],
    ['a moveCrown with an unknown field', 1, { ...moveCrown(cell(1, 1)), speed: 1 }],
  ];
  const valid = moveCrown(cell(1, 1));

  test.each(invalid)('%s is dropped in the Inputs phase by a drop callback, and changes nothing', (_, factionId, input) => {
    const expected = twoKings();
    expected.step(inputs([1, [valid]]));
    const match = twoKings();
    const given = factionId === 1 ? inputs([1, [input as PlayerInput, valid]]) : inputs([factionId, [input as PlayerInput]], [1, [valid]]);
    match.step(given, () => {});
    expect(match.stateHash()).toBe(expected.stateHash());
  });

  test.each(invalid)('%s throws by default, naming its faction and index', (_, factionId, input) => {
    expect(() => twoKings().step(inputs([factionId, [input as PlayerInput]]))).toThrow(new RegExp(`^faction ${factionId}'s inputs\\[0\\]`));
  });

  test('a faction with no living crown: with no crown type in the registry, a moveCrown is invalid', () => {
    const match = open([at(FixtureUnitTypeId.Blocker, 1, cell(0, 0))], 2, fixtureRegistry);
    expect(() => match.step(inputs([1, [valid]]))).toThrow(/^faction 1's inputs\[0\]: faction 1 has no living crown$/);
  });
});

describe('T59.4 a valid moveCrown sends the crown', () => {
  test('to its target on CROWN_PATH_STYLE at full speed, with moveOutcome emptied, and the crown arrives in that Cell', () => {
    expect(CROWN_PATH_STYLE).toEqual({ fogCost: 1, dangerCost: 0, crowdCost: 0 });
    const match = twoKings();
    match.step(inputs([1, [moveCrown(cell(2, 0))]]));
    expect(unitOf(match, 1)).toMatchObject({ moveIntent: { target: cell(2, 0), style: CROWN_PATH_STYLE }, moveOutcome: null });
    let top = 0;
    while (unitOf(match, 1).moveOutcome === null && match.step() < 100) top = Math.max(top, unitOf(match, 1).speed);
    expect(top).toBeGreaterThan(ROAM_SPEED);
    expect(unitOf(match, 1).moveOutcome).toBe(MoveOutcome.Arrived);
    expect(cellOf(unitOf(match, 1).position)).toEqual(cell(2, 0));
    // Sent again, it starts afresh.
    match.step(inputs([1, [moveCrown(cell(1, 1))]]));
    expect(unitOf(match, 1)).toMatchObject({ moveIntent: { target: cell(1, 1) }, moveOutcome: null });
  });

  test('a later moveCrown replaces the intent', () => {
    const match = twoKings();
    match.step(inputs([1, [moveCrown(cell(2, 0))]]));
    match.step(inputs([1, [moveCrown(cell(0, 2))]]));
    expect(unitOf(match, 1).moveIntent!.target).toEqual(cell(0, 2));
    while (unitOf(match, 1).moveOutcome === null && match.step() < 100);
    expect(unitOf(match, 1).moveOutcome).toBe(MoveOutcome.Arrived);
    expect(cellOf(unitOf(match, 1).position)).toEqual(cell(0, 2));
  });

  test('without one, a crown with no enemy in reach keeps its Position for 300 Ticks', () => {
    const match = twoKings();
    const before = match.observerView().units.map((u) => u.position);
    for (let t = 0; t < 300; t++) match.step();
    expect(match.observerView().units.map((u) => u.position)).toEqual(before);
  });
});

test("T59.5 Recruitment never asks a crown: a Flag under its Quota whose only unassigned own unit is a crown recruits nobody", () => {
  const asked: number[] = [];
  const willing = { update: () => ({}), considerFlag: (unit: { id: number }) => (asked.push(unit.id), true) };
  const types: UnitTypeRegistry = { ...registry, King: fixtureType('King', { crown: true, sightRange: () => 2, behavior: willing }) };
  const match = open([at('King', 1, cell(0, 0)), at('King', 2, cell(4, 4))], 2, types);
  match.step(inputs([1, [{ kind: 'placeFlag', flagKind: FlagKind.Attack, volume: FlagVolume.High, anchor: cell(1, 1) }]]));
  for (let t = 0; t < 5; t++) match.step();
  expect(match.factionView(1).flags.map((f) => f.assigned)).toEqual([0]);
  expect(unitOf(match, 1).flagAssignment).toBeNull();
  expect(asked).toEqual([]);
});

/**
 * Three factions on an open 5×5 Grid, each with a King (units 1, 3 and 5). Faction 1's Eye (unit 2) accepts every Flag;
 * faction 2's Killer (unit 4) kills the units `kills` lists for each Tick.
 */
const threeKings = (kills: Readonly<Record<number, number[]>>) => {
  const { types, units } = threeKingsWorld(kills);
  return open(units, 3, types);
};
function threeKingsWorld(kills: Readonly<Record<number, number[]>>) {
  const killer = { update: (_: unknown, view: { tick: number }) => ({ effects: (kills[view.tick] ?? []).map((target) => ({ kind: 'damage' as const, target, amount: 100 })) }) };
  const types: UnitTypeRegistry = {
    ...registry,
    Eye: fixtureType('Eye', { sightRange: () => 2, behavior: { update: () => ({}), considerFlag: () => true } }),
    Killer: fixtureType('Killer', { behavior: killer }),
  };
  const units = [at('King', 1, cell(0, 0)), at('Eye', 1, cell(1, 0)), at('King', 2, cell(4, 4)), at('Killer', 2, cell(2, 2)), at('King', 3, cell(4, 0))];
  return { types, units };
}
const place = (flagKind: FlagKind, anchor: Cell | number): PlayerInput => ({ kind: 'placeFlag', flagKind, volume: FlagVolume.Low, anchor });

describe('T59.6 the fall', () => {
  test("in the Tick a crown dies, its faction's Flags all die in the Deaths phase, releasing their units, which keep their faction", () => {
    const match = threeKings({ 3: [1] });
    match.step(inputs([1, [place(FlagKind.Attack, cell(1, 1)), place(FlagKind.Guard, 2)]], [2, [place(FlagKind.Attack, cell(3, 3))]]));
    match.step();
    expect(unitOf(match, 2).flagAssignment).toBe(1);
    expect(match.factionView(1).flags.map((f) => f.id)).toEqual([1, 2]);
    match.step(inputs([1, [{ kind: 'tech', tech: 'last' }]])); // Tick 3: its inputs still apply, before Deaths
    expect(match.observerView().deaths.map((u) => u.id)).toEqual([1]);
    expect(match.factionView(1).tech).toBe('last');
    expect(match.factionView(1).flags).toEqual([]);
    expect(unitOf(match, 2)).toMatchObject({ factionId: 1, flagAssignment: null });
    expect(match.factionView(2).flags.map((f) => f.id)).toEqual([3]);
  });

  describe('from the next Tick, every input of that faction is invalid', () => {
    /** `threeKings` after Tick 3, in which faction 1's crown died. */
    const afterFall = () => {
      const match = threeKings({ 3: [1] });
      for (let t = 0; t < 3; t++) match.step();
      return match;
    };
    const valid: PlayerInput = { kind: 'tech', tech: 'up' };
    const invalid: [string, PlayerInput][] = [
      ['a Tech decision', valid],
      ['a Doctrine change', { kind: 'doctrine', typeId: 'Eye', doctrine: {} }],
      ['a Flag on a known Cell', place(FlagKind.Attack, cell(1, 1))],
      ['a Guard Flag on its own unit', place(FlagKind.Guard, 2)],
      ['a moveCrown', moveCrown(cell(1, 1))],
    ];

    test.each(invalid)('%s throws by default', (_, input) => {
      expect(() => afterFall().step(inputs([1, [input]]))).toThrow(/^faction 1's inputs\[0\]: faction 1 has fallen \(its crown is dead\)$/);
    });

    test.each(invalid)('%s is dropped by a drop callback, and changes nothing', (_, input) => {
      const expected = afterFall();
      expected.step(inputs([2, [valid]]));
      const match = afterFall();
      const dropped: [number, number][] = [];
      match.step(inputs([1, [input]], [2, [valid]]), (factionId, index) => dropped.push([factionId, index]));
      expect(dropped).toEqual([[1, 0]]);
      expect(match.stateHash()).toBe(expected.stateHash());
    });
  });
});

describe('T59.7 the end', () => {
  /** The `outcome` of every view of `match`: Faction views 0..3, then the Observer view. */
  const outcomes = (match: Match) => [...[0, 1, 2, 3].map((id) => match.factionView(id).outcome), match.observerView().outcome];

  test('outcome is null in every view until a death leaves one faction with a living crown, which then wins in every view', () => {
    const match = threeKings({ 3: [1], 5: [5] });
    expect(outcomes(match)).toEqual(Array(5).fill(null));
    for (let t = 0; t < 4; t++) {
      match.step();
      expect(outcomes(match)).toEqual(Array(5).fill(null));
    }
    match.step();
    expect(outcomes(match)).toEqual(Array(5).fill({ winner: 2 }));
  });

  test('when the last crowns die in the same Tick, it is a draw', () => {
    const match = threeKings({ 3: [1], 5: [3, 5] });
    for (let t = 0; t < 4; t++) match.step();
    expect(outcomes(match)).toEqual(Array(5).fill(null));
    match.step();
    expect(outcomes(match)).toEqual(Array(5).fill({ winner: null }));
  });

  test('once outcome is set, step throws', () => {
    const match = threeKings({ 1: [1, 3] });
    expect(match.step()).toBe(1);
    expect(match.observerView().outcome).toEqual({ winner: 3 });
    expect(() => match.step()).toThrow(/^step: the Match ended in Tick 1$/);
    expect(match.observerView().tick).toBe(1);
  });

  test('outcome goes into the state hash', () => {
    // One faction's King: as a crown, the Match ends in Tick 1, a faction alone with a living crown; else it goes on.
    const hashes = (crown: boolean) => {
      const types = { King: fixtureType('King', crown ? { crown: true } : {}) };
      const match = open([at('King', 1, cell(0, 0))], 1, types);
      const before = match.stateHash();
      match.step();
      return { before, after: match.stateHash(), outcome: match.outcome() };
    };
    const [crowned, plain] = [hashes(true), hashes(false)];
    expect([crowned.outcome, plain.outcome]).toEqual([{ winner: 1 }, null]);
    expect(crowned.before).toBe(plain.before);
    expect(crowned.after).not.toBe(plain.after);
  });

  test('with no crown type in the registry, outcome stays null', () => {
    const match = open([at(FixtureUnitTypeId.Blocker, 1, cell(0, 0))], 2, fixtureRegistry);
    for (let t = 0; t < 3; t++) match.step();
    expect([match.factionView(1).outcome, match.factionView(2).outcome, match.observerView().outcome]).toEqual([null, null, null]);
  });
});

describe('T59.9 with crowns in play, run stops at the end of the Match', () => {
  /**
   * `threeKings` run headless for at most 100 Ticks, each faction bound to `Teching`, which asks for a Tech change on
   * every view and logs it as [FactionId, Tick] in `asked`; a Recorder logs each record as [Tick, FactionId] in `recorded`.
   */
  const runKings = async (kills: Readonly<Record<number, number[]>>) => {
    const { types, units } = threeKingsWorld(kills);
    const asked: [number, number][] = [];
    const teching: AiPlayerFactory = () => ({ act: (view) => (asked.push([view.factionId, view.tick]), [{ kind: 'tech', tech: view.tick }]) });
    const registries: Registries = { unitTypes: types, aiPlayers: { Teching: teching }, recorders: {} };
    const recorded: [number, number][] = [];
    const recorder: Recorder = { record: (tick, factionId) => void recorded.push([tick, factionId]), end: () => {} };
    const replay = await runMatch(registries, {
      config: { level: 'level.json', seed: 3, maxTicks: 100, factions: [1, 2, 3].map((id) => ({ id, player: { ai: 'Teching' } })) },
      level: levelJson(Array(5).fill('.....'), 3, units),
      buildId: 'test-build',
      recorder,
    });
    return { replay, asked, recorded, types };
  };
  /** The other entry of each `log` pair whose entry `key` is `factionId`. */
  const ticksOf = (log: [number, number][], factionId: number, key: 0 | 1) => log.filter((e) => e[key] === factionId).map((e) => e[1 - key]);

  test('at the Tick the Match ends, before maxTicks, with an end reason naming the winner', async () => {
    const { replay } = await runKings({ 3: [1], 5: [5] });
    expect(replay.finalTick).toBe(5);
    expect(replay.end).toEqual({ reason: 'outcome', winner: 2 });
    expect(replay.checkpoints.map((c) => c.tick)).toEqual([0, 5]);
  });

  test('or a draw', async () => {
    const { replay } = await runKings({ 3: [1], 5: [3, 5] });
    expect(replay.finalTick).toBe(5);
    expect(replay.end).toEqual({ reason: 'outcome', winner: null });
  });

  test("a fallen faction's AI is not called after its crown's death Tick, and its last inputs applied", async () => {
    const { replay, asked } = await runKings({ 3: [1], 5: [5] });
    expect(ticksOf(asked, 1, 0)).toEqual([0, 1, 2]);
    expect(ticksOf(asked, 2, 0)).toEqual([0, 1, 2, 3, 4]);
    expect(ticksOf(asked, 3, 0)).toEqual([0, 1, 2, 3, 4]);
    expect(replay.inputs.filter((i) => i.factionId === 1).map((i) => i.tick)).toEqual([1, 2, 3]);
  });

  test('its Replay replays to the same final Tick and checkpoints, with the same Recorder calls', async () => {
    const { replay, recorded, types } = await runKings({ 3: [1], 5: [5] });
    expect(ticksOf(recorded, 1, 1)).toEqual([0, 1, 2]);
    const replayed: [number, number][] = [];
    const recorder: Recorder = { record: (tick, factionId) => void replayed.push([tick, factionId]), end: () => {} };
    await expect(replayMatch(replay, types, 'test-build', recorder)).resolves.toBeUndefined();
    expect(replayed).toEqual(recorded);
  });
});
