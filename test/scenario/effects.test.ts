import { describe, expect, test } from 'vitest';
import type { BehaviourResult, Effect } from '../../src/sim/behaviour';
import { type Cell, cell, centerOf } from '../../src/sim/coords';
import { packedCellAt } from '../../src/sim/grid';
import { type Match, createMatch } from '../../src/sim/match';
import type { UnitId } from '../../src/sim/unit';
import type { UnitType } from '../../src/sim/unitType';
import { fixtureType, mover } from '../fixtures/registry';
import { human, level } from '../fixtures/world';

const damage = (target: UnitId, amount: number): Effect => ({ kind: 'damage', target, amount });
const heal = (target: UnitId, amount: number): Effect => ({ kind: 'heal', target, amount });

/** A type whose Behaviour returns `script[tick]` on that Tick, and nothing otherwise. */
const scripted = (id: string, script: Record<number, BehaviourResult>, fields: Partial<UnitType> = {}) =>
  fixtureType(id, { behavior: { update: (_, view) => script[view.tick] ?? {} }, ...fields });

/** A two-player Match on an open 3×3 Grid with one unit per entry, UnitId k + 1 for entry k, at the centre of its Cell. */
const matchOf = (types: UnitType[], units: { typeId: string; factionId: number; at: Cell }[]) =>
  createMatch(
    Object.fromEntries(types.map((t) => [t.id, t])),
    level(['...', '...', '...'], 2, units.map(({ typeId, factionId, at }) => ({ typeId, factionId, position: centerOf(at) }))),
    human(1, 2),
    0,
  );

/** Unit `id`'s health in the Observer view, or undefined once it is gone. */
const healthOf = (match: Match, id: UnitId) => match.observerView().units.find((u) => u.id === id)?.health;

/** Steps `match` `ticks` times: unit `id`'s health after each. */
const healthsOver = (match: Match, ticks: number, id: UnitId) =>
  Array.from({ length: ticks }, () => {
    match.step();
    return healthOf(match, id);
  });

