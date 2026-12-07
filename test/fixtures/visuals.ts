import { Matrix, Mesh, MeshBuilder, Quaternion, Vector3, VertexBuffer } from '@babylonjs/core';
import { Motion, type UnitTypeVisual, type UnitTypeVisualRegistry } from '../../src/renderer/unitVisual';
import type { UnitTypeRegistry } from '../../src/sim/unitType';
import { fixtureType } from './registry';

/** The four test shapes of T27.2, as in the tea-light-fill prototype. */
export enum FixtureShape {
  Ball = 'Ball',
  Cube = 'Cube',
  Pyramid = 'Pyramid',
  D20 = 'D20',
}

/** Moves `mesh`'s vertices up so that its base is at Y = 0. */
function onFloor(mesh: Mesh): Mesh {
  mesh.refreshBoundingInfo();
  mesh.bakeTransformIntoVertices(Matrix.Translation(0, -mesh.getBoundingInfo().boundingBox.minimum.y, 0));
  return mesh;
}

/** A regular icosahedron with flat faces, turned to rest on a face like a die. */
function d20(name: string, scene: Parameters<UnitTypeVisual['createMesh']>[0]): Mesh {
  const mesh = MeshBuilder.CreateIcoSphere(name, { radius: 1, subdivisions: 1, flat: true }, scene);
  const p = mesh.getVerticesData(VertexBuffer.PositionKind)!;
  const idx = mesh.getIndices()!;
  const vertex = (k: number) => Vector3.FromArray(p, idx[k]! * 3);
  // A regular solid's face normal is parallel to its face centroid.
  const down = vertex(0).add(vertex(1)).add(vertex(2)).normalize();
  const turn = new Quaternion();
  Quaternion.FromUnitVectorsToRef(down, new Vector3(0, -1, 0), turn);
  const rotation = new Matrix();
  turn.toRotationMatrix(rotation);
  mesh.bakeTransformIntoVertices(rotation);
  return onFloor(mesh);
}

const visual = (id: FixtureShape, motion: Motion, createMesh: UnitTypeVisual['createMesh']): UnitTypeVisual => ({ id, motion, createMesh });

/** The fixture UnitTypeVisuals: each shape inside the radius-1 footprint, base at Y = 0. */
export const fixtureVisuals: UnitTypeVisualRegistry = {
  [FixtureShape.Ball]: visual(FixtureShape.Ball, Motion.Roll, (scene) =>
    onFloor(MeshBuilder.CreateSphere(FixtureShape.Ball, { diameter: 2, segments: 24 }, scene)),
  ),
  // Side √2: its corners lie on the circle.
  [FixtureShape.Cube]: visual(FixtureShape.Cube, Motion.Hop, (scene) => onFloor(MeshBuilder.CreateBox(FixtureShape.Cube, { size: Math.SQRT2 }, scene))),
  // A square pyramid, stretched up, its base corners on the circle and its edges along the cube's.
  [FixtureShape.Pyramid]: visual(FixtureShape.Pyramid, Motion.Hop, (scene) => {
    const mesh = MeshBuilder.CreateCylinder(FixtureShape.Pyramid, { height: 2.4, diameterTop: 0, diameterBottom: 2, tessellation: 4, cap: Mesh.CAP_START }, scene);
    mesh.bakeTransformIntoVertices(Matrix.RotationY(Math.PI / 4));
    mesh.convertToFlatShadedMesh();
    return onFloor(mesh);
  }),
  [FixtureShape.D20]: visual(FixtureShape.D20, Motion.Hop, (scene) => d20(FixtureShape.D20, scene)),
};

/** A fixture UnitType for every fixture shape, all of `collisionRadius`. */
export function shapeTypes(collisionRadius = 400): UnitTypeRegistry {
  return Object.fromEntries(Object.values(FixtureShape).map((id) => [id, fixtureType(id, { collisionRadius })]));
}
