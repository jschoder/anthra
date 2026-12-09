import { describe, expect, test } from 'vitest';
import type { BehaviourResult, Effect } from '../../src/sim/behaviour';
import { type Cell, type Position, cell, cellOf, centerOf, position } from '../../src/sim/coords';
import { FlagKind, FlagVolume } from '../../src/sim/flags';
import { type Match, createMatch } from '../../src/sim/match';
import { decel } from '../../src/sim/movement';
import { TRAIT_MAX, TRAIT_NAMES, type TraitRanges, type Traits } from '../../src/sim/traits';
import { MoveOutcome, type UnitId } from '../../src/sim/unit';
import type { UnitType } from '../../src/sim/unitType';
import { ticksToOutcome } from '../fixtures/movement';
import { fixtureType, mover } from '../fixtures/registry';
import { human, level } from '../fixtures/world';

const spawn = (typeId: string, at: Position, extra: { heading?: number; traits?: Traits } = {}): Effect => ({ kind: 'spawn', typeId, position: at, ...extra });
const damage = (target: UnitId, amount: number): Effect => ({ kind: 'damage', target, amount });

/** A type whose Behaviour returns `script[tick]` on that Tick, and nothing otherwise. */
const scripted = (id: string, script: Record<number, BehaviourResult>, fields: Partial<UnitType> = {}) =>
  fixtureType(id, { behavior: { update: (_, view) => script[view.tick] ?? {} }, ...fields });

/** A two-player Match on `rows` with one unit per entry, UnitId k + 1 for entry k, at the centre of its Cell. */
const matchOf = (types: UnitType[], units: { typeId: string; factionId: number; at: Cell }[], rows = ['....', '....', '....', '....'], seed = 0) =>
  createMatch(
    Object.fromEntries(types.map((t) => [t.id, t])),
    level(rows, 2, units.map(({ typeId, factionId, at }) => ({ typeId, factionId, position: centerOf(at) }))),
    human(1, 2),
    seed,
  );

const unitsOf = (match: Match) => match.observerView().units;

const ranges = { courage: { min: 100, max: 140 }, sociability: { min: 0, max: 1000 }, loyalty: { min: 7, max: 7 }, charisma: { min: 990, max: 1000 } };

/** The egg type: radius 200, max health 30, a two-field UnitState and narrow trait ranges. */
const egg = () => fixtureType('Egg', { maxHealth: () => 30, initialState: () => ({ age: 0, tag: 'new' }), traitRanges: ranges, collisionRadius: 200 });

