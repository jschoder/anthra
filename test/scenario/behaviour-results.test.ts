import { describe, expect, test } from 'vitest';
import type { BehaviourResult } from '../../src/sim/behaviour';
import { createMatch } from '../../src/sim/match';
import { TRAIT_MAX } from '../../src/sim/traits';
import { HEADING_STEPS, MoveOutcome } from '../../src/sim/unit';
import { MAX_RADIUS } from '../../src/sim/unitType';
import { FixtureUnitTypeId, fixtureRegistry, fixtureType } from '../fixtures/registry';
import { level } from '../fixtures/world';

/** A Match on a 2×3 Grid whose unit 1 (faction 1) returns `result` from every `update`, and a Blocker. */
const matchReturning = (result: unknown) => {
  const scripted = fixtureType('Scripted', {
    initialState: () => ({ count: 0, tag: 'a' }),
    behavior: { update: () => result as BehaviourResult },
  });
  const units = [
    { typeId: 'Scripted', factionId: 1, position: { x: 500, z: 500 } },
    { typeId: FixtureUnitTypeId.Blocker, factionId: 0, position: { x: 1500, z: 2500 } },
  ];
  return createMatch({ ...fixtureRegistry, Scripted: scripted }, level(['...', '...'], 1, units), { factions: [{ id: 1, player: 'human' }] }, 0);
};

const style = { fogCost: 1, dangerCost: 0, crowdCost: 0 };
const traits = { courage: 0, sociability: TRAIT_MAX, loyalty: 7, charisma: 500 };
const spawn = { kind: 'spawn', typeId: FixtureUnitTypeId.Blocker, position: { x: 500, z: 1500 } };

