import { describe, expect, test } from 'vitest';
import { cell } from '../../src/sim/coords';
import { type Flag, FlagKind, FlagVolume } from '../../src/sim/flags';
import { cellAt, packedCellAt } from '../../src/sim/grid';
import { loadLevel } from '../../src/sim/level';
import { type SimState, createMatch, loadSimState } from '../../src/sim/match';
import type { UnitTypeRegistry } from '../../src/sim/unitType';
import { buildFactionView } from '../../src/sim/view';
import { FixtureUnitTypeId, fixtureRegistry, fixtureType } from '../fixtures/registry';
import { level, levelJson, world } from '../fixtures/world';

const twoFactions = () => {
  const factions = [1, 2].map((id) => ({ id, player: { ai: 'Idle' } }));
  const units = [
    { typeId: FixtureUnitTypeId.Blocker, factionId: 1, position: { x: 500, z: 500 }, heading: 7 },
    { typeId: FixtureUnitTypeId.Blocker, factionId: 0, position: { x: 1500, z: 2500 } },
  ];
  return createMatch(fixtureRegistry, level(['.#.', '#..'], 2, units), { factions }, 3);
};

describe('views as pure data', () => {
  test('T30.7 a view survives a structured-clone round trip unchanged', () => {
    const match = twoFactions();
    expect(match.observerView().units).toHaveLength(2);
    for (const view of [match.observerView(), match.factionView(0), match.factionView(2)]) {
      expect(structuredClone(view)).toEqual(view);
    }
  });

  test('the Observer view carries its grid as a typed array that transfers without touching the Match', () => {
    const match = twoFactions();
    const view = match.observerView();
    const copy = structuredClone(view);
    expect(view.grid.heights).toBeInstanceOf(Uint8Array);

    const received = structuredClone(view, { transfer: [view.grid.heights.buffer] });
    expect(received).toEqual(copy);
    expect(view.grid.heights.byteLength).toBe(0); // detached: the buffer moved
    expect(match.observerView()).toEqual(copy);
  });

  test('the receiving side reads every cell of a packed grid as the Grid holds it, and off-map as height 1', () => {
    const lvl = level(['.#.', '#..'], 2);
    const { grid } = createMatch(fixtureRegistry, lvl, { factions: [1, 2].map((id) => ({ id, player: 'human' })) }, 0)
      .observerView();
    for (let i = -1; i <= lvl.grid.width; i++) {
      for (let j = -1; j <= lvl.grid.depth; j++) {
        expect(packedCellAt(grid, cell(i, j))).toEqual(cellAt(lvl.grid, cell(i, j)));
      }
    }
    expect(packedCellAt(grid, cell(-1, 0)).height).toBe(1);
  });
});

