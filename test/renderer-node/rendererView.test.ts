import { describe, expect, test } from 'vitest';
import { factionColours } from '../../src/renderer/factionColour';
import { rendererView } from '../../src/renderer/rendererView';
import { Motion } from '../../src/renderer/unitVisual';
import { createViewIntake } from '../../src/renderer/viewIntake';
import type { Faction } from '../../src/sim/faction';
import { loadLevel } from '../../src/sim/level';
import { createMatch } from '../../src/sim/match';
import { fixtureType } from '../fixtures/registry';
import { human, levelJson } from '../fixtures/world';

const colourOf = factionColours([
  { id: 1, player: 'human', colour: '#e0352b' },
  { id: 2, player: 'human', colour: '#3fe0b5' },
]);

// Max health depends on the owner's Tech state, which no other faction's view carries ([29]).
const unitTypes = {
  Scout: fixtureType('Scout', { collisionRadius: 300, sightRange: () => 3 }),
  Tank: fixtureType('Tank', { collisionRadius: 400, maxHealth: (f: Faction) => ((f.tech as { armour?: number }).armour ?? 100) }),
};

describe('Renderer view', () => {
  test('T29.4 everything the Renderer needs to draw a visible enemy comes from the Faction view alone', () => {
    const json = {
      ...levelJson(['....', '....'], 2, [
        { typeId: 'Scout', factionId: 1, position: { x: 500, z: 500 } },
        { typeId: 'Tank', factionId: 2, position: { x: 1500, z: 2500 }, heading: 1024 },
      ]),
      startingState: [{ factionId: 2, tech: { armour: 300 } }],
    };
    const match = createMatch(unitTypes, loadLevel(json), human(1, 2), 7);
    // Pure data, as it crosses from the Worker: the Match takes no further part.
    const view = rendererView(structuredClone(match.factionView(1)));
    const noMesh = () => {
      throw new Error('no meshes in Node');
    };
    const visuals = { Scout: { id: 'Scout', motion: Motion.Hop, createMesh: noMesh }, Tank: { id: 'Tank', motion: Motion.Roll, createMesh: noMesh } };
    const intake = createViewIntake(unitTypes, visuals, colourOf);
    intake.receive(view, 0);
    const drawn = intake.drawnAt(0);
    expect(drawn).toHaveLength(2);
    // Full health under faction 2's Tech: 300 of 300, where the baseline max health would be 100.
    expect(drawn.find((u) => u.typeId === 'Tank')).toEqual({ id: 2, typeId: 'Tank', x: 1.5, y: 0, z: 2.5, heading: 1024, scale: 0.4, colour: colourOf(2), fill: 1, tiltX: 0, tiltZ: 0, rise: 0, seed: 0, lean: 0, stretch: 1, morph: null });
  });

  test("a Faction view's terrain is its Terrain memory and Visible set, its units are its own and the others it sees, and its deaths are its own", () => {
    const json = levelJson(['.....'], 2, [
      { typeId: 'Scout', factionId: 1, position: { x: 500, z: 500 } },
      { typeId: 'Tank', factionId: 2, position: { x: 500, z: 2500 } },
      { typeId: 'Tank', factionId: 2, position: { x: 500, z: 4500 } },
    ]);
    const factionView = createMatch(unitTypes, loadLevel(json), human(1, 2), 7).factionView(1);
    const view = rendererView(factionView);
    expect(view.bounds).toEqual(factionView.bounds);
    expect(view.memory).toBe(factionView.memory);
    expect(view.visible).toBe(factionView.visible);
    expect(view.units).toEqual([...factionView.ownUnits, ...factionView.visibleOthers]);
    expect(view.units.map((u) => u.id)).toEqual([1, 2]); // the far Tank is out of sight
    expect(view.deaths).toBe(factionView.deaths);
  });

  test('the Observer view draws as a view that has explored and sees every cell, with every unit and every death', () => {
    const json = levelJson(['.#', '..', '#.'], 1, [{ typeId: 'Tank', factionId: 1, position: { x: 1500, z: 500 } }]);
    const observerView = createMatch(unitTypes, loadLevel(json), human(1), 7).observerView();
    const view = rendererView(observerView);
    expect(view.bounds).toEqual({ width: 3, depth: 2 });
    expect([...view.memory.heights]).toEqual([0, 1, 0, 0, 1, 0]);
    expect([...view.memory.explored]).toEqual([1, 1, 1, 1, 1, 1]);
    expect([...view.visible]).toEqual([1, 1, 1, 1, 1, 1]);
    expect(view.units).toBe(observerView.units);
    expect(view.deaths).toBe(observerView.deaths);
  });
});