describe('Spawn', () => {
  test("T35.7 a Spawn Effect creates a unit of the emitter's faction at the exact position, with a fresh highest UnitId, full health, initialState(), rolled traits, no moveIntent and no flagAssignment", () => {
    // Unit 3, the highest UnitId, dies in Tick 1; in Tick 2 unit 1 (faction 2) spawns an Egg at an off-centre point.
    const at = position(2345, 3210);
    const queen = scripted('Queen', { 1: { effects: [damage(3, 100)] }, 2: { effects: [spawn('Egg', at)] } });
    const match = matchOf([queen, egg(), fixtureType('Blocker')], [
      { typeId: 'Queen', factionId: 2, at: cell(0, 0) },
      { typeId: 'Blocker', factionId: 1, at: cell(0, 3) },
      { typeId: 'Blocker', factionId: 1, at: cell(3, 0) },
    ], undefined, 5);
    match.step();
    match.step();
    const spawned = unitsOf(match).at(-1)!;
    expect(unitsOf(match).map((u) => u.id)).toEqual([1, 2, 4]);
    // Unit 4's traits are rolled as a Level-placed unit 4 of the type would get them under the same seed.
    const placed = createMatch(
      { Egg: egg() },
      level(['....', '....', '....', '....'], 0, [0, 1, 2, 3].map((j) => ({ typeId: 'Egg', factionId: 0, position: centerOf(cell(3, j)) }))),
      human(),
      5,
    );
    expect(spawned).toEqual({
      id: 4,
      typeId: 'Egg',
      factionId: 2,
      position: at,
      health: 30,
      maxHealth: 30,
      heading: 0,
      traits: unitsOf(placed)[3]!.traits,
      flagAssignment: null,
      state: { age: 0, tag: 'new' },
      moveIntent: null,
      moveOutcome: null,
      speed: 0,
      blockedTicks: 0,
      path: [],
      repathPending: false,
    });
  });

  test('T35.7 a Spawn Effect with traits and heading gives the unit exactly those, outside its type’s ranges too', () => {
    const traits = { courage: 0, sociability: 1000, loyalty: 8, charisma: 3 };
    const match = matchOf([scripted('Queen', { 1: { effects: [spawn('Egg', centerOf(cell(2, 2)), { heading: 3000, traits })] } }), egg()], [
      { typeId: 'Queen', factionId: 1, at: cell(0, 0) },
    ]);
    match.step();
    expect(unitsOf(match)[1]).toMatchObject({ id: 2, typeId: 'Egg', factionId: 1, heading: 3000, traits });
  });

  test("a unit converting in the Tick it spawns spawns for Neutral, its faction after commit", () => {
    const turncoat = scripted('Turncoat', { 1: { convertToNeutral: true, effects: [spawn('Egg', centerOf(cell(2, 2)))] } });
    const match = matchOf([turncoat, egg()], [{ typeId: 'Turncoat', factionId: 1, at: cell(0, 0) }]);
    match.step();
    expect(unitsOf(match).map((u) => [u.id, u.factionId])).toEqual([[1, 0], [2, 0]]);
  });

  test('T22.7 two spawns contesting the same space: the lower emitter id wins; an Effect whose target is gone is dropped, and damage adds up', () => {
    // Units 1 and 2 both spawn into Cell (2, 2), 100 apart; unit 1 also kills unit 3, and in Tick 2 both hit unit 3,
    // now gone, and unit 4, now spawned.
    const queen = (id: string, x: number) =>
      scripted(id, {
        1: { effects: [...(id === 'First' ? [damage(3, 100)] : []), spawn('Egg', position(x, 2500))] },
        2: { effects: [damage(3, 5), damage(4, 7)] },
      });
    const match = matchOf([queen('First', 2500), queen('Second', 2600), egg(), fixtureType('Blocker')], [
      { typeId: 'Second', factionId: 2, at: cell(0, 3) },
      { typeId: 'First', factionId: 1, at: cell(0, 0) },
      { typeId: 'Blocker', factionId: 2, at: cell(3, 0) },
    ]);
    match.step();
    expect(unitsOf(match).map((u) => [u.id, u.factionId, u.position.x])).toEqual([[1, 2, 500], [2, 1, 500], [4, 2, 2600]]);
    match.step();
    expect(unitsOf(match).map((u) => [u.id, u.health])).toEqual([[1, 100], [2, 100], [4, 30 - 14]]);
  });

  describe('T35.6 a refused Spawn Effect leaves the Match state unchanged', () => {
    /** The state hash after Tick 1, in which unit 1 emits `effects`, beside a Blocker in Cell (1, 1) and a wall in Cell (3, 3). */
    const hashAfter = (effects: Effect[]) => {
      const match = matchOf(
        [scripted('Queen', { 1: { effects } }), egg(), fixtureType('Blocker')],
        [{ typeId: 'Queen', factionId: 1, at: cell(0, 0) }, { typeId: 'Blocker', factionId: 2, at: cell(1, 1) }],
        ['....', '....', '....', '...#'],
      );
      match.step();
      return match.stateHash();
    };
    const control = hashAfter([]);

    test.each<[string, Position]>([
      ['overlapping a unit', position(1500 + 449, 1500)],
      ['overlapping the emitter', position(500, 500 + 449)],
      ['penetrating a Blocking cell', position(3500, 3000 - 199)],
      ['penetrating the off-map edge', position(4000 - 199, 500)],
      ['wholly off the map', position(-5000, 500)],
    ])('%s', (_, at) => {
      expect(hashAfter([spawn('Egg', at)])).toBe(control);
    });

    // The Egg's radius is 200 and the Blocker's 250; the wall's face is at z = 3000.
    test.each<[string, Position]>([
      ['touching a unit', position(1500 + 450, 1500)],
      ['touching a Blocking cell', position(3500, 3000 - 200)],
    ])('while one only %s spawns', (_, at) => {
      expect(hashAfter([spawn('Egg', at)])).not.toBe(control);
    });
  });
});

