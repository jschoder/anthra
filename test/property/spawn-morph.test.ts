import { fc, test } from '@fast-check/vitest';
import { expect } from 'vitest';
import type { BehaviourResult, Effect } from '../../src/sim/behaviour';
import { hitsBlocking, unitsOverlap } from '../../src/sim/collision';
import { cell, position } from '../../src/sim/coords';
import { createMatch } from '../../src/sim/match';
import { MAX_STEP } from '../../src/sim/movement';
import { MAX_RADIUS, type UnitTypeRegistry } from '../../src/sim/unitType';
import { SMALLEST_RADIUS, lightestWeight } from '../fixtures/movement';
import { type FixtureBehaviour, fixtureType } from '../fixtures/registry';
import { human, level } from '../fixtures/world';

/** Most units a faction's Behaviours spawn up to, so a scene stays small. */
const CAP = 12;
const TICKS = 30;

/**
 * A Grid up to 6×6 with random walls; 1–4 UnitTypes of random radius, weight and max speed; units of random type,
 * faction and Position, those that don't fit at load dropped.
 */
const scene = fc
  .record({ width: fc.integer({ min: 1, max: 6 }), depth: fc.integer({ min: 1, max: 6 }) })
  .chain(({ width, depth }) =>
    fc.record({
      rows: fc.array(fc.array(fc.constantFrom('.', '.', '.', '#'), { minLength: depth, maxLength: depth }).map((r) => r.join('')), {
        minLength: width,
        maxLength: width,
      }),
      types: fc.array(
        fc.record({
          radius: fc.integer({ min: SMALLEST_RADIUS, max: MAX_RADIUS }),
          extraWeight: fc.integer({ min: 0, max: 40 }),
          maxSpeed: fc.integer({ min: 0, max: MAX_STEP }),
        }),
        { minLength: 1, maxLength: 4 },
      ),
      units: fc.array(
        fc.record({ type: fc.nat(), factionId: fc.integer({ min: 0, max: 2 }), x: fc.integer({ min: 0, max: 1000 * width }), z: fc.integer({ min: 0, max: 1000 * depth }) }),
        { maxLength: 8 },
      ),
      seed: fc.integer({ min: 0, max: 0xffff_ffff }),
    }),
  );

test.prop([scene])(
  'T35.10 on random scenes with random morph and spawn requests, no tick ever ends with an overlapping pair or a unit penetrating a Blocking cell',
  ({ rows, types, units, seed }) => {
    const { grid } = level(rows);
    const ids = types.map((_, k) => `T${k}`);
    const style = { fogCost: 1, dangerCost: 0, crowdCost: 0 };
    // From its draws, each Tick: a morph into any type; a spawn of any type within a cell of itself, while its faction
    // has under CAP units; a move to any Cell, while it has no intent.
    const chaotic: FixtureBehaviour = {
      update: (unit, view) => {
        const draw = view.rng;
        const spawns: Effect[] =
          draw(2) % 2 === 0 && view.ownUnits.length < CAP
            ? [{ kind: 'spawn', typeId: ids[draw(3) % ids.length]!, position: position(unit.position.x + (draw(4) % 2001) - 1000, unit.position.z + (draw(5) % 2001) - 1000) }]
            : [];
        const result: BehaviourResult = {
          ...(draw(0) % 3 === 0 ? { morph: ids[draw(1) % ids.length]! } : {}),
          ...(unit.moveIntent === null ? { moveIntent: { target: cell(draw(6) % view.bounds.width, draw(7) % view.bounds.depth), style } } : {}),
          effects: spawns,
        };
        return result;
      },
    };
    const registry: UnitTypeRegistry = Object.fromEntries(
      types.map((t, k) => [
        ids[k],
        fixtureType(ids[k]!, { collisionRadius: t.radius, weight: lightestWeight(t.radius) + t.extraWeight, maxSpeed: () => t.maxSpeed, behavior: chaotic }),
      ]),
    );
    const radiusOf = (typeId: string) => registry[typeId]!.collisionRadius;
    const placed: { typeId: string; factionId: number; position: { x: number; z: number } }[] = [];
    for (const u of units) {
      const typeId = ids[u.type % ids.length]!;
      const at = position(u.x, u.z);
      if (hitsBlocking(grid, at, radiusOf(typeId))) continue;
      if (placed.some((p) => unitsOverlap(at, radiusOf(typeId), position(p.position.x, p.position.z), radiusOf(p.typeId)))) continue;
      placed.push({ typeId, factionId: u.factionId, position: { x: u.x, z: u.z } });
    }
    const match = createMatch(registry, level(rows, 2, placed), human(1, 2), seed);
    for (let t = 1; t <= TICKS; t++) {
      match.step();
      const all = match.observerView().units;
      all.forEach((a, k) => {
        expect(hitsBlocking(grid, a.position, radiusOf(a.typeId)), `unit ${a.id} at Tick ${t}`).toBe(false);
        for (const b of all.slice(k + 1)) {
          expect(unitsOverlap(a.position, radiusOf(a.typeId), b.position, radiusOf(b.typeId)), `units ${a.id} and ${b.id} at Tick ${t}`).toBe(false);
        }
      });
    }
  },
  60_000,
);