describe('damage and heal', () => {
  test('T49.1 a heal adds its amount, clamped to MaxHealth', () => {
    // The target's max is its own faction's, 120, not the medic's 100.
    const maxHealth = (f: { id: number }) => (f.id === 2 ? 120 : 100);
    const medic = scripted('Medic', { 1: { effects: [damage(2, 30)] }, 2: { effects: [heal(2, 10)] }, 3: { effects: [heal(2, 25)] } }, { maxHealth });
    const match = matchOf([medic, fixtureType('Blocker', { maxHealth })], [
      { typeId: 'Medic', factionId: 1, at: cell(0, 0) },
      { typeId: 'Blocker', factionId: 2, at: cell(2, 2) },
    ]);
    expect(healthOf(match, 2)).toBe(120);
    expect(healthsOver(match, 3, 2)).toEqual([90, 100, 120]);
  });

  /** Unit 3's health after Tick 1, in which units 1 and 2 emit `first` and `second` at it: undefined once it is gone. */
  const afterTwo = (first: Effect[], second: Effect[]) => {
    const match = matchOf(
      [scripted('First', { 1: { effects: first } }), scripted('Second', { 1: { effects: second } }), fixtureType('Blocker')],
      [
        { typeId: 'First', factionId: 1, at: cell(0, 0) },
        { typeId: 'Second', factionId: 2, at: cell(0, 2) },
        { typeId: 'Blocker', factionId: 2, at: cell(2, 2) },
      ],
    );
    match.step();
    return healthOf(match, 3);
  };

  test('T49.2 damage to 0 from a lower emitter id, then a heal from a higher one, in the same tick: the unit survives Deaths', () => {
    expect(afterTwo([damage(3, 150)], [heal(3, 7)])).toBe(7);
  });

  test('T49.2 a heal from a lower emitter id, then damage to 0 from a higher one, in the same tick: the unit dies', () => {
    expect(afterTwo([heal(3, 7)], [damage(3, 150)])).toBeUndefined();
  });

  test('T49.3 damage or heal to a UnitId that died in an earlier tick is dropped and changes nothing', () => {
    // Unit 3, the highest UnitId, dies in Tick 1; in Tick 3 unit 1 aims both kinds at it, or nothing.
    const hashAfter = (late: Effect[]) => {
      const killer = scripted('Killer', { 1: { effects: [damage(3, 150)] }, 3: { effects: late } });
      const match = matchOf([killer, fixtureType('Blocker')], [
        { typeId: 'Killer', factionId: 1, at: cell(0, 0) },
        { typeId: 'Blocker', factionId: 2, at: cell(0, 2) },
        { typeId: 'Blocker', factionId: 2, at: cell(2, 2) },
      ]);
      for (let t = 0; t < 3; t++) match.step();
      expect(match.observerView().units.map((u) => [u.id, u.health])).toEqual([[1, 100], [2, 100]]);
      return match.stateHash();
    };
    expect(hashAfter([damage(3, 5), heal(3, 5)])).toBe(hashAfter([]));
  });

  test.each<[string, Effect, RegExp]>([
    ['damage to an id above the highest assigned', damage(4, 1), /effects\[0\]\.target: expected an assigned UnitId in 1\.\.3, got 4$/],
    ['a heal to an id above the highest assigned', heal(4, 1), /effects\[0\]\.target: expected an assigned UnitId in 1\.\.3, got 4$/],
    ['damage of 0', damage(3, 0), /effects\[0\]\.amount: expected an integer ≥ 1, got 0$/],
    ['a negative heal', heal(3, -1), /effects\[0\]\.amount: expected an integer ≥ 1, got -1$/],
    ['a fractional heal', heal(3, 1.5), /effects\[0\]\.amount: expected an integer ≥ 1, got 1\.5$/],
  ])('T49.3 %s throws, though the highest UnitId has died', (_, late, message) => {
    const killer = scripted('Killer', { 1: { effects: [damage(3, 150)] }, 2: { effects: [late] } });
    const match = matchOf([killer, fixtureType('Blocker')], [
      { typeId: 'Killer', factionId: 1, at: cell(0, 0) },
      { typeId: 'Blocker', factionId: 2, at: cell(0, 2) },
      { typeId: 'Blocker', factionId: 2, at: cell(2, 2) },
    ]);
    match.step();
    expect(healthOf(match, 3)).toBeUndefined();
    expect(() => match.step()).toThrow(message);
  });

  test('T23.1 a hostile Effect from a Neutral emitter is dropped, including one emitted in the same tick its unit converts', () => {
    // Unit 1 (faction 1) hits unit 3 in Tick 1, hits it and converts in Tick 2, then, Neutral, hits and heals it in
    // Tick 3. Unit 2 is Neutral from the start and hits unit 3 every Tick.
    const attacker = scripted('Attacker', {
      1: { effects: [damage(3, 10)] },
      2: { effects: [damage(3, 10)], convertToNeutral: true },
      3: { effects: [damage(3, 10), heal(3, 5)] },
    });
    const brute = fixtureType('Brute', { behavior: { update: () => ({ effects: [damage(3, 20)] }) } });
    const match = matchOf([attacker, brute, fixtureType('Blocker')], [
      { typeId: 'Attacker', factionId: 1, at: cell(0, 0) },
      { typeId: 'Brute', factionId: 0, at: cell(0, 2) },
      { typeId: 'Blocker', factionId: 2, at: cell(2, 2) },
    ]);
    expect(healthsOver(match, 3, 3)).toEqual([90, 90, 95]);
    expect(match.observerView().units[0]!.factionId).toBe(0);
  });

  test.each([
    ['Neutral from the start', 0, {}],
    ['converting in the same Tick', 2, { convertToNeutral: true as const }],
  ])("T49.4 a Neutral emitter's heal, Spawn and terrain Effects apply: one %s", (_, factionId, converts) => {
    // Unit 1 hits unit 3 in Tick 1; in Tick 2 unit 2 heals it, spawns a Blocker at Cell (1, 0) and raises Cell (2, 0).
    const hitter = scripted('Hitter', { 1: { effects: [damage(3, 30)] } });
    const effects: Effect[] = [heal(3, 10), { kind: 'spawn', typeId: 'Blocker', position: centerOf(cell(1, 0)) }, { kind: 'terrain', cell: cell(2, 0), height: 1 }];
    const medic = scripted('Medic', { 2: { effects, ...converts } });
    const match = matchOf([hitter, medic, fixtureType('Blocker')], [
      { typeId: 'Hitter', factionId: 1, at: cell(0, 0) },
      { typeId: 'Medic', factionId, at: cell(0, 2) },
      { typeId: 'Blocker', factionId: 1, at: cell(2, 2) },
    ]);
    match.step();
    match.step();
    const { units, grid } = match.observerView();
    expect(units.map((u) => [u.id, u.factionId, u.health])).toEqual([[1, 1, 100], [2, 0, 100], [3, 1, 80], [4, 0, 100]]);
    expect(packedCellAt(grid, cell(2, 0)).height).toBe(1);
  });

  test('a unit brought to 0 earlier in the Effects phase still deals its damage: two units kill each other', () => {
    const duelist = (id: string, target: UnitId) => scripted(id, { 1: { effects: [damage(target, 150)] } });
    const match = matchOf([duelist('First', 2), duelist('Second', 1)], [
      { typeId: 'First', factionId: 1, at: cell(0, 0) },
      { typeId: 'Second', factionId: 2, at: cell(2, 2) },
    ]);
    match.step();
    expect(match.observerView().units).toEqual([]);
    expect(match.observerView().deaths.map((u) => u.id)).toEqual([1, 2]);
  });

  test("one emitter's Effects resolve in index order", () => {
    expect(afterTwo([damage(3, 150), heal(3, 7)], [])).toBe(7);
    expect(afterTwo([heal(3, 7), damage(3, 150)], [])).toBeUndefined();
  });
});