describe('Morph', () => {
  test('T35.1 a morph keeps UnitId, faction, position, heading, flagAssignment, moveIntent, traits and the Flag anchored to the unit, sets typeId and replaces state', () => {
    // On a 7×2 Grid, unit 1 (a Larva) heads for (6, 0) from Tick 1 and, if `morphs`, morphs into an Adult in Tick 2.
    // Flag 1, a Guard on unit 1, takes unit 2; Flag 2 takes unit 1. Both types move alike, so the run without the morph
    // shows where unit 1 would be.
    const after = (morphs: boolean) => {
      const accepts = { considerFlag: (unit: { flagAssignment: number | null }) => unit.flagAssignment === null };
      const larva = fixtureType('Larva', {
        sightRange: () => 6,
        initialState: () => ({ hunger: 5, shell: 'soft' }),
        behavior: {
          ...accepts,
          update: (_, view) =>
            view.tick === 1
              ? { moveIntent: { target: cell(6, 0), style: { fogCost: 1, dangerCost: 0, crowdCost: 0 } }, state: { hunger: 42, shell: 'hard' } }
              : view.tick === 2 && morphs ? { morph: 'Adult' } : {},
        },
      });
      const adult = fixtureType('Adult', { sightRange: () => 6, initialState: () => ({ hunger: 0, wings: 2 }) });
      const guard = fixtureType('Guard', { sightRange: () => 6, behavior: { ...accepts, update: () => ({}) } });
      const match = createMatch(
        { Larva: larva, Adult: adult, Guard: guard },
        level(Array(7).fill('..'), 1, [
          { typeId: 'Larva', factionId: 1, position: centerOf(cell(0, 0)) },
          { typeId: 'Guard', factionId: 1, position: centerOf(cell(0, 1)) },
        ]),
        human(1),
        0,
      );
      const anchor = cell(6, 0);
      match.step(new Map([[1, [{ kind: 'placeFlag', flagKind: FlagKind.Guard, volume: FlagVolume.Low, anchor: 1 }, { kind: 'placeFlag', flagKind: FlagKind.Attack, volume: FlagVolume.Low, anchor }]]]));
      match.step();
      return match.observerView();
    };
    const [morphed, control] = [after(true), after(false)];
    expect(control.units.map((u) => [u.id, u.flagAssignment])).toEqual([[1, 2], [2, 1]]);
    expect(control.units[0]!.speed).toBeGreaterThan(0);
    expect(morphed.units).toEqual([{ ...control.units[0], typeId: 'Adult', state: { hunger: 42, wings: 2 } }, control.units[1]]);
    expect(morphed.flags).toEqual(control.flags);
  });

  test("T42.4 a morph copies the shared top-level UnitState field's value, takes every other field from the new initialState(), and keeps traits outside the new type's ranges", () => {
    const only = (value: number) => Object.fromEntries(TRAIT_NAMES.map((name) => [name, { min: value, max: value }])) as TraitRanges;
    const larva = scripted('Larva', { 1: { state: { mood: [3, { angry: true }], shell: 'hard' } }, 2: { morph: 'Adult' } }, {
      initialState: () => ({ mood: [0, { angry: false }], shell: 'soft' }),
      traitRanges: only(0),
    });
    const adult = fixtureType('Adult', { initialState: () => ({ wings: 2, mood: [0, { angry: false }] }), traitRanges: only(TRAIT_MAX) });
    const match = matchOf([larva, adult], [{ typeId: 'Larva', factionId: 1, at: cell(1, 1) }]);
    match.step();
    match.step();
    const { typeId, state, traits } = unitsOf(match)[0]!;
    expect([typeId, state, traits]).toEqual(['Adult', { wings: 2, mood: [3, { angry: true }] }, { courage: 0, sociability: 0, loyalty: 0, charisma: 0 }]);
  });

  test('T35.2 a morph clamps health to the new maxHealth and never raises it', () => {
    // Unit 3 hits unit 2 down to 30 in Tick 1; in Tick 2 units 1 and 2 morph into a type with max 60 and 200.
    const morpher = (into: string) => scripted(`Into${into}`, { 2: { morph: into } });
    const match = matchOf(
      [morpher('Small'), morpher('Big'), fixtureType('Small', { maxHealth: () => 60 }), fixtureType('Big', { maxHealth: () => 200 }), scripted('Hitter', { 1: { effects: [damage(2, 70)] } })],
      [{ typeId: 'IntoSmall', factionId: 1, at: cell(0, 0) }, { typeId: 'IntoBig', factionId: 1, at: cell(0, 3) }, { typeId: 'Hitter', factionId: 2, at: cell(3, 3) }],
    );
    match.step();
    match.step();
    expect(unitsOf(match).map((u) => [u.typeId, u.health, u.maxHealth])).toEqual([['Small', 60, 60], ['Big', 30, 200], ['Hitter', 100, 100]]);
  });

  test('T35.2 a morph clamps speed to the new maxSpeed', () => {
    // Unit 1 speeds up toward the end of a 9-cell corridor, then morphs in Tick 6 into a type with max speed 10.
    const style = { fogCost: 1, dangerCost: 0, crowdCost: 0 };
    const runner = scripted('Runner', { 1: { moveIntent: { target: cell(8, 0), style } }, 6: { morph: 'Crawler' } });
    const match = createMatch({ Runner: runner, Crawler: fixtureType('Crawler', { maxSpeed: () => 10 }) }, level(Array(9).fill('.'), 1, [{ typeId: 'Runner', factionId: 1, position: centerOf(cell(0, 0)) }]), human(1), 0);
    for (let t = 1; t <= 5; t++) match.step();
    expect(unitsOf(match)[0]!.speed).toBeGreaterThan(10 + decel(20));
    match.step();
    expect(unitsOf(match)[0]).toMatchObject({ typeId: 'Crawler' });
    expect(unitsOf(match)[0]!.speed).toBeLessThanOrEqual(10);
  });

  test("T35.2 a morph sets repathPending, so that Tick's Pathing re-plans the unchanged intent with the new collisionRadius", () => {
    // Cell (2, 0) is a wall. From (0, 0) to (2, 1), the line between the Cells' centres passes ~224 sub-units from its
    // corner (2000, 1000): clear for radius 100, not for 250. Neither type moves, so the unit stays in (0, 0).
    const rows = ['..', '..', '#.'];
    const intent = { moveIntent: { target: cell(2, 1), style: { fogCost: 1, dangerCost: 0, crowdCost: 0 } } };
    const still = { sightRange: () => 3, maxSpeed: () => 0 };
    const types = [
      scripted('Thin', { 1: intent, 2: { morph: 'Wide' } }, { ...still, collisionRadius: 100 }),
      scripted('Wide', { 1: intent }, { ...still, collisionRadius: 250 }),
    ];
    const pathAfter = (typeId: string, ticks: number) => {
      const match = matchOf(types, [{ typeId, factionId: 1, at: cell(0, 0) }], rows);
      for (let t = 0; t < ticks; t++) match.step();
      return unitsOf(match)[0]!.path;
    };
    expect(pathAfter('Thin', 1)).toEqual([cell(2, 1)]);
    expect(pathAfter('Wide', 1)).toEqual([cell(1, 1), cell(2, 1)]);
    expect(pathAfter('Thin', 2)).toEqual(pathAfter('Wide', 1));
  });

  test('T35.8 a unit at health 0 that morphs is still removed at Deaths', () => {
    // Unit 1 kills unit 2 in the Effects phase, before unit 2's slot, where it morphs into a type with max 200.
    const match = matchOf(
      [scripted('Killer', { 1: { effects: [damage(2, 100)] } }), scripted('Larva', { 1: { morph: 'Big' } }), fixtureType('Big', { maxHealth: () => 200 })],
      [{ typeId: 'Killer', factionId: 2, at: cell(0, 0) }, { typeId: 'Larva', factionId: 1, at: cell(3, 3) }],
    );
    match.step();
    expect(unitsOf(match).map((u) => u.id)).toEqual([1]);
    expect(match.observerView().deaths).toMatchObject([{ id: 2, typeId: 'Big', health: 0, maxHealth: 200 }]);
  });

  test("T35.9 a Conversion and a morph in the same Tick: health is clamped to the new type's maxHealth under the new faction", () => {
    const larva = scripted('Larva', { 1: { convertToNeutral: true, morph: 'Adult' } });
    const adult = fixtureType('Adult', { maxHealth: (f) => (f.id === 0 ? 40 : 200) });
    const match = matchOf([larva, adult], [{ typeId: 'Larva', factionId: 1, at: cell(1, 1) }]);
    match.step();
    expect(unitsOf(match).map((u) => [u.typeId, u.factionId, u.health, u.maxHealth])).toEqual([['Adult', 0, 40, 40]]);
  });

  test('T35.3 a morph blocked by a unit is refused, leaving the unit unchanged, and succeeds on the first Tick it is asked for after the space clears', () => {
    // Unit 1 (radius 100) asks every Tick to morph into radius 450, which unit 2, 650 away, blocks until it has walked
    // 50 further along the corridor.
    const larva = fixtureType('Larva', { collisionRadius: 100, behavior: { update: () => ({ morph: 'Big' }) } });
    const match = createMatch(
      { Larva: larva, Big: fixtureType('Big', { collisionRadius: 450 }), Walker: fixtureType('Walker', { behavior: mover(cell(5, 0)) }) },
      level(Array(6).fill('.'), 1, [
        { typeId: 'Larva', factionId: 1, position: { x: 500, z: 500 } },
        { typeId: 'Walker', factionId: 1, position: { x: 1150, z: 500 } },
      ]),
      human(1),
      0,
    );
    const clear = () => unitsOf(match)[1]!.position.x - 500 >= 450 + 250;
    let refused = 0;
    for (let t = 1; unitsOf(match)[0]!.typeId === 'Larva'; t++) {
      expect(t, 'Ticks to morph').toBeLessThan(20);
      const [before, clearBefore] = [unitsOf(match)[0], clear()];
      match.step();
      const after = unitsOf(match)[0];
      if (clearBefore) {
        expect(after, `Tick ${t}`).toMatchObject({ typeId: 'Big' });
      } else {
        expect(after, `Tick ${t}`).toEqual(before);
        refused++;
      }
    }
    expect(refused).toBeGreaterThan(0);
  });

  test('T35.4 a morph blocked only by a wall succeeds after the unit arrives at its own cell centre through a fitRadius intent', () => {
    // Unit 1 (radius 100) stands 150 from the wall in Cell (1, 1): radius 400 fits only 400 or more from both the wall
    // and the map edge, around its Cell's centre. It asks for the morph and that intent, then again once Arrived.
    const style = { fogCost: 1, dangerCost: 0, crowdCost: 0 };
    const larva = fixtureType('Larva', {
      collisionRadius: 100,
      behavior: {
        update: (unit) =>
          unit.moveOutcome === MoveOutcome.Arrived
            ? { morph: 'Big' }
            : unit.moveIntent === null
              ? { morph: 'Big', moveIntent: { target: cellOf(unit.position), style, fitRadius: 400 } }
              : {},
      },
    });
    const match = createMatch(
      { Larva: larva, Big: fixtureType('Big', { collisionRadius: 400 }) },
      level(['...', '.#.', '...'], 1, [{ typeId: 'Larva', factionId: 1, position: { x: 850, z: 1500 } }]),
      human(1),
      0,
    );
    match.step();
    expect(unitsOf(match)[0]).toMatchObject({ typeId: 'Larva', moveOutcome: null });
    expect(ticksToOutcome(match, 100)).not.toBeNull();
    expect(unitsOf(match)[0]).toMatchObject({ typeId: 'Larva', moveOutcome: MoveOutcome.Arrived });
    match.step();
    const { typeId, position: at } = unitsOf(match)[0]!;
    expect(typeId).toBe('Big');
    expect(Math.abs(at.x - 500)).toBeLessThanOrEqual(100);
  });

  describe('T35.5 a spawn and a morph contesting the same space: the lower emitter id wins, and the other is refused', () => {
    // The Morpher, at (1500, 1500), grows from radius 100 to 400; the Spawner's Egg (radius 200) at (1500, 2000)
    // overlaps the grown Morpher but not the small one.
    const home: Record<string, Cell> = { Morpher: cell(1, 1), Spawner: cell(3, 3) };
    const contest = (first: string, second: string) => {
      const morpher = scripted('Morpher', { 1: { morph: 'Grown' } }, { collisionRadius: 100 });
      const spawner = scripted('Spawner', { 1: { effects: [spawn('Egg', position(1500, 2000))] } });
      const match = matchOf([morpher, spawner, fixtureType('Grown', { collisionRadius: 400 }), egg()], [
        { typeId: first, factionId: 1, at: home[first]! },
        { typeId: second, factionId: 1, at: home[second]! },
      ]);
      match.step();
      return unitsOf(match).map((u) => u.typeId);
    };

    test('the morph wins from the lower id', () => {
      expect(contest('Morpher', 'Spawner')).toEqual(['Grown', 'Spawner']);
    });

    test('the spawn wins from the lower id', () => {
      expect(contest('Spawner', 'Morpher')).toEqual(['Spawner', 'Morpher', 'Egg']);
    });
  });

  test("a unit's morph comes before its own Effects: a spawn into its new footprint is refused", () => {
    const morpher = scripted('Morpher', { 1: { morph: 'Grown', effects: [spawn('Egg', position(1500, 2000))] } }, { collisionRadius: 100 });
    const match = matchOf([morpher, fixtureType('Grown', { collisionRadius: 400 }), egg()], [{ typeId: 'Morpher', factionId: 1, at: cell(1, 1) }]);
    match.step();
    expect(unitsOf(match).map((u) => u.typeId)).toEqual(['Grown']);
  });
});

