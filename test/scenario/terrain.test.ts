import { describe, expect, test } from 'vitest';
import type { BehaviourResult, Effect } from '../../src/sim/behaviour';
import { type Cell, cell, centerOf, position } from '../../src/sim/coords';
import { packedCellAt } from '../../src/sim/grid';
import { type Match, createMatch } from '../../src/sim/match';
import type { UnitType } from '../../src/sim/unitType';
import { cellAt } from '../../src/sim/view';
import { fixtureType } from '../fixtures/registry';
import { human, level } from '../fixtures/world';

const terrain = (c: Cell, height: 0 | 1): Effect => ({ kind: 'terrain', cell: c, height });

/** A type whose Behaviour returns `script[tick]` on that Tick, and nothing otherwise. */
const scripted = (id: string, script: Record<number, BehaviourResult>, fields: Partial<UnitType> = {}) =>
  fixtureType(id, { behavior: { update: (_, view) => script[view.tick] ?? {} }, ...fields });

/** A two-player Match on an open 4×4 Grid with one unit per entry, UnitId k + 1 for entry k, at the centre of its Cell. */
const matchOf = (types: UnitType[], units: { typeId: string; factionId: number; at: Cell }[]) =>
  createMatch(
    Object.fromEntries(types.map((t) => [t.id, t])),
    level(['....', '....', '....', '....'], 2, units.map(({ typeId, factionId, at }) => ({ typeId, factionId, position: centerOf(at) }))),
    human(1, 2),
    0,
  );

/** Cell `c`'s live height. */
const liveHeight = (match: Match, c: Cell) => packedCellAt(match.observerView().grid, c).height;

