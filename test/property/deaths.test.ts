import { fc, test } from '@fast-check/vitest';
import { expect } from 'vitest';
import type { Effect } from '../../src/sim/behaviour';
import { createMatch } from '../../src/sim/match';
import type { ViewUnit } from '../../src/sim/view';
import { type FixtureBehaviour, fixtureType } from '../fixtures/registry';
import { human, level } from '../fixtures/world';

/** Units at health 0 in a list of units, as `where` — which a test then expects to be empty. */
const atZero = (where: string, units: readonly Pick<ViewUnit, 'id' | 'health'>[]) => units.filter((u) => u.health === 0).map((u) => `${where}: unit ${u.id}`);

/**
 * A random scene on an open 6×6 Grid: up to 10 units of factions 0..2 in distinct cells, each seeing 0..3 cells.
 * Max health depends on the faction (50, 75 or 100), so a Conversion can clamp.
 */
const scenes = fc.uniqueArray(
  fc.record({ cell: fc.integer({ min: 0, max: 35 }), factionId: fc.integer({ min: 0, max: 2 }), sight: fc.integer({ min: 0, max: 3 }) }),
  { selector: (p) => p.cell, maxLength: 10 },
);

// A view's `deaths` entries are not units in it: they are the Observable fields of removed units, at health 0 ([30]).
test.prop([scenes, fc.integer({ min: 0, max: 0xffff_ffff })])(
  'T30.6 no unit in any view has health = 0',
  (placements, seed) => {
    const seenAtZero: string[] = [];
    // Each Tick, damages or heals each unit it sees (itself included) with a random amount, and sometimes converts.
    const brawler: FixtureBehaviour = {
      update: (unit, view) => {
        seenAtZero.push(...atZero(`Tick ${view.tick}, unit ${unit.id}'s Behaviour view`, [...view.ownUnits, ...view.visibleOthers]));
        const effects: Effect[] = [...view.ownUnits, ...view.visibleOthers].flatMap((u, k) => {
          const draw = view.rng(k);
          if (draw % 3 === 0) return [];
          return [{ kind: draw % 3 === 1 ? 'damage' : 'heal', target: u.id, amount: 1 + (draw % 60) }];
        });
        return { effects, ...(view.rng(99) % 20 === 0 ? { convertToNeutral: true } : {}) };
      },
    };
    const registry = Object.fromEntries(
      [0, 1, 2, 3].map((r) => [`Brawler${r}`, fixtureType(`Brawler${r}`, { sightRange: () => r, maxHealth: (f) => 50 + 25 * f.id, behavior: brawler })]),
    );
    const units = placements.map((p) => ({
      typeId: `Brawler${p.sight}`,
      factionId: p.factionId,
      position: { x: 1000 * Math.floor(p.cell / 6) + 500, z: 1000 * (p.cell % 6) + 500 },
    }));
    const match = createMatch(registry, level(Array(6).fill('......'), 2, units), human(1, 2), seed);
    for (let t = 0; t <= 30; t++) {
      seenAtZero.push(...atZero(`Tick ${t}, Observer view`, match.observerView().units));
      for (const factionId of [0, 1, 2]) {
        const view = match.factionView(factionId);
        seenAtZero.push(...atZero(`Tick ${t}, faction ${factionId}'s view`, [...view.ownUnits, ...view.visibleOthers]));
      }
      match.step();
    }
    expect(seenAtZero).toEqual([]);
  },
  30_000,
);
