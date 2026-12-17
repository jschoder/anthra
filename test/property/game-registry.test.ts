import { fc, test } from '@fast-check/vitest';
import { afterAll, describe, expect } from 'vitest';
import { DOCTRINE_PARAMS, type Decision, type DoctrineParam } from '../../src/game/doctrine';
import { gameRegistries } from '../../src/game/registries';
import { CHASE_RANGE, REGEN_TICKS, STRIKE } from '../../src/game/roster';
import { ROAM_PAUSE } from '../../src/game/serveFlag';
import { forcedMorph } from '../../src/game/tech';
import { UnitTypeId } from '../../src/game/unitTypeId';
import type { BehaviourResult, MoveIntent } from '../../src/sim/behaviour';
import { NEUTRAL } from '../../src/sim/config';
import { type Cell, type Position, SUB_UNITS, cell, cellOf, centerOf } from '../../src/sim/coords';
import { FLAG_ROAM_RANGE, FlagKind, FlagVolume } from '../../src/sim/flags';
import { onMap } from '../../src/sim/grid';
import type { SimState } from '../../src/sim/match';
import { TRAIT_MAX, type TraitName } from '../../src/sim/traits';
import { MoveOutcome, type Unit, type UnitState } from '../../src/sim/unit';
import { type BehaviourView, type ObservableUnit, type ViewUnit, cellAt } from '../../src/sim/view';
import { type Scene, sceneOf, stateOf } from '../fixtures/scene';
import { behaviourInputs, world } from '../fixtures/world';

const registry = gameRegistries.unitTypes;
const gameTypes = Object.keys(registry);
/** The game registry without its Crown: a fixed world for another type's Behaviour then needs no crowns ([59]). */
const { [UnitTypeId.Crown]: _crown, ...uncrowned } = registry;

/** Two different values on the 0..TRAIT_MAX scale, the lower first. */
const lowHigh = fc
  .tuple(fc.nat(TRAIT_MAX), fc.nat(TRAIT_MAX))
  .filter(([a, b]) => a !== b)
  .map(([a, b]) => [Math.min(a, b), Math.max(a, b)] as const);

type Decisions = Partial<Record<Decision, number>>;

/**
 * The subject's decisions in `state`: its result's PathStyle costs (none without a MoveIntent), `leaveFlag` and
 * Conversion to Neutral as 0 or 1, and, for `flagId`, whether it takes the Flag, as 0 or 1.
 */
function decisionsOf(state: SimState, scene: Scene, flagId?: number): Decisions {
  const { unit, view } = behaviourInputs(registry, state, scene.subjectId, scene.tick);
  const { behavior } = registry[unit.typeId]!;
  const result: BehaviourResult = behavior.update(unit, view);
  const style = result.moveIntent?.style;
  const flag = view.flags.find((f) => f.id === flagId);
  return {
    ...(style && { fogCost: style.fogCost, dangerCost: style.dangerCost, crowdCost: style.crowdCost }),
    leaveFlag: result.leaveFlag ? 1 : 0,
    convertToNeutral: result.convertToNeutral ? 1 : 0,
    ...(flag && { considerFlag: behavior.considerFlag(unit, flag, view) ? 1 : 0 }),
  };
}

/**
 * Raising an input from `low` to `high` moves each decision only the way `pushes` says (1: not down, −1: not up), and
 * leaves every other decision unchanged. A decision made in only one of the two is not compared.
 */
function expectDirections(low: Decisions, high: Decisions, pushes: Partial<Record<Decision, 1 | -1>>): void {
  for (const decision of Object.keys(low) as Decision[]) {
    const [a, b] = [low[decision], high[decision]];
    if (a === undefined || b === undefined) continue;
    const direction = pushes[decision];
    if (direction === 1) expect(b, `${decision} went down`).toBeGreaterThanOrEqual(a);
    else if (direction === -1) expect(b, `${decision} went up`).toBeLessThanOrEqual(a);
    else expect(b, `${decision} changed`).toBe(a);
  }
}

/** A Flag of the subject's faction not anchored to the subject, as Recruitment would ask it about, if any. */
function askedFlag(state: SimState, scene: Scene, pick: number): number | undefined {
  const subject = state.units.byId.get(scene.subjectId)!;
  const flags = state.factions[subject.factionId]!.flags.filter((f) => f.anchor !== subject.id);
  return flags.length === 0 ? undefined : flags[pick % flags.length]!.id;
}