describe('BehaviourResult validation', () => {
  test('a result with every field well-formed passes and applies', () => {
    const moveIntent = { target: { i: -3, j: 99 }, style: { fogCost: 1000, dangerCost: 3, crowdCost: 2 }, fitRadius: MAX_RADIUS };
    const match = matchReturning({
      state: { count: 4, tag: 'b' },
      moveIntent,
      leaveFlag: true,
      completeFlag: true,
      convertToNeutral: true,
      morph: FixtureUnitTypeId.Counter,
      effects: [
        { kind: 'damage', target: 2, amount: 1 },
        { kind: 'heal', target: 1, amount: 1 },
        { ...spawn, position: { x: -5, z: 0 }, heading: HEADING_STEPS - 1, traits },
        spawn,
        { kind: 'terrain', cell: { i: 1, j: 1 }, height: 1 },
        { kind: 'terrain', cell: { i: 1, j: 0 }, height: 0 },
      ],
    });
    const before = match.observerView().units;
    match.step();
    const after = match.observerView().units;
    // Heading, Position and speed are the Movement phase's to change.
    const { heading, position, speed } = after[0]!;
    // The off-map target is committed, then found Unreachable in the Pathing phase ([34]). The unit converts at commit
    // and morphs, keeping the shared `count`; then its damage is dropped, as it is Neutral, and its heal finds it at
    // full health. The off-map spawn is refused; the other one spawns unit 3, Neutral like its emitter. Cell (1, 1) is
    // raised, and Cell (1, 0), walkable, stays so.
    const committed = {
      typeId: FixtureUnitTypeId.Counter,
      factionId: 0,
      state: { count: 4, seen: 0 },
      moveIntent: null,
      moveOutcome: MoveOutcome.Unreachable,
    };
    expect(after).toEqual([
      { ...before[0], heading, position, speed, ...committed },
      before[1],
      expect.objectContaining({ id: 3, typeId: FixtureUnitTypeId.Blocker, factionId: 0, position: spawn.position }),
    ]);
    expect([...match.observerView().grid.heights]).toEqual([0, 0, 0, 0, 1, 0]);
  });

  test("a committed state is a copy: changing the returned object afterwards leaves the Match's state unchanged", () => {
    const returned = { count: 1, tag: 'b' };
    const match = matchReturning({ state: returned });
    match.step();
    const hash = match.stateHash();
    returned.count = 2;
    expect(match.stateHash()).toBe(hash);
    expect(match.observerView().units[0]!.state).toEqual({ count: 1, tag: 'b' });
  });

  test.each<[string, unknown]>([
    ['an empty result', {}],
    ['omitted fields given as undefined', { state: undefined, moveIntent: undefined, effects: undefined }],
    ['a cancelled moveIntent', { moveIntent: null }],
    ['an intent with no fitRadius', { moveIntent: { target: { i: 0, j: 0 }, style } }],
    ['an intent with useMaxSpeed false', { moveIntent: { target: { i: 0, j: 0 }, style, useMaxSpeed: false } }],
    ['an intent with useMaxSpeed true', { moveIntent: { target: { i: 0, j: 0 }, style, useMaxSpeed: true } }],
    ['no effects', { effects: [] }],
    ['state fields holding nested plain data', { state: { count: [-1, [2, { a: null, b: true }], { x: 3, z: 4 }], tag: '' } }],
  ])('%s passes', (_, result) => {
    const match = matchReturning(result);
    expect(match.step()).toBe(1);
  });

  test.each<[string, unknown, RegExp]>([
    ['nothing', undefined, /^unit 1's result: expected a plain record, got undefined$/],
    ['null', null, /result: expected a plain record, got null$/],
    ['an array', [], /result: expected a plain record, got an array$/],
    ['a class instance', new Map(), /result: expected a plain record, got an object$/],
    ['an unknown field', { stat: {} }, /result\.stat: expected no such field/],
    ['a state that is not a record', { state: 5 }, /result\.state: expected a plain record, got 5$/],
    ['a state missing a field', { state: { count: 1 } }, /result\.state\.tag: expected plain data/],
    ['a state with an extra field', { state: { count: 1, tag: 'a', more: 1 } }, /result\.state\.more: expected no such field/],
    ['a state field holding a float', { state: { count: 1.5, tag: 'a' } }, /result\.state\.count: expected plain data .*, got 1\.5$/],
    ['a state field holding NaN', { state: { count: NaN, tag: 'a' } }, /result\.state\.count: .*, got NaN$/],
    ['a state field holding an unsafe integer', { state: { count: 2 ** 53, tag: 'a' } }, /result\.state\.count: /],
    ['a float nested in an array', { state: { count: [1, [0.5]], tag: 'a' } }, /result\.state\.count\[1\]\[0\]: /],
    ['a float nested in a record', { state: { count: { a: { b: Infinity } }, tag: 'a' } }, /result\.state\.count\.a\.b: .*, got Infinity$/],
    ['a state field holding undefined', { state: { count: undefined, tag: 'a' } }, /result\.state\.count: .*, got undefined$/],
    ['a state field holding a function', { state: { count: () => 1, tag: 'a' } }, /result\.state\.count: .*, got a function$/],
    ['a state field holding a Date', { state: { count: new Date(0), tag: 'a' } }, /result\.state\.count: .*, got an object$/],
    ['a state field holding a bigint', { state: { count: 1n, tag: 'a' } }, /result\.state\.count: .*, got 1$/],
    ['a moveIntent that is not a record', { moveIntent: 'north' }, /result\.moveIntent: expected a plain record, got "north"$/],
    ['a moveIntent without a target', { moveIntent: { style } }, /result\.moveIntent\.target: expected a plain record/],
    ['a moveIntent target off the integers', { moveIntent: { target: { i: 0.5, j: 0 }, style } }, /result\.moveIntent\.target\.i: expected a safe integer/],
    ['a moveIntent target with an extra field', { moveIntent: { target: { i: 0, j: 0, k: 0 }, style } }, /result\.moveIntent\.target\.k: expected no such field/],
    ['a moveIntent without a style', { moveIntent: { target: { i: 0, j: 0 } } }, /result\.moveIntent\.style: expected a plain record/],
    ['fogCost < 1', { moveIntent: { target: { i: 0, j: 0 }, style: { ...style, fogCost: 0 } } }, /result\.moveIntent\.style\.fogCost: expected an integer ≥ 1, got 0$/],
    ['dangerCost < 0', { moveIntent: { target: { i: 0, j: 0 }, style: { ...style, dangerCost: -1 } } }, /style\.dangerCost: expected an integer ≥ 0, got -1$/],
    ['crowdCost < 0', { moveIntent: { target: { i: 0, j: 0 }, style: { ...style, crowdCost: -1 } } }, /style\.crowdCost: expected an integer ≥ 0, got -1$/],
    ['a fractional cost', { moveIntent: { target: { i: 0, j: 0 }, style: { ...style, fogCost: 1.5 } } }, /style\.fogCost: expected an integer ≥ 1, got 1\.5$/],
    ['fitRadius 0', { moveIntent: { target: { i: 0, j: 0 }, style, fitRadius: 0 } }, /result\.moveIntent\.fitRadius: expected an integer in 1\.\./],
    ['fitRadius over MAX_RADIUS', { moveIntent: { target: { i: 0, j: 0 }, style, fitRadius: MAX_RADIUS + 1 } }, new RegExp(`fitRadius: expected an integer in 1\\.\\.${MAX_RADIUS}, got ${MAX_RADIUS + 1}$`)],
    ['leaveFlag false', { leaveFlag: false }, /result\.leaveFlag: expected true, got false$/],
    ['completeFlag 1', { completeFlag: 1 }, /result\.completeFlag: expected true, got 1$/],
    ['convertToNeutral "yes"', { convertToNeutral: 'yes' }, /result\.convertToNeutral: expected true, got "yes"$/],
    ['a morph into an unknown UnitType', { morph: 'Nope' }, /result\.morph: expected a UnitTypeId of the registry, got "Nope"$/],
    ['a morph into an inherited key', { morph: 'toString' }, /result\.morph: expected a UnitTypeId/],
    ['a morph that is not a string', { morph: 5 }, /result\.morph: expected a UnitTypeId of the registry, got 5$/],
    ['effects that are not an array', { effects: {} }, /result\.effects: expected an array, got an object$/],
    ['an effect that is not a record', { effects: [5] }, /result\.effects\[0\]: expected a plain record, got 5$/],
    ['an effect of no kind', { effects: [{}] }, /result\.effects\[0\]\.kind: expected damage, heal, spawn or terrain, got undefined$/],
    ['an effect of an unknown kind', { effects: [{ kind: 'explode' }] }, /result\.effects\[0\]\.kind: .*, got "explode"$/],
    ['an effect with a field of another kind', { effects: [{ kind: 'damage', target: 1, amount: 1, height: 1 }] }, /result\.effects\[0\]\.height: expected no such field/],
    ['damage to UnitId 0', { effects: [{ kind: 'damage', target: 0, amount: 1 }] }, /result\.effects\[0\]\.target: expected an assigned UnitId in 1\.\.2, got 0$/],
    ['damage to a UnitId above the highest assigned', { effects: [{ kind: 'damage', target: 3, amount: 1 }] }, /result\.effects\[0\]\.target: expected an assigned UnitId in 1\.\.2, got 3$/],
    ['damage of 0', { effects: [{ kind: 'damage', target: 1, amount: 0 }] }, /result\.effects\[0\]\.amount: expected an integer ≥ 1, got 0$/],
    ['a fractional heal', { effects: [{ kind: 'heal', target: 1, amount: 0.5 }] }, /result\.effects\[0\]\.amount: expected an integer ≥ 1, got 0\.5$/],
    ['a heal with no target', { effects: [{ kind: 'heal', amount: 1 }] }, /result\.effects\[0\]\.target: expected an assigned UnitId in 1\.\.2, got undefined$/],
    ['a spawn of an unknown UnitType', { effects: [{ ...spawn, typeId: 'Nope' }] }, /result\.effects\[0\]\.typeId: expected a UnitTypeId/],
    ['a spawn with no position', { effects: [{ kind: 'spawn', typeId: FixtureUnitTypeId.Blocker }] }, /result\.effects\[0\]\.position: expected a plain record/],
    ['a spawn position off the integers', { effects: [{ ...spawn, position: { x: 1, z: 0.5 } }] }, /result\.effects\[0\]\.position\.z: expected a safe integer, got 0\.5$/],
    ['a spawn heading of HEADING_STEPS', { effects: [{ ...spawn, heading: HEADING_STEPS }] }, new RegExp(`result\\.effects\\[0\\]\\.heading: expected an integer in 0\\.\\.${HEADING_STEPS - 1}, got ${HEADING_STEPS}$`)],
    ['a negative spawn heading', { effects: [{ ...spawn, heading: -1 }] }, /result\.effects\[0\]\.heading: expected an integer in 0\.\.\d+, got -1$/],
    ['an unknown spawn trait', { effects: [{ ...spawn, traits: { ...traits, greed: 1 } }] }, /traits\.greed: expected no such field/],
    ['a later malformed Effect', { effects: [spawn, spawn, { kind: 'heal', target: 1, amount: -3 }] }, /result\.effects\[2\]\.amount: /],
  ])('a result with %s throws, naming the field', (_, result, message) => {
    const match = matchReturning(result);
    expect(() => match.step()).toThrow(message);
  });

  test.each<[string, unknown]>([
    ['1', 1],
    ['"false"', 'false'],
    ['null', null],
  ])('T58.1 a moveIntent whose useMaxSpeed is %s is a malformed result and throws', (shown, useMaxSpeed) => {
    const match = matchReturning({ moveIntent: { target: { i: 0, j: 0 }, style, useMaxSpeed } });
    expect(() => match.step()).toThrow(new RegExp(`^unit 1's result\\.moveIntent\\.useMaxSpeed: expected a boolean, got ${shown}$`));
  });

  test.each<[string, unknown, RegExp]>([
    ['misses a trait', { courage: 0, sociability: 0, loyalty: 0 }, /result\.effects\[0\]\.traits\.charisma: expected an integer in 0\.\.\d+, got undefined$/],
    ['holds a non-integer', { ...traits, courage: 0.5 }, /traits\.courage: expected an integer in 0\.\.\d+, got 0\.5$/],
    ['goes over TRAIT_MAX', { ...traits, loyalty: TRAIT_MAX + 1 }, new RegExp(`traits\\.loyalty: expected an integer in 0\\.\\.${TRAIT_MAX}, got ${TRAIT_MAX + 1}$`)],
    ['goes below 0', { ...traits, charisma: -1 }, /traits\.charisma: expected an integer in 0\.\.\d+, got -1$/],
  ])('T42.3 a Spawn Effect whose traits %s is a malformed result and throws', (_, spawnTraits, message) => {
    const match = matchReturning({ effects: [{ ...spawn, traits: spawnTraits }] });
    expect(() => match.step()).toThrow(message);
  });

  test.each<[string, unknown, RegExp]>([
    ['off the map', { kind: 'terrain', cell: { i: 2, j: 0 }, height: 1 }, /result\.effects\[0\]\.cell: expected an on-map cell, got \(2, 0\)$/],
    ['at a negative cell', { kind: 'terrain', cell: { i: 0, j: -1 }, height: 0 }, /result\.effects\[0\]\.cell: expected an on-map cell, got \(0, -1\)$/],
    ['to height 2', { kind: 'terrain', cell: { i: 0, j: 0 }, height: 2 }, /result\.effects\[0\]\.height: expected an integer in 0\.\.1, got 2$/],
    ['to height -1', { kind: 'terrain', cell: { i: 0, j: 0 }, height: -1 }, /result\.effects\[0\]\.height: expected an integer in 0\.\.1, got -1$/],
  ])('T48.5 a terrain Effect %s is a malformed result and throws', (_, terrain, message) => {
    const match = matchReturning({ effects: [terrain] });
    expect(() => match.step()).toThrow(message);
  });
});
