import { describe, expect, test } from 'vitest';
import { BASELINE_TECH } from '../../src/sim/faction';
import { height, packGrid } from '../../src/sim/grid';
import { loadLevel } from '../../src/sim/level';
import { position } from '../../src/sim/coords';
import { createMatch } from '../../src/sim/match';
import { FixtureUnitTypeId, fixtureRegistry, fixtureType } from '../fixtures/registry';
import { level, levelJson } from '../fixtures/world';

const blocker = (x: number, z: number) => ({ typeId: FixtureUnitTypeId.Blocker, factionId: 0, position: { x, z } });

describe('Match skeleton', () => {
  test('a Match starts at Tick 0, steps Tick by Tick and shows its Grid in the Observer view', () => {
    const lvl = level(['.#', '..', '#.']);
    const match = createMatch(fixtureRegistry, lvl, { factions: [] }, 7);
    expect(match.observerView()).toEqual({ tick: 0, grid: packGrid(lvl.grid), units: [], deaths: [], flags: [], outcome: null });
    expect(match.step()).toBe(1);
    expect(match.step()).toBe(2);
    expect(match.observerView()).toEqual({ tick: 2, grid: packGrid(lvl.grid), units: [], deaths: [], flags: [], outcome: null });
  });

  test('the Observer view is a snapshot: changing it leaves the Match unchanged', () => {
    const lvl = level(['..']);
    const match = createMatch(fixtureRegistry, lvl, { factions: [] }, 7);
    const view = match.observerView();
    view.grid.heights[0] = 1;
    expect(match.observerView().grid.heights[0]).toBe(0);
  });

  test('the Observer view is a snapshot of the units too', () => {
    const match = createMatch(fixtureRegistry, level(['.'], 0, [blocker(500, 500)]), { factions: [] }, 7);
    const view = match.observerView();
    const before = structuredClone(view.units);
    (view.units[0] as { health: number }).health = 0;
    (view.units[0]!.state as Record<string, unknown>).x = 1;
    expect(match.observerView().units).toEqual(before);
  });

  test('the Match owns its Grid: changing the Level afterwards leaves the Match unchanged', () => {
    const lvl = level(['..']);
    const match = createMatch(fixtureRegistry, lvl, { factions: [] }, 7);
    lvl.grid.cells[0]![0]!.height = height(1);
    expect(match.observerView().grid.heights[0]).toBe(0);
  });

  test('T46.5 a level with playerFactions 0 loads with a config that binds no factions, and steps', () => {
    const match = createMatch(fixtureRegistry, level(['.'], 0), { factions: [] }, 0);
    expect(match.step()).toBe(1);
  });

  test('T24.2 a Match whose config has no colours loads and runs', () => {
    const factions = [1, 2].map((id) => ({ id, player: { ai: 'Idle' } }));
    const match = createMatch(fixtureRegistry, level(['..'], 2), { factions }, 0);
    expect(match.step()).toBe(1);
    expect(match.observerView().tick).toBe(1);
  });

  test('a Faction view names its faction and the current Tick, for Neutral and each player faction', () => {
    const factions = [1, 2].map((id) => ({ id, player: { ai: 'Idle' } }));
    const match = createMatch(fixtureRegistry, level(['..'], 2), { factions }, 0);
    match.step();
    // Neutral alone starts with the whole Grid explored; with no units, nobody sees anything.
    const view = (factionId: number, explored: number) => ({
      tick: 1,
      factionId,
      bounds: { width: 1, depth: 2 },
      memory: { heights: new Uint8Array([0, 0]), explored: new Uint8Array([explored, explored]) },
      visible: new Uint8Array([0, 0]),
      ownUnits: [],
      visibleOthers: [],
      deaths: [],
      tech: BASELINE_TECH,
      doctrine: Object.fromEntries(Object.keys(fixtureRegistry).map((typeId) => [typeId, {}])),
      flags: [],
      outcome: null,
    });
    expect([0, 1, 2].map((id) => match.factionView(id))).toEqual([view(0, 1), view(1, 0), view(2, 0)]);
  });

  test('a Faction view of a faction the Level does not have throws', () => {
    const match = createMatch(fixtureRegistry, level(['.'], 1), { factions: [{ id: 1, player: 'human' }] }, 0);
    for (const id of [-1, 2, 0.5]) expect(() => match.factionView(id)).toThrow(/no faction/);
  });

  describe('state hash', () => {
    const hashesOf = (rows: string[], seed: number, ticks: number) => {
      const match = createMatch(fixtureRegistry, level(rows), { factions: [] }, seed);
      const hashes = [match.stateHash()];
      for (let t = 0; t < ticks; t++) {
        match.step();
        hashes.push(match.stateHash());
      }
      return hashes;
    };

    test('is a uint32 taken at every Tick, equal for equal runs', () => {
      const hashes = hashesOf(['.#', '..'], 42, 3);
      for (const h of hashes) expect(h >>> 0).toBe(h);
      expect(hashesOf(['.#', '..'], 42, 3)).toEqual(hashes);
    });

    test('changes with the Tick, the seed and the Grid', () => {
      const base = hashesOf(['.#', '..'], 42, 1);
      expect(base[1]).not.toBe(base[0]);
      expect(hashesOf(['.#', '..'], 43, 0)[0]).not.toBe(base[0]);
      expect(hashesOf(['..', '.#'], 42, 0)[0]).not.toBe(base[0]);
      expect(hashesOf(['.#.', '...'], 42, 0)[0]).not.toBe(base[0]);
    });

    describe('covers units and faction state', () => {
      const hashOf = (units: unknown[], startingState: unknown[] = [], registry = fixtureRegistry) =>
        createMatch(registry, loadLevel({ ...levelJson(['..', '..'], 0, units), startingState }), { factions: [] }, 42).stateHash();
      const base = hashOf([blocker(500, 500)]);

      test('a placed unit, its position, its heading and its type change it', () => {
        expect(hashOf([])).not.toBe(base);
        expect(hashOf([blocker(501, 500)])).not.toBe(base);
        expect(hashOf([{ ...blocker(500, 500), heading: 1 }])).not.toBe(base);
        expect(hashOf([blocker(500, 500), blocker(1500, 1500)])).not.toBe(base);
        const other = { ...fixtureRegistry, Other: fixtureType('Other') };
        expect(hashOf([{ ...blocker(500, 500), typeId: 'Other' }], [], other)).not.toBe(base);
      });

      test("a unit's health and state change it", () => {
        const hashWith = (fields: Parameters<typeof fixtureType>[1]) =>
          hashOf([blocker(500, 500)], [], { ...fixtureRegistry, [FixtureUnitTypeId.Blocker]: fixtureType(FixtureUnitTypeId.Blocker, fields) });
        expect(hashWith({})).toBe(base);
        expect(hashWith({ maxHealth: () => 99 })).not.toBe(base);
        expect(hashWith({ initialState: () => ({ ammo: 3 }) })).not.toBe(hashWith({ initialState: () => ({ ammo: 4 }) }));
      });

      test("the last Tick's deaths change it", () => {
        // Unit 1 kills unit 2 in Tick 1: after it, the Matches differ only in the dead unit's Heading.
        const killer = fixtureType('Killer', { behavior: { update: (_, view) => (view.tick === 1 ? { effects: [{ kind: 'damage', target: 2, amount: 100 }] } : {}) } });
        const run = (heading: number) => {
          const units = [{ ...blocker(500, 500), typeId: 'Killer', factionId: 1 }, { ...blocker(1500, 1500), heading }];
          const match = createMatch({ ...fixtureRegistry, Killer: killer }, level(['..', '..'], 1, units), { factions: [{ id: 1, player: 'human' }] }, 42);
          match.step();
          const afterDeath = match.stateHash();
          match.step();
          return [afterDeath, match.stateHash()];
        };
        const [a, b] = [run(0), run(1)];
        expect(a[0]).not.toBe(b[0]);
        expect(a[1]).toBe(b[1]);
      });

      test('the highest UnitId ever assigned changes it, as it names the next spawned unit', () => {
        // With `kills`, unit 1 kills unit 2 in Tick 1. After Tick 2 the Matches differ only in that UnitId 2 was assigned.
        const run = (kills: boolean) => {
          const queen = fixtureType('Queen', {
            behavior: {
              update: (_, view) =>
                view.tick === 1 && kills
                  ? { effects: [{ kind: 'damage', target: 2, amount: 100 }] }
                  : view.tick === 3 ? { effects: [{ kind: 'spawn', typeId: FixtureUnitTypeId.Blocker, position: position(1500, 500) }] } : {},
            },
          });
          const units = [{ ...blocker(500, 500), typeId: 'Queen', factionId: 1 }, ...(kills ? [blocker(1500, 1500)] : [])];
          const match = createMatch({ ...fixtureRegistry, Queen: queen }, level(['..', '..'], 1, units), { factions: [{ id: 1, player: 'human' }] }, 42);
          match.step();
          match.step();
          const hash = match.stateHash();
          match.step();
          return { hash, ids: match.observerView().units.map((u) => u.id) };
        };
        const [killed, control] = [run(true), run(false)];
        expect(killed.hash).not.toBe(control.hash);
        expect([killed.ids, control.ids]).toEqual([[1, 3], [1, 2]]);
      });

      test('starting Tech state and Doctrine change it, and key order in them does not', () => {
        expect(hashOf([blocker(500, 500)], [{ factionId: 0, tech: { a: 1 } }])).not.toBe(base);
        const doctrined = { ...fixtureRegistry, Mover: fixtureType('Mover', { defaultDoctrine: () => ({ a: 0 }) }) };
        const doctrineBase = hashOf([blocker(500, 500)], [], doctrined);
        expect(doctrineBase).not.toBe(base);
        expect(hashOf([blocker(500, 500)], [{ factionId: 0, doctrine: { Mover: { a: 1 } } }], doctrined)).not.toBe(doctrineBase);
        expect(hashOf([], [{ factionId: 0, tech: { a: 1, b: [2, { c: 3, d: 4 }] } }])).toBe(
          hashOf([], [{ factionId: 0, tech: { b: [2, { d: 4, c: 3 }], a: 1 } }]),
        );
      });
    });
  });

  test('the seed must be a uint32', () => {
    for (const seed of [-1, 2 ** 32, 1.5, NaN]) {
      expect(() => createMatch(fixtureRegistry, level(['.']), { factions: [] }, seed)).toThrow(/seed/);
    }
    expect(createMatch(fixtureRegistry, level(['.']), { factions: [] }, 2 ** 32 - 1).step()).toBe(1);
  });
});