describe('terrain Effect', () => {
  test("T48.1 setting a visible cell to 1 makes it Blocking in the Grid that Tick and in the emitter's Terrain memory at the end-of-Tick refresh; setting it to 0 makes it walkable", () => {
    // Unit 1 (faction 1, sight 2) raises Cell (0, 2) in Tick 1 and lowers it in Tick 2.
    const digger = scripted('Digger', { 1: { effects: [terrain(cell(0, 2), 1)] }, 2: { effects: [terrain(cell(0, 2), 0)] } }, { sightRange: () => 2 });
    const match = matchOf([digger], [{ typeId: 'Digger', factionId: 1, at: cell(0, 0) }]);
    expect(cellAt(match.factionView(1), cell(0, 2))).toEqual({ height: 0 });
    match.step();
    expect(liveHeight(match, cell(0, 2))).toBe(1);
    expect(cellAt(match.factionView(1), cell(0, 2))).toEqual({ height: 1 });
    match.step();
    expect(liveHeight(match, cell(0, 2))).toBe(0);
    expect(cellAt(match.factionView(1), cell(0, 2))).toEqual({ height: 0 });
  });

  describe('T48.2 a raise next to a unit', () => {
    // Cell (2, 2) spans [2000, 3000] on both axes; a unit of radius 250 at X = 1750 touches it, and at 1751 penetrates it.
    const target = cell(2, 2);
    /** After Tick 1, in which unit 1 (faction 1, at Cell (0, 0)) emits `effects`, with unit 2 of `factionId` at `x`. */
    const afterTick = (effects: Effect[], factionId: number, x: number) => {
      const digger = scripted('Digger', { 1: { effects } });
      const units = [
        { typeId: 'Digger', factionId: 1, position: centerOf(cell(0, 0)) },
        { typeId: 'Blocker', factionId, position: { x, z: 2500 } },
      ];
      const match = createMatch({ Digger: digger, Blocker: fixtureType('Blocker') }, level(['....', '....', '....', '....'], 2, units), human(1, 2), 0);
      match.step();
      return match;
    };

    test.each([
      ['of another faction', 2],
      ["of the emitter's faction", 1],
      ['that is Neutral', 0],
    ])('T48.2 a raise is refused, with nothing changed, when a unit %s penetrates the cell', (_, factionId) => {
      const refused = afterTick([terrain(target, 1)], factionId, 1751);
      expect(liveHeight(refused, target)).toBe(0);
      expect(refused.stateHash()).toBe(afterTick([], factionId, 1751).stateHash());
    });

    test('T48.2 a raise is refused when a unit at health 0 penetrates the cell; the unit dies at Deaths and the cell stays walkable', () => {
      const kill: Effect = { kind: 'damage', target: 2, amount: 100 };
      const refused = afterTick([kill, terrain(target, 1)], 2, 1751);
      expect(refused.observerView().units.map((u) => u.id)).toEqual([1]);
      expect(liveHeight(refused, target)).toBe(0);
      expect(refused.stateHash()).toBe(afterTick([kill], 2, 1751).stateHash());
    });

    test('T48.2 a raise succeeds when a unit only touches the cell', () => {
      expect(liveHeight(afterTick([terrain(target, 1)], 2, 1750), target)).toBe(1);
    });

    test('T48.3 a raise is refused when a Spawn earlier in the same Effects phase penetrates the cell; raised first, the wall refuses the Spawn', () => {
      // Unit 2 touches the cell; unit 1 spawns another Blocker that penetrates it.
      const spawn: Effect = { kind: 'spawn', typeId: 'Blocker', position: position(2500, 1751) };
      const spawnFirst = afterTick([spawn, terrain(target, 1)], 2, 1750);
      expect(spawnFirst.observerView().units.map((u) => u.id)).toEqual([1, 2, 3]);
      expect(liveHeight(spawnFirst, target)).toBe(0);
      expect(spawnFirst.stateHash()).toBe(afterTick([spawn], 2, 1750).stateHash());
      const raiseFirst = afterTick([terrain(target, 1), spawn], 2, 1750);
      expect(liveHeight(raiseFirst, target)).toBe(1);
      expect(raiseFirst.stateHash()).toBe(afterTick([terrain(target, 1)], 2, 1750).stateHash());
    });

    test('a raise is refused when a Morph earlier in the same Effects phase makes a unit penetrate the cell', () => {
      // Unit 1, of radius 250 at X = 1700, clears the cell by 50 unless it morphs to radius 400 in Tick 1; in that Tick
      // unit 2 raises the cell.
      const heightAfter = (morphs: boolean) => {
        const grower = scripted('Grower', { 1: morphs ? { morph: 'Big' } : {} });
        const digger = scripted('Digger', { 1: { effects: [terrain(target, 1)] } });
        const units = [
          { typeId: 'Grower', factionId: 1, position: { x: 1700, z: 2500 } },
          { typeId: 'Digger', factionId: 2, position: centerOf(cell(0, 0)) },
        ];
        const registry = { Grower: grower, Digger: digger, Big: fixtureType('Big', { collisionRadius: 400 }) };
        const match = createMatch(registry, level(['....', '....', '....', '....'], 2, units), human(1, 2), 0);
        match.step();
        expect(match.observerView().units[0]!.typeId).toBe(morphs ? 'Big' : 'Grower');
        return liveHeight(match, target);
      };
      expect([heightAfter(false), heightAfter(true)]).toEqual([1, 0]);
    });
  });

  describe('T48.4 two terrain Effects on one cell in one Tick: the later one in (emitter id, index) order wins', () => {
    const target = cell(2, 2);
    test.each<[string, 0 | 1, 0 | 1]>([
      ['raise, then lower', 1, 0],
      ['lower, then raise', 0, 1],
    ])('T48.4 %s, from two emitters or one', (_, first, second) => {
      const two = matchOf(
        [scripted('First', { 1: { effects: [terrain(target, first)] } }), scripted('Second', { 1: { effects: [terrain(target, second)] } })],
        [
          { typeId: 'First', factionId: 1, at: cell(0, 0) },
          { typeId: 'Second', factionId: 2, at: cell(0, 3) },
        ],
      );
      const one = matchOf([scripted('Both', { 1: { effects: [terrain(target, first), terrain(target, second)] } })], [{ typeId: 'Both', factionId: 1, at: cell(0, 0) }]);
      for (const match of [two, one]) {
        match.step();
        expect(liveHeight(match, target)).toBe(second);
      }
    });
  });
});
