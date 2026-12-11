import { fc, test } from '@fast-check/vitest';
import { afterAll, describe, expect } from 'vitest';
import { DOCTRINE_PARAMS, type Decision, type DoctrineParam } from '../../src/game/doctrine';
import { gameRegistries } from '../../src/game/registries';
import { CHASE_RANGE, STRIKE } from '../../src/game/roster';
import { forcedMorph } from '../../src/game/tech';
import { UnitTypeId } from '../../src/game/unitTypeId';
import type { BehaviourResult } from '../../src/sim/behaviour';
import { NEUTRAL } from '../../src/sim/config';
import { type Position, SUB_UNITS, cell, cellOf, centerOf } from '../../src/sim/coords';
import type { SimState } from '../../src/sim/match';
import { TRAIT_MAX, type TraitName } from '../../src/sim/traits';
import type { Unit, UnitState } from '../../src/sim/unit';
import type { BehaviourView, ObservableUnit, ViewUnit } from '../../src/sim/view';
import { type Scene, sceneOf, stateOf } from '../fixtures/scene';
import { behaviourInputs, world } from '../fixtures/world';

const registry = gameRegistries.unitTypes;
const gameTypes = Object.keys(registry);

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

/** Scenes where T34.22 saw a MoveIntent, over every game type: a guard against a vacuous property. */
let withIntent = 0;
afterAll(() => expect(withIntent, 'T34.22 never saw a MoveIntent').toBeGreaterThan(0));

describe.each(gameTypes)('game UnitType %s', (typeId) => {
  /** Scenes T56.1 and T56.2 checked, by case: guards against vacuous properties. */
  const checked = { assigned: 0, unassigned: 0, neutralSubject: 0, neutralSeen: 0, struck: 0 };
  afterAll(() => {
    for (const [name, n] of Object.entries(checked)) expect(n, `T56 saw no scene with case ${name}`).toBeGreaterThan(0);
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

  test.prop([sceneOf(registry, typeId)])(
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
      // Holding that intent, as commit leaves it, it keeps it; holding none, it picks that same intent.
      for (const held of [intent, null]) {
        Object.assign(state.units.byId.get(scene.subjectId)!, { moveIntent: structuredClone(held), moveOutcome: null });
        const again = behaviourInputs(registry, state, scene.subjectId, scene.tick);
        const returned = behavior.update(again.unit, again.view).moveIntent;
        expect(returned === undefined ? held : returned).toEqual(intent);
      }
    },
  );

  test('T56.1 a foe at CHASE_RANGE is engaged, one just beyond it is not', () => {
    /** The subject's target, at (0, 0) of a corridor, with a faction-2 Cube `gap` cells down it, seen by a Ball beside it. */
    const targetWith = (gap: number) => {
      const units = [
        { typeId, factionId: 1, position: centerOf(cell(0, 0)) },
        { typeId: UnitTypeId.Ball, factionId: 1, position: centerOf(cell(0, gap - 1)) },
        { typeId: UnitTypeId.Cube, factionId: 2, position: centerOf(cell(0, gap)) },
      ];
      const { unit, view } = behaviourInputs(registry, world(registry, ['.'.repeat(gap + 1)], 2, units), 1);
      return registry[typeId]!.behavior.update(unit, view).moveIntent?.target;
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