test('T30.2 iterating the unit container yields ascending UnitIds across spawns, morphs, Conversions and Deaths; a morph doesn’t reinsert', () => {
  // Tick 1: unit 1 kills unit 4 and spawns unit 5, unit 2 morphs and unit 3 converts. Tick 2: unit 1 spawns unit 6 and
  // unit 2 morphs back.
  const match = matchOf(
    [
      scripted('Queen', { 1: { effects: [damage(4, 100), spawn('Egg', centerOf(cell(3, 0)))] }, 2: { effects: [spawn('Egg', centerOf(cell(3, 1)))] } }),
      scripted('Larva', { 1: { morph: 'Adult' } }),
      scripted('Adult', { 2: { morph: 'Larva' } }),
      scripted('Turncoat', { 1: { convertToNeutral: true } }),
      fixtureType('Blocker'),
      egg(),
    ],
    [
      { typeId: 'Queen', factionId: 1, at: cell(0, 0) },
      { typeId: 'Larva', factionId: 1, at: cell(0, 3) },
      { typeId: 'Turncoat', factionId: 1, at: cell(3, 3) },
      { typeId: 'Blocker', factionId: 2, at: cell(2, 2) },
    ],
  );
  const order = () => [unitsOf(match).map((u) => [u.id, u.typeId]), match.factionView(1).ownUnits.map((u) => u.id), match.factionView(0).ownUnits.map((u) => u.id)];
  match.step();
  expect(order()).toEqual([[[1, 'Queen'], [2, 'Adult'], [3, 'Turncoat'], [5, 'Egg']], [1, 2, 5], [3]]);
  match.step();
  expect(order()).toEqual([[[1, 'Queen'], [2, 'Larva'], [3, 'Turncoat'], [5, 'Egg'], [6, 'Egg']], [1, 2, 5, 6], [3]]);
});
