import { describe, expect, test } from 'vitest';
import type { AiPlayerFactory } from '../../src/ai/player';
import { type Registries, runMatch } from '../../src/harness/run';
import { cell } from '../../src/sim/coords';
import { BASELINE_TECH, type Faction } from '../../src/sim/faction';
import { loadLevel } from '../../src/sim/level';
import { type InputsByFaction, type Match, type PlayerInput, createMatch } from '../../src/sim/match';
import { MAX_STEP } from '../../src/sim/movement';
import type { UnitTypeRegistry } from '../../src/sim/unitType';
import type { FactionView } from '../../src/sim/view';
import { fixtureRegistries, fixtureType, mover } from '../fixtures/registry';
import { human, levelJson } from '../fixtures/world';

/** Tech `{ health, speed }` raises `maxHealth` above 100 and lowers `maxSpeed` below MAX_STEP. */
const techOf = (faction: Faction) => faction.tech as { health?: number; speed?: number };

/**
 * `Watcher` keeps what its Behaviour view showed of Doctrine and Tech this Tick. `Other` only declares another
 * Doctrine shape. Both read their limits from Tech.
 */
const registry: UnitTypeRegistry = {
  Watcher: fixtureType('Watcher', {
    defaultDoctrine: () => ({ stance: 0, targets: ['any'] }),
    initialState: () => ({ doctrine: null, tech: null }),
    behavior: { update: (_, view) => ({ state: { doctrine: view.doctrine, tech: view.tech } }) },
    maxHealth: (f) => 100 + (techOf(f).health ?? 0),
    maxSpeed: (_, f) => MAX_STEP - (techOf(f).speed ?? 0),
  }),
  Other: fixtureType('Other', { defaultDoctrine: () => ({ range: 3 }) }),
};

const at = (typeId: string, x: number, factionId: number) => ({ typeId, factionId, position: { x, z: 500 } });

/** Factions 1 and 2 each with a Watcher, both starting at Tech `{ health: 50 }`, and a Neutral Watcher. */
function watchers(): Match {
  const json = {
    ...levelJson(['.', '.', '.'], 2, [at('Watcher', 500, 1), at('Watcher', 1500, 2), at('Watcher', 2500, 0)]),
    startingState: [1, 2].map((factionId) => ({ factionId, tech: { health: 50 } })),
  };
  return createMatch(registry, loadLevel(json), human(1, 2), 0);
}

const inputs = (...entries: [number, PlayerInput[]][]): InputsByFaction => new Map(entries);
const tech = (value: unknown): PlayerInput => ({ kind: 'tech', tech: value });
const doctrine = (typeId: string, value: unknown) => ({ kind: 'doctrine', typeId, doctrine: value }) as PlayerInput;
const unitsOf = (match: Match) => match.observerView().units;