function withTrait(state: SimState, id: number, trait: TraitName, value: number): SimState {
  const unit = state.units.byId.get(id)! as { -readonly [K in keyof Unit]: Unit[K] };
  unit.traits = { ...unit.traits, [trait]: value };
  return state;
}

/** The fixed direction of each trait ([42]); the subject's own charisma moves none of its decisions. */
const TRAIT_PUSHES: Record<TraitName, Partial<Record<Decision, 1 | -1>>> = {
  courage: { fogCost: -1, dangerCost: -1, leaveFlag: -1 },
  sociability: { crowdCost: -1, considerFlag: 1 },
  loyalty: { convertToNeutral: -1, leaveFlag: -1 },
  charisma: {},
};

/** Squared distance between two units, in sub-units². */
const dist2 = (a: { readonly position: Position }, b: { readonly position: Position }) => (a.position.x - b.position.x) ** 2 + (a.position.z - b.position.z) ** 2;

/** The visible player units of other factions nearest `unit` within `range` sub-units: all tied, none out of range. */
function nearestFoes(unit: ViewUnit, view: BehaviourView, range: number): ObservableUnit[] {
  const foes = view.visibleOthers.filter((o) => o.factionId !== NEUTRAL && dist2(unit, o) <= range ** 2);
  const nearest = Math.min(...foes.map((o) => dist2(unit, o)));
  return foes.filter((o) => dist2(unit, o) === nearest);
}

/** The UnitIds a result's damage Effects target. */
const damageTargets = (result: BehaviourResult) => (result.effects ?? []).flatMap((e) => (e.kind === 'damage' ? [e.target] : []));

/** `c` lies within FLAG_ROAM_RANGE cells of `centre`. */
const near = (c: Cell, centre: Cell) => (c.i - centre.i) ** 2 + (c.j - centre.j) ** 2 <= FLAG_ROAM_RANGE ** 2;

/**
 * T58.4's case: the centre `unit` roams around (its Flag's anchor, or its own Cell with no Flag), or undefined when it
 * has something else to do: a due morph, leaving its Flag, a foe in sight within CHASE_RANGE, or an anchor it hasn't
 * got as close to as it can. A held intent in range of the anchor counts as close; so does an ended move, Unreachable
 * or in range, except for an Explore assignee, which completes instead.
 */
function roamCentre(unit: ViewUnit, view: BehaviourView, result: BehaviourResult): Cell | undefined {
  if (forcedMorph(unit.typeId, view.tech) !== undefined || result.leaveFlag) return undefined;
  if (unit.factionId !== NEUTRAL && nearestFoes(unit, view, CHASE_RANGE).length > 0) return undefined;
  const flag = view.flags.find((f) => f.id === unit.flagAssignment);
  if (!flag) return cellOf(unit.position);
  const anchor = typeof flag.anchor === 'number' ? cellOf(view.ownUnits.find((u) => u.id === flag.anchor)!.position) : flag.anchor;
  if (unit.moveIntent) return near(unit.moveIntent.target, anchor) ? anchor : undefined;
  const ended = unit.moveOutcome === MoveOutcome.Unreachable || near(cellOf(unit.position), anchor);
  return flag.kind !== FlagKind.Explore && ended ? anchor : undefined;
}

/** Ticks of draws T58.5 and T58.6 run over: about 200 roams. */
const DRAW_TICKS = 200 * ROAM_PAUSE;

/**
 * The intents a `typeId` unit's Behaviour returns over DRAW_TICKS Ticks: unit 1 of `factionId`, alone at (5, 5) of an
 * open 11×11 Grid, at `speed`, holding `held`, and with `anchor` serving an Attack Flag there.
 */
function intentsOver(typeId: string, factionId: number, anchor: Cell | undefined, held: MoveIntent | null, speed: number): MoveIntent[] {
  const state = world(uncrowned, Array(11).fill('.'.repeat(11)), 1, [{ typeId, factionId, position: centerOf(cell(5, 5)) }]);
  const unit = state.units.byId.get(1)! as { -readonly [K in keyof Unit]: Unit[K] };
  Object.assign(unit, { moveIntent: held, speed });
  if (anchor) {
    state.factions[1]!.flags.push({ id: ++state.lastFlagId, factionId: 1, kind: FlagKind.Attack, volume: FlagVolume.Low, anchor });
    unit.flagAssignment = state.lastFlagId;
  }
  return Array.from({ length: DRAW_TICKS }, (_, t) => {
    const { unit: seen, view } = behaviourInputs(uncrowned, state, 1, t + 1);
    return uncrowned[typeId]!.behavior.update(seen, view).moveIntent;
  }).filter((intent): intent is MoveIntent => intent !== undefined && intent !== null);
}