describe('Movement', () => {
  test('T49.5 Movement never changes health, including a step rejected against a hostile unit', () => {
    // A corridor along X: a faction-1 mover heads for its far end, through a faction-2 blocker.
    const registry = { Mover: fixtureType('Mover', { behavior: mover(cell(5, 0)) }), Blocker: fixtureType('Blocker') };
    const units = [
      { typeId: 'Mover', factionId: 1, position: centerOf(cell(0, 0)) },
      { typeId: 'Blocker', factionId: 2, position: centerOf(cell(3, 0)) },
    ];
    const match = createMatch(registry, level(['.', '.', '.', '.', '.', '.'], 2, units), human(1, 2), 0);
    let rejected = 0;
    for (let t = 1; t <= 40; t++) {
      match.step();
      const [m, b] = match.observerView().units;
      expect([m!.health, b!.health], `Tick ${t}`).toEqual([100, 100]);
      if (m!.blockedTicks > 0) rejected++;
    }
    expect(rejected).toBeGreaterThan(0);
  });
});

describe('Deaths', () => {
  test("T30.5 a Faction view's deaths lists a unit killed in a cell in the faction's end-of-tick Visible set, and leaves out one killed outside it", () => {
    // Unit 3 (faction 2), seeing 1 cell, kills unit 1 beside it and unit 2 out of its sight in Tick 1, and keeps the
    // UnitIds in its Behaviour view's deaths.
    const watcher = fixtureType('Watcher', {
      sightRange: () => 1,
      initialState: () => ({ seen: [] }),
      behavior: {
        update: (_, view) => ({
          state: { seen: view.deaths.map((u) => u.id) },
          ...(view.tick === 1 ? { effects: [damage(1, 100), damage(2, 100)] } : {}),
        }),
      },
    });
    const match = matchOf([watcher, fixtureType('Victim')], [
      { typeId: 'Victim', factionId: 1, at: cell(1, 0) },
      { typeId: 'Victim', factionId: 1, at: cell(2, 2) },
      { typeId: 'Watcher', factionId: 2, at: cell(0, 0) },
    ]);
    const [first, second] = match.observerView().units.map(({ id, typeId, factionId, position, heading, speed, maxHealth }) => ({
      id,
      typeId,
      factionId,
      position,
      heading,
      speed,
      health: 0,
      maxHealth,
    }));
    match.step();
    expect(match.factionView(2).deaths).toEqual([first]);
    // Faction 1 lost every unit, so its end-of-Tick Visible set is empty; Neutral has none.
    expect(match.factionView(1).deaths).toEqual([]);
    expect(match.factionView(0).deaths).toEqual([]);
    // The Observer view lists every death.
    expect(match.observerView().deaths).toEqual([first, second]);
    // Tick 2's Behaviour view still lists Tick 1's deaths; its end lists none.
    match.step();
    expect(match.observerView().units[0]!.state).toEqual({ seen: [1] });
    expect(match.factionView(2).deaths).toEqual([]);
    expect(match.observerView().deaths).toEqual([]);
  });
});

describe('Conversion to Neutral', () => {
  /** Max health 100, or `neutralMax` while Neutral. */
  const maxUnlessNeutral = (neutralMax: number) => (f: { id: number }) => (f.id === 0 ? neutralMax : 100);
  const turncoat = (id: string, neutralMax: number) =>
    scripted(id, { 1: { convertToNeutral: true } }, { maxHealth: maxUnlessNeutral(neutralMax) });

  test("a Conversion at commit clamps health to Neutral's max before Effects, never raises it, and keeps the UnitId", () => {
    // Unit 3 hits unit 1 in the Tick both turncoats convert.
    const hitter = scripted('Hitter', { 1: { effects: [damage(1, 30)] } });
    const match = matchOf([turncoat('Shrinker', 60), turncoat('Grower', 150), hitter], [
      { typeId: 'Shrinker', factionId: 1, at: cell(0, 0) },
      { typeId: 'Grower', factionId: 2, at: cell(0, 2) },
      { typeId: 'Hitter', factionId: 2, at: cell(2, 2) },
    ]);
    match.step();
    const units = match.observerView().units.map(({ id, factionId, health, maxHealth }) => ({ id, factionId, health, maxHealth }));
    expect(units).toEqual([
      { id: 1, factionId: 0, health: 30, maxHealth: 60 },
      { id: 2, factionId: 0, health: 100, maxHealth: 150 },
      { id: 3, factionId: 2, health: 100, maxHealth: 100 },
    ]);
  });

  test('T42.5 a Conversion leaves traits unchanged', () => {
    const match = matchOf([turncoat('Turncoat', 100)], [{ typeId: 'Turncoat', factionId: 1, at: cell(1, 1) }]);
    const { traits } = match.observerView().units[0]!;
    match.step();
    expect(match.observerView().units[0]).toMatchObject({ id: 1, factionId: 0, traits });
  });
});
