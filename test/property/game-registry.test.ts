import { fc, test } from '@fast-check/vitest';
import { afterAll, describe, expect } from 'vitest';
import { DOCTRINE_PARAMS, type Decision, type DoctrineParam } from '../../src/game/doctrine';
import { gameRegistries } from '../../src/game/registries';
import { forcedMorph } from '../../src/game/tech';
import type { BehaviourResult } from '../../src/sim/behaviour';
import type { SimState } from '../../src/sim/match';
import { TRAIT_MAX, type TraitName } from '../../src/sim/traits';
import type { Unit, UnitState } from '../../src/sim/unit';
import { type Scene, sceneOf, stateOf } from '../fixtures/scene';
import { behaviourInputs } from '../fixtures/world';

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

/** Scenes where T34.22 saw a MoveIntent, over every game type: a guard against a vacuous property. */
let withIntent = 0;
afterAll(() => expect(withIntent, 'T34.22 never saw a MoveIntent').toBeGreaterThan(0));

describe.each(gameTypes)('game UnitType %s', (typeId) => {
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