/** Scenes where T34.22 saw a MoveIntent, over every game type: a guard against a vacuous property. */
let withIntent = 0;
afterAll(() => expect(withIntent, 'T34.22 never saw a MoveIntent').toBeGreaterThan(0));

describe.each(gameTypes)('game UnitType %s', (typeId) => {
  const crown = registry[typeId]!.crown === true;
  /** The Crown never chases, roams or serves a Flag ([59]): the tests of those leave it out. */
  const unlessCrown = crown ? test.skip : test;
  /** Scenes T56.1 and T56.2 checked, by case: guards against vacuous properties. A crown never chases and is never Neutral. */
  const checked = { assigned: 0, unassigned: 0, neutralSubject: 0, neutralSeen: 0, struck: 0 };
  const cases = crown ? (['neutralSeen', 'struck'] as const) : (Object.keys(checked) as (keyof typeof checked)[]);
  afterAll(() => {
    for (const name of cases) expect(checked[name], `T56 saw no scene with case ${name}`).toBeGreaterThan(0);
  });

  describe.each(Object.entries(TRAIT_PUSHES))('T42.7 raising %s', (trait, pushes) => {
    test.prop([sceneOf(registry, typeId), lowHigh, fc.nat()])(
      'moves each decision in its fixed direction or leaves it unchanged',
      (scene, [low, high], pick) => {
        const flagId = askedFlag(stateOf(registry, scene), scene, pick);
        const decide = (value: number) => decisionsOf(withTrait(stateOf(registry, scene), scene.subjectId, trait as TraitName, value), scene, flagId);
        expectDirections(decide(low), decide(high), pushes);
      },
    );
  });

  test.prop([sceneOf(registry, typeId), lowHigh, fc.nat()])(
    "T42.7 raising the anchor's charisma never turns considerFlag to decline",
    (scene, [low, high], pick) => {
      const state = stateOf(registry, scene);
      const subject = state.units.byId.get(scene.subjectId)!;
      const onUnits = state.factions[subject.factionId]!.flags.filter((f) => typeof f.anchor === 'number' && f.anchor !== subject.id);
      if (onUnits.length === 0) return;
      const flag = onUnits[pick % onUnits.length]!;
      const decide = (value: number) => decisionsOf(withTrait(stateOf(registry, scene), flag.anchor as number, 'charisma', value), scene, flag.id);
      expectDirections(decide(low), decide(high), { considerFlag: 1 });
    },
  );

  describe.each(Object.keys(registry[typeId]!.defaultDoctrine()))('T42.8 moving Doctrine parameter %s', (param) => {
    test.prop([sceneOf(registry, typeId), lowHigh, fc.nat()])(
      'moves each decision only in the direction the parameter declares, or leaves it unchanged',
      (scene, [low, high], pick) => {
        const declared = (DOCTRINE_PARAMS as Readonly<Record<string, DoctrineParam | undefined>>)[param];
        expect(declared, `Doctrine parameter ${param} declares no directions`).toBeDefined();
        const flagId = askedFlag(stateOf(registry, scene), scene, pick);
        const decide = (value: number) => {
          const state = stateOf(registry, scene);
          const { factionId } = state.units.byId.get(scene.subjectId)!;
          const doctrine = state.factions[factionId]!.doctrine;
          doctrine[typeId] = { ...doctrine[typeId], [param]: value };
          return decisionsOf(state, scene, flagId);
        };
        expectDirections(decide(low), decide(high), declared!.pushes);
      },
    );
  });

  test.prop([sceneOf(registry, typeId)])(
    'T34.22 no style churn: holding the intent its Behaviour returned, a second update on the same view returns it unchanged or omits it',
    (scene) => {
      const state = stateOf(registry, scene);
      const { unit, view } = behaviourInputs(registry, state, scene.subjectId, scene.tick);
      const intent = registry[typeId]!.behavior.update(unit, view).moveIntent;
      if (!intent) return;
      withIntent++;
      // As commit leaves it: the new intent held, its outcome cleared, a re-path due.
      Object.assign(state.units.byId.get(scene.subjectId)!, { moveIntent: structuredClone(intent), moveOutcome: null, repathPending: true });
      const again = behaviourInputs(registry, state, scene.subjectId, scene.tick);
      const second = registry[typeId]!.behavior.update(again.unit, again.view).moveIntent;
      if (second !== undefined) expect(second).toEqual(intent);
    },
  );

  unlessCrown.prop([sceneOf(registry, typeId)])(
    'T56.1 a player unit not due to morph or leaving its Flag, with a foe in sight within CHASE_RANGE, heads for the nearest one or holds that intent, and keeps its Flag',
    (scene) => {
      const state = stateOf(registry, scene);
      const { unit, view } = behaviourInputs(registry, state, scene.subjectId, scene.tick);
      const foes = nearestFoes(unit, view, CHASE_RANGE);
      fc.pre(unit.factionId !== NEUTRAL && foes.length > 0 && forcedMorph(typeId, view.tech) === undefined);
      const { behavior } = registry[typeId]!;
      const result = behavior.update(unit, view);
      fc.pre(!result.leaveFlag);
      checked[unit.flagAssignment === null ? 'unassigned' : 'assigned']++;
      const intent = result.moveIntent === undefined ? unit.moveIntent : result.moveIntent;
      expect(foes.map((f) => cellOf(f.position))).toContainEqual(intent?.target);
      expect(result.completeFlag).toBeUndefined();
      // Holding that intent, as commit leaves it, it keeps it; holding none, or a slow one to the same Cell ([58]), it
      // picks that same intent.
      for (const held of [intent, null, intent && { ...intent, useMaxSpeed: false }]) {
        Object.assign(state.units.byId.get(scene.subjectId)!, { moveIntent: structuredClone(held), moveOutcome: null });
        const again = behaviourInputs(registry, state, scene.subjectId, scene.tick);
        const returned = behavior.update(again.unit, again.view).moveIntent;
        expect(returned === undefined ? held : returned).toEqual(intent);
      }
    },
  );

  /** Intents T58.4 checked, by case: guards against vacuous properties. */
  const roamed = { roam: 0, other: 0 };
  afterAll(() => {
    if (crown) return;
    for (const [name, n] of Object.entries(roamed)) expect(n, `T58.4 saw no ${name} intent`).toBeGreaterThan(0);
  });

  unlessCrown.prop([sceneOf(registry, typeId)])(
    'T58.4 with nothing else to do, a unit roams slowly to a Cell near its centre that it may stand on; no other intent is slow',
    (scene) => {
      const state = stateOf(registry, scene);
      // The re-pick fires on about 1 Tick in ROAM_PAUSE: a run of Ticks' draws sees some.
      for (let k = 0; k < ROAM_PAUSE; k++) {
        const { unit, view } = behaviourInputs(registry, state, scene.subjectId, scene.tick + k);
        const result = registry[typeId]!.behavior.update(unit, view);
        const intent = result.moveIntent;
        if (!intent) continue;
        const centre = roamCentre(unit, view, result);
        if (centre === undefined) {
          roamed.other++;
          expect(intent.useMaxSpeed).not.toBe(false);
          continue;
        }
        roamed.roam++;
        const { target } = intent;
        expect(intent.useMaxSpeed).toBe(false);
        expect(near(target, centre), `(${target.i}, ${target.j}) from (${centre.i}, ${centre.j})`).toBe(true);
        expect(onMap(view.bounds, target)).toBe(true);
        expect(target).not.toEqual(cellOf(unit.position));
        expect(cellAt(view, target)?.height ?? 0).toBe(0);
      }
    },
  );

  describe.each([
    ['serving no Flag', 1, undefined],
    ['of Neutral', NEUTRAL, undefined],
    ['serving a Flag', 1, cell(4, 6)],
  ] as const)('a lone standing unit %s', (_, factionId, anchor) => {
    const centre = anchor ?? cell(5, 5);
    const roamsOver = (held: MoveIntent | null, speed: number) => intentsOver(typeId, factionId, anchor, held, speed);
    const distance = (c: Cell) => Math.hypot(c.i - centre.i, c.j - centre.j);
    const mean = (cells: readonly Cell[]) => cells.reduce((sum, c) => sum + distance(c), 0) / cells.length;

    unlessCrown('T58.5 its roam targets lie closer to the centre, on average, than the Cells it may pick', () => {
      const candidates = Array.from({ length: 121 }, (_, k) => cell(Math.floor(k / 11), k % 11)).filter((c) => near(c, centre) && !(c.i === 5 && c.j === 5));
      // The expected distance of the closer of two picks: below the plain mean, by a margin a single pick won't reach.
      const closerOfTwo = candidates.reduce((sum, a) => sum + candidates.reduce((s, b) => s + Math.min(distance(a), distance(b)), 0), 0) / candidates.length ** 2;
      const targets = roamsOver(null, 0).map((intent) => intent.target);
      expect(targets.length).toBeGreaterThan(0);
      expect(mean(targets)).toBeLessThan((mean(candidates) + closerOfTwo) / 2);
    });

    unlessCrown('T58.6 at speed 0 it starts a new roam on about 1 Tick in ROAM_PAUSE, holding one or not; moving on one, it keeps it', () => {
      const fresh = roamsOver(null, 0);
      // Serving a Flag, a roam to the anchor's own Cell: still a roam, not the approach.
      const held = { ...fresh[0]!, target: anchor ?? fresh[0]!.target };
      const repicks = roamsOver(held, 0);
      for (const roams of [fresh, repicks]) {
        expect(roams.length / DRAW_TICKS).toBeGreaterThan(0.75 / ROAM_PAUSE);
        expect(roams.length / DRAW_TICKS).toBeLessThan(1.25 / ROAM_PAUSE);
      }
      for (const intent of repicks) expect(intent).not.toEqual(held);
      expect(roamsOver(held, 1)).toEqual([]);
    });
  });

  unlessCrown('T44.4 holding its approach at speed 0, a unit serving a Flag keeps it on every Tick: it is not a roam', () => {
    const anchor = cell(10, 10);
    const [approach] = intentsOver(typeId, 1, anchor, null, 0);
    expect(approach).toEqual({ target: anchor, style: approach!.style });
    expect(intentsOver(typeId, 1, anchor, approach!, 0)).toEqual([]);
  });

  unlessCrown('T56.1 a foe at CHASE_RANGE is engaged, one just beyond it is not', () => {
    /** The subject's target, at (0, 0) of a corridor, with a faction-2 Cube `gap` cells down it, seen by a Ball beside it. */
    const targetWith = (gap: number) => {
      const units = [
        { typeId, factionId: 1, position: centerOf(cell(0, 0)) },
        { typeId: UnitTypeId.Ball, factionId: 1, position: centerOf(cell(0, gap - 1)) },
        { typeId: UnitTypeId.Cube, factionId: 2, position: centerOf(cell(0, gap)) },
      ];
      const { unit, view } = behaviourInputs(uncrowned, world(uncrowned, ['.'.repeat(gap + 1)], 2, units), 1);
      return uncrowned[typeId]!.behavior.update(unit, view).moveIntent?.target;
    };
    const range = CHASE_RANGE / SUB_UNITS;
    expect(targetWith(range)).toEqual(cell(0, range));
    expect(targetWith(range + 1)).not.toEqual(cell(0, range + 1));
  });

  test.prop([sceneOf(registry, typeId)])(
    'T56.1 T56.2 Neutral units never count as foes, and a Neutral unit never engages or strikes: with every unit it may not engage out of sight, its intent and strikes are the same',
    (scene) => {
      const { unit, view } = behaviourInputs(registry, stateOf(registry, scene), scene.subjectId, scene.tick);
      const foes = view.visibleOthers.filter((o) => unit.factionId !== NEUTRAL && o.factionId !== NEUTRAL);
      fc.pre(foes.length < view.visibleOthers.length);
      checked[unit.factionId === NEUTRAL ? 'neutralSubject' : 'neutralSeen']++;
      const decide = (seen: BehaviourView) => {
        const result = registry[typeId]!.behavior.update(unit, seen);
        return { moveIntent: result.moveIntent, struck: damageTargets(result) };
      };
      expect(decide({ ...view, visibleOthers: foes })).toEqual(decide(view));
    },
  );

  test.prop([sceneOf(registry, typeId)])(
    "T56.2 a player unit strikes the nearest foe in sight within its type's reach with one damage Effect; a Neutral unit never strikes",
    (scene) => {
      const { unit, view } = behaviourInputs(registry, stateOf(registry, scene), scene.subjectId, scene.tick);
      const struck = damageTargets(registry[typeId]!.behavior.update(unit, view));
      const foes = unit.factionId === NEUTRAL ? [] : nearestFoes(unit, view, STRIKE[typeId as UnitTypeId].reach);
      expect(struck).toHaveLength(foes.length === 0 ? 0 : 1);
      if (foes.length === 0) return;
      checked.struck++;
      expect(foes.map((f) => f.id)).toContain(struck[0]);
    },
  );

  test.prop([sceneOf(registry, typeId)])('T35.11 update returns morph whenever the Tech state demands it', (scene) => {
    const state = stateOf(registry, scene);
    const { unit, view } = behaviourInputs(registry, state, scene.subjectId, scene.tick);
    const demanded = forcedMorph(typeId, view.tech);
    if (demanded !== undefined) expect(registry[typeId]!.behavior.update(unit, view).morph).toBe(demanded);
  });
});

