import { test } from '@fast-check/vitest';
import { describe, expect } from 'vitest';
import { gameRegistries } from '../../src/game/registries';
import { validateResult } from '../../src/sim/behaviour';
import { onMap } from '../../src/sim/grid';
import { deepFreeze } from '../fixtures/freeze';
import { fixtureRegistry } from '../fixtures/registry';
import { sceneOf, stateOf } from '../fixtures/scene';
import { behaviourInputs } from '../fixtures/world';

const everyType = [
  ...Object.keys(gameRegistries.unitTypes).map((typeId) => ['game', typeId, gameRegistries.unitTypes] as const),
  ...Object.keys(fixtureRegistry).map((typeId) => ['fixture', typeId, fixtureRegistry] as const),
];

describe.each(everyType)('T33.2 Behaviour contract suite: %s UnitType %s', (_, typeId, registry) => {
  test.prop([sceneOf(registry, typeId)])(
    "on deep-frozen inputs, update doesn't throw or change them, the same input gives a deep-equal result, and the result is well-formed",
    (scene) => {
      const state = stateOf(registry, scene);
      const type = registry[typeId]!;
      const { unit, view } = behaviourInputs(registry, state, scene.subjectId, scene.tick);
      expect(unit.typeId).toBe(typeId);
      const { rng: _, ...data } = view;
      const before = structuredClone(data);
      deepFreeze(view);

      const result = type.behavior.update(unit, view);
      expect(type.behavior.update(unit, view)).toEqual(result);
      expect(data).toEqual(before);
      validateResult(result, { registry, type, bounds: state.grid, lastUnitId: state.units.lastId });
      if (result.moveIntent) expect(onMap(state.grid, result.moveIntent.target)).toBe(true);
    },
  );
});