describe('view construction', () => {
  /** The fixture registry, with Counters that see their neighbouring cells. */
  const sighted: UnitTypeRegistry = {
    ...fixtureRegistry,
    [FixtureUnitTypeId.Counter]: { ...fixtureRegistry[FixtureUnitTypeId.Counter]!, sightRange: () => 1 },
  };
  const at = (factionId: number, x: number, z: number, heading = 0) => ({ typeId: FixtureUnitTypeId.Counter, factionId, position: { x, z }, heading });
  const scene = () => world(sighted, ['...', '...'], 2, [at(1, 500, 500, 7), at(2, 500, 1500, 9), at(0, 1500, 500), at(1, 1500, 1500)]);

  test("a Faction view holds its own units with every field and their maxHealth, in ascending UnitId", () => {
    const state = scene();
    const unit = (id: number) => state.units.byId.get(id)!;
    expect(buildFactionView(sighted, state, 1).ownUnits).toEqual([
      { ...unit(1), maxHealth: 100 },
      { ...unit(4), maxHealth: 100 },
    ]);
    expect(buildFactionView(sighted, state, 0).ownUnits).toEqual([{ ...unit(3), maxHealth: 100 }]);
  });

  test("T37.2 a Faction view holds visible other factions' units with their Observable fields only, in ascending UnitId", () => {
    const view = buildFactionView(sighted, scene(), 1);
    expect(view.visibleOthers).toEqual([
      { id: 2, typeId: 'Counter', factionId: 2, position: { x: 500, z: 1500 }, heading: 9, speed: 0, health: 100, maxHealth: 100 },
      { id: 3, typeId: 'Counter', factionId: 0, position: { x: 1500, z: 500 }, heading: 0, speed: 0, health: 100, maxHealth: 100 },
    ]);
    const observable = ['factionId', 'heading', 'health', 'id', 'maxHealth', 'position', 'speed', 'typeId'];
    for (const other of view.visibleOthers) expect(Object.keys(other).sort()).toEqual(observable);
  });

  test('a Faction view is a snapshot: changing it leaves the state unchanged', () => {
    const state = scene();
    const before = structuredClone({ units: [...state.units.byId.values()], factions: state.factions });
    const view = buildFactionView(sighted, state, 1);
    (view.ownUnits[0]!.state as Record<string, unknown>).count = 5;
    (view.ownUnits[0]!.traits as Record<string, number>).courage = -1;
    (view.visibleOthers[0]!.position as { x: number }).x = 0;
    view.memory.heights[0] = 9;
    view.memory.explored[0] = 0;
    view.visible[0] = 0;
    expect({ units: [...state.units.byId.values()], factions: state.factions }).toEqual(before);
  });

  test('T22.8 a fogged enemy is absent from the view, and a visible enemy has no state or moveIntent', () => {
    const registry = { Eye: fixtureType('Eye', { sightRange: () => 3, initialState: () => ({ secret: 7 }) }) };
    const eye = (factionId: number, i: number, j: number) => ({ typeId: 'Eye', factionId, position: { x: 1000 * i + 500, z: 1000 * j + 500 } });
    // Enemy 2 is in open sight; enemy 3, as close, is behind the Blocking cell (1, 1).
    const state = world(registry, ['....', '.#..', '....', '....'], 2, [eye(1, 0, 0), eye(2, 0, 2), eye(2, 2, 2)]);
    const style = { fogCost: 1, dangerCost: 0, crowdCost: 0 };
    for (const id of [2, 3]) state.units.byId.get(id)!.moveIntent = { target: cell(3, 3), style };
    const view = buildFactionView(registry, state, 1);
    expect(view.visibleOthers.map((u) => u.id)).toEqual([2]);
    expect(view.visibleOthers[0]).not.toHaveProperty('state');
    expect(view.visibleOthers[0]).not.toHaveProperty('moveIntent');
  });

  test("T29.3 a visible other-faction unit carries maxHealth from its owner's Tech state, and no other faction's Tech state is in the view", () => {
    const registry = {
      Eye: fixtureType('Eye', { sightRange: () => 2, maxHealth: (f) => 100 + ((f.tech as { bonus?: number }).bonus ?? 0) }),
    };
    const units = [0, 1].map((k) => ({ typeId: 'Eye', factionId: k + 1, position: { x: 500, z: 1000 * k + 500 } }));
    const startingState = [
      { factionId: 1, tech: { bonus: 1, name: 'tech-of-1' } },
      { factionId: 2, tech: { bonus: 4321, name: 'tech-of-2' } },
    ];
    const state = loadSimState(registry, loadLevel({ ...levelJson(['..'], 2, units), startingState }), 0);
    const view = buildFactionView(registry, state, 1);
    expect(view.ownUnits.map((u) => u.maxHealth)).toEqual([101]);
    expect(view.visibleOthers.map((u) => [u.id, u.maxHealth])).toEqual([[2, 4421]]);
    expect(JSON.stringify(view)).not.toContain('tech-of-2');
  });
});

describe('Flags in views', () => {
  /** Faction 1's units 1, 2, 4 and faction 2's unit 3, with Flags 1 and 3 of faction 1 and Flag 2 of faction 2. */
  const flagged = (): SimState => {
    const blocker = (factionId: number, i: number) => ({ typeId: FixtureUnitTypeId.Blocker, factionId, position: { x: 1000 * i + 500, z: 500 } });
    const state = world(fixtureRegistry, ['.', '.', '.', '.'], 2, [blocker(1, 0), blocker(1, 1), blocker(2, 2), blocker(1, 3)]);
    const flag = (id: number, factionId: number, kind: FlagKind, anchor: Flag['anchor']): Flag => ({ id, factionId, kind, volume: FlagVolume.Mid, anchor });
    state.factions[1]!.flags.push(flag(1, 1, FlagKind.Attack, cell(3, 0)), flag(3, 1, FlagKind.Guard, 4));
    state.factions[2]!.flags.push(flag(2, 2, FlagKind.Explore, cell(3, 0)));
    for (const [id, flagId] of [[1, 1], [2, 1], [3, 2]] as const) state.units.byId.get(id)!.flagAssignment = flagId;
    return state;
  };

  test("T37.1 a Faction view contains none of another faction's Flags", () => {
    const view = buildFactionView(fixtureRegistry, flagged(), 1);
    expect(view.flags.map((f) => f.id)).toEqual([1, 3]);
    expect(buildFactionView(fixtureRegistry, flagged(), 0).flags).toEqual([]);
    expect(JSON.stringify(view)).not.toContain(FlagKind.Explore);
  });

  test('T37.3 an own Flag shows its kind, its volume and an assigned count equal to the own units assigned to it, and no quota', () => {
    expect(buildFactionView(fixtureRegistry, flagged(), 1).flags).toEqual([
      { id: 1, factionId: 1, kind: FlagKind.Attack, volume: FlagVolume.Mid, anchor: cell(3, 0), assigned: 2 },
      { id: 3, factionId: 1, kind: FlagKind.Guard, volume: FlagVolume.Mid, anchor: 4, assigned: 0 },
    ]);
  });

  test('a Faction view holds a snapshot of its Flags: changing it leaves the state unchanged', () => {
    const state = flagged();
    const view = buildFactionView(fixtureRegistry, state, 1);
    (view.flags[0]!.anchor as { i: number }).i = 0;
    expect(state.factions[1]!.flags[0]!.anchor).toEqual(cell(3, 0));
  });
});