describe.each(gameTypes.filter((typeId) => registry[typeId]!.crown))('game crown type %s', (typeId) => {
  test.prop([sceneOf(registry, typeId)])(
    "T59.8 whatever it sees, a Crown never moves, serves, converts, morphs or spawns: it turns every Flag down, strikes the nearest foe in sight within its own reach for its own damage, and heals itself",
    (scene) => {
      const { unit, view } = behaviourInputs(registry, stateOf(registry, scene), scene.subjectId, scene.tick);
      const { behavior } = registry[typeId]!;
      const result = behavior.update(unit, view);
      for (const field of ['moveIntent', 'leaveFlag', 'completeFlag', 'convertToNeutral', 'morph'] as const) expect(result[field], field).toBeUndefined();
      for (const flag of view.flags) expect(behavior.considerFlag(unit, flag, view), `Flag ${flag.id}`).toBe(false);
      const effects = result.effects ?? [];
      const strikes = effects.flatMap((e) => (e.kind === 'damage' ? [e] : []));
      const heals = effects.flatMap((e) => (e.kind === 'heal' ? [e] : []));
      expect(strikes.length + heals.length, 'Effects but the strike and the heal').toBe(effects.length);
      expect(heals.map((e) => e.target)).toEqual(unit.health < unit.maxHealth && view.tick % REGEN_TICKS === 0 ? [unit.id] : []);
      const { damage, reach } = STRIKE[typeId as UnitTypeId];
      const foes = nearestFoes(unit, view, reach);
      expect(strikes).toHaveLength(foes.length === 0 ? 0 : 1);
      if (strikes.length === 0) return;
      expect(foes.map((f) => f.id)).toContain(strikes[0]!.target);
      expect(strikes[0]!.amount).toBe(damage);
    },
  );
});

