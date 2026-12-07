import { expect, test } from 'vitest';
import { deepFreeze } from '../fixtures/freeze';
import { fixtureRegistry } from '../fixtures/registry';
import { behaviourInputs, world } from '../fixtures/world';

test.each(Object.keys(fixtureRegistry))("T22.2 a Behaviour's inputs are unchanged after update, deep-frozen: %s", (typeId) => {
  const units = Object.keys(fixtureRegistry).map((other, k) => ({ typeId: other, factionId: k % 2, position: { x: 500 + 1000 * k, z: 500 } }));
  const subject = Object.keys(fixtureRegistry).indexOf(typeId) + 1;
  const state = world(fixtureRegistry, Object.keys(fixtureRegistry).map(() => '..'), 1, units, 3);
  const { unit, view } = behaviourInputs(fixtureRegistry, state, subject);
  const { rng: _, ...data } = view;
  const before = structuredClone({ unit, data });
  deepFreeze(view);
  fixtureRegistry[typeId]!.behavior.update(unit, view);
  expect({ unit, data }).toEqual(before);
});