describe('Inputs phase', () => {
  test("T30.3 inputs given to step are applied in that Tick's Inputs phase, before its Behaviours run", () => {
    const match = watchers();
    match.step();
    match.step(inputs([1, [doctrine('Watcher', { stance: 7, targets: [] }), tech({ health: 9 })]]));
    const [one, two, neutral] = unitsOf(match);
    expect(one!.state).toEqual({ doctrine: { stance: 7, targets: [] }, tech: { health: 9 } });
    expect(two!.state).toEqual({ doctrine: { stance: 0, targets: ['any'] }, tech: { health: 50 } });
    expect(neutral!.state).toEqual({ doctrine: { stance: 0, targets: ['any'] }, tech: BASELINE_TECH });
  });

  test('T30.3 an input answering the view of tick N is applied in tick N+1, first shows in view N+1, and its stamp is N+1', async () => {
    const views: FactionView[] = [];
    const teching: AiPlayerFactory = () => ({
      act: (view) => (views.push(view), view.tick === 2 ? [tech({ level: 1 })] : []),
    });
    const registries: Registries = { ...fixtureRegistries, aiPlayers: { Teching: teching } };
    const replay = await runMatch(registries, {
      config: { level: 'level.json', seed: 1, maxTicks: 4, factions: [{ id: 1, player: { ai: 'Teching' } }] },
      level: levelJson(['.'], 1),
      buildId: 'test-build',
    });
    expect(replay.inputs).toEqual([{ tick: 3, factionId: 1, input: tech({ level: 1 }) }]);
    expect(views.map((v) => v.tech)).toEqual([BASELINE_TECH, BASELINE_TECH, BASELINE_TECH, { level: 1 }]);
  });

  test('headless, an invalid input ends the run with an error naming its faction, and the Replay keeps the inputs as returned', async () => {
    const returned = tech({ level: 1 });
    const fickle: AiPlayerFactory = () => ({
      act: (view) => {
        if (view.tick === 1) (returned as { tech: { level: number } }).tech.level = 9; // changes what it returned before
        return view.tick === 0 ? [returned] : view.tick === 2 ? [tech(0.5)] : [];
      },
    });
    const registries: Registries = { ...fixtureRegistries, aiPlayers: { Fickle: fickle } };
    const replay = await runMatch(registries, {
      config: { level: 'level.json', seed: 1, maxTicks: 5, factions: [{ id: 1, player: { ai: 'Fickle' } }] },
      level: levelJson(['.'], 1),
      buildId: 'test-build',
    });
    expect(replay.end).toEqual({ reason: 'error', tick: 2, factionId: 1, message: expect.stringMatching(/^faction 1's inputs\[0\]\.tech/) });
    expect(replay.inputs).toEqual([{ tick: 1, factionId: 1, input: tech({ level: 1 }) }]);
  });

  test("Doctrine is per faction × UnitType, in each type's declared shape; a Faction view shows only its own faction's Doctrine and Tech", () => {
    const json = {
      ...levelJson(['.', '.'], 2, [at('Watcher', 500, 1)]),
      startingState: [{ factionId: 2, tech: { level: 2 }, doctrine: { Other: { range: 5 } } }],
    };
    const match = createMatch(registry, loadLevel(json), human(1, 2), 0);
    match.step(inputs([1, [doctrine('Watcher', { stance: 4, targets: [] })]]));
    const defaults = { Watcher: { stance: 0, targets: ['any'] }, Other: { range: 3 } };
    const shown = (id: number) => ({ tech: match.factionView(id).tech, doctrine: match.factionView(id).doctrine });
    expect(shown(0)).toEqual({ tech: BASELINE_TECH, doctrine: defaults });
    expect(shown(1)).toEqual({ tech: BASELINE_TECH, doctrine: { ...defaults, Watcher: { stance: 4, targets: [] } } });
    expect(shown(2)).toEqual({ tech: { level: 2 }, doctrine: { ...defaults, Other: { range: 5 } } });
    // A Behaviour sees only its own type's Doctrine.
    expect(unitsOf(match)[0]!.state.doctrine).toEqual({ stance: 4, targets: [] });
  });

  test('a Faction view holds a snapshot of Doctrine and Tech: changing it leaves the Match unchanged', () => {
    const match = watchers();
    const view = match.factionView(1);
    (view.tech as { health: number }).health = 0;
    (view.doctrine.Watcher!.targets as string[]).push('x');
    expect(match.factionView(1).tech).toEqual({ health: 50 });
    expect(match.factionView(1).doctrine.Watcher).toEqual({ stance: 0, targets: ['any'] });
  });

  test('a faction’s inputs apply in their given order, and the factions in ascending FactionId whatever the order given', () => {
    const match = watchers();
    match.step(inputs([1, [tech({ health: 1 }), tech({ health: 2 })]]));
    expect(match.factionView(1).tech).toEqual({ health: 2 });
    const bad = tech(0.5);
    expect(() => match.step(inputs([2, [bad]], [1, [bad]]))).toThrow(/^faction 1's inputs\[0\]/);
  });

  describe('T30.4 invalid inputs', () => {
    const valid: [number, PlayerInput[]] = [1, [tech({ health: 3 }), doctrine('Watcher', { stance: 1, targets: [] })]];
    const invalid: [string, number, unknown][] = [
      ['for Neutral', 0, tech({})],
      ['for a faction the Match lacks', 3, tech({})],
      ['not a record', 1, 'tech'],
      ['of no known kind', 1, { kind: 'flag' }],
      ['with an unknown field', 1, { kind: 'tech', tech: {}, extra: 1 }],
      ['Tech that is not plain data (a float)', 1, tech({ level: 1.5 })],
      ['without Tech', 1, { kind: 'tech' }],
      ['Doctrine for no UnitType of the registry', 1, doctrine('Nobody', {})],
      ['Doctrine missing a parameter', 1, doctrine('Watcher', { stance: 1 })],
      ['Doctrine with a parameter its type lacks', 1, doctrine('Other', { range: 1, stance: 1 })],
      ['Doctrine with a parameter that is not plain data', 1, doctrine('Other', { range: undefined })],
    ];

    test.each(invalid)('T30.4 in the browser loop an input %s is dropped in the Inputs phase, changes nothing and is reported', (_, factionId, input) => {
      const expected = watchers();
      expected.step(inputs(valid));
      const match = watchers();
      const [id, list] = valid;
      const mixed = factionId === id ? [list[0]!, input as PlayerInput, list[1]!] : list;
      const dropped: [number, number][] = [];
      const given = factionId === id ? inputs([id, mixed]) : inputs([factionId, [input as PlayerInput]], valid);
      match.step(given, (f, k) => dropped.push([f, k]));
      expect(match.stateHash()).toBe(expected.stateHash());
      expect(dropped).toEqual([[factionId, factionId === id ? 1 : 0]]);
    });

    test.each(invalid)('by default (headless) an input %s throws, naming its faction and index', (_, factionId, input) => {
      const match = watchers();
      const before = factionId === 1 ? [tech({})] : []; // only a player faction has valid inputs
      expect(() => match.step(inputs([factionId, [...before, input as PlayerInput]]))).toThrow(
        new RegExp(`^faction ${factionId}'s inputs\\[${before.length}\\]`),
      );
    });
  });

  test('T23.5 a Tech change that lowers maxHealth clamps that faction’s units, and only theirs; a revert never raises health', () => {
    const match = watchers();
    const health = () => unitsOf(match).map((u) => [u.health, u.maxHealth]);
    expect(health()).toEqual([[150, 150], [150, 150], [100, 100]]);
    match.step(inputs([1, [tech({ health: 20 })]]));
    expect(health()).toEqual([[120, 120], [150, 150], [100, 100]]);
    match.step(inputs([1, [tech({ health: 50 })]]));
    expect(health()).toEqual([[120, 150], [150, 150], [100, 100]]);
    // Two changes in one Inputs phase: each clamps at once.
    match.step(inputs([1, [tech({ health: 0 }), tech({ health: 50 })]]));
    expect(health()).toEqual([[100, 150], [150, 150], [100, 100]]);
  });

  test('a Tech change that lowers maxSpeed brings speed within it at once', () => {
    const slow = MAX_STEP - 10; // Tech `{ speed }` that leaves maxSpeed at 10
    const heavy: UnitTypeRegistry = {
      Runner: fixtureType('Runner', {
        weight: 1000,
        behavior: mover(cell(30, 0)),
        maxSpeed: (_, f) => MAX_STEP - (techOf(f).speed ?? 0),
      }),
    };
    const match = createMatch(heavy, loadLevel(levelJson(Array(31).fill('.'), 1, [at('Runner', 500, 1)])), human(1), 0);
    while (unitsOf(match)[0]!.speed < 40) match.step();
    match.step(inputs([1, [tech({ speed: slow })]]));
    expect(unitsOf(match)[0]!.speed).toBe(10);
  });

  describe("a Level's starting Doctrine and Tech", () => {
    const load = (startingState: unknown[]) => () =>
      createMatch(registry, loadLevel({ ...levelJson(['.'], 1), startingState }), human(1), 0);

    test("a type the Level leaves out starts at its default Doctrine", () => {
      const view = load([{ factionId: 1, doctrine: { Other: { range: 9 } } }])().factionView(1);
      expect(view.doctrine).toEqual({ Watcher: { stance: 0, targets: ['any'] }, Other: { range: 9 } });
    });

    test.each([
      ['Doctrine for no UnitType', { doctrine: { Nobody: {} } }, /doctrine\.Nobody: expected no such field/],
      ['Doctrine not a record', { doctrine: 'calm' }, /doctrine: expected a plain record/],
      ['Doctrine in the wrong shape', { doctrine: { Other: { reach: 1 } } }, /doctrine\.Other\.reach: expected no such field/],
      ['Tech that is not plain data', { tech: { level: 0.5 } }, /tech\.level: expected plain data/],
    ])('%s is a load error', (_, entry, message) => {
      expect(load([{ factionId: 1, ...entry }])).toThrow(message);
    });
  });
});