test('T59.8 the game registry has a crown type', () => {
  expect(gameTypes.some((typeId) => registry[typeId]!.crown)).toBe(true);
});

test('T35.11 some game UnitType reads a forced morph from Tech state', () => {
  expect(gameTypes.filter((typeId) => forcedMorph(typeId, { ascension: true }) !== undefined).length).toBeGreaterThan(0);
});

/** The shape of a UnitState value: its kind, and for records and arrays the shapes inside. */
function shapeOf(value: unknown): unknown {
  if (Array.isArray(value)) return ['array', ...new Set(value.map((v) => JSON.stringify(shapeOf(v))))];
  if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shapeOf(v)]));
  return value === null ? 'null' : typeof value;
}

const pairs = gameTypes.flatMap((a, k) => gameTypes.slice(k + 1).map((b) => [a, b] as const));

test.each(pairs)('T42.9 %s and %s: top-level UnitState fields with the same name have the same shape', (a, b) => {
  const [stateA, stateB]: [UnitState, UnitState] = [registry[a]!.initialState(), registry[b]!.initialState()];
  for (const name of Object.keys(stateA).filter((n) => Object.hasOwn(stateB, n))) {
    expect(shapeOf(stateB[name]), name).toEqual(shapeOf(stateA[name]));
  }
});

test('T42.9 the game types share UnitState fields, so the pairs above compare something', () => {
  expect(pairs.some(([a, b]) => Object.keys(registry[a]!.initialState()).some((n) => Object.hasOwn(registry[b]!.initialState(), n)))).toBe(true);
});
