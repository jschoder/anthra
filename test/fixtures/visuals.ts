import type { Mesh, Scene } from '@babylonjs/core';
import { ballMesh, cubeMesh, d20Mesh, pyramidMesh } from '../../src/game/visuals';
import { Motion, type UnitTypeVisual, type UnitTypeVisualRegistry } from '../../src/renderer/unitVisual';
import type { UnitTypeRegistry } from '../../src/sim/unitType';
import { fixtureType } from './registry';

/** The four test shapes of T27.2: the game's, as in the tea-light-fill prototype. */
export enum FixtureShape {
  Ball = 'Ball',
  Cube = 'Cube',
  Pyramid = 'Pyramid',
  D20 = 'D20',
}

const visual = (id: FixtureShape, motion: Motion, build: (name: string, scene: Scene) => Mesh): UnitTypeVisual => ({
  id,
  motion,
  createMesh: (scene) => build(id, scene),
});

/** The fixture UnitTypeVisuals: each shape inside the radius-1 footprint, base at Y = 0. */
export const fixtureVisuals: UnitTypeVisualRegistry = {
  [FixtureShape.Ball]: visual(FixtureShape.Ball, Motion.Roll, ballMesh),
  [FixtureShape.Cube]: visual(FixtureShape.Cube, Motion.Hop, cubeMesh),
  [FixtureShape.Pyramid]: visual(FixtureShape.Pyramid, Motion.Hop, pyramidMesh),
  [FixtureShape.D20]: visual(FixtureShape.D20, Motion.Hop, d20Mesh),
};

/** A fixture UnitType for every fixture shape, all of `collisionRadius`. */
export function shapeTypes(collisionRadius = 400): UnitTypeRegistry {
  return Object.fromEntries(Object.values(FixtureShape).map((id) => [id, fixtureType(id, { collisionRadius })]));
}
