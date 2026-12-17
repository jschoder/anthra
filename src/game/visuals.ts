import { Matrix, Mesh, MeshBuilder, Quaternion, type Scene, Vector3, VertexBuffer } from '@babylonjs/core';
import { Motion, type UnitTypeVisual, type UnitTypeVisualRegistry } from '../renderer/unitVisual';
import { UnitTypeId } from './unitTypeId';

// The starter roster's shapes, as in the tea-light-fill prototype: each inside the radius-1 footprint, base at Y = 0.

/** Moves `mesh`'s vertices up so that its base is at Y = 0. */
function onFloor(mesh: Mesh): Mesh {
  mesh.refreshBoundingInfo();
  mesh.bakeTransformIntoVertices(Matrix.Translation(0, -mesh.getBoundingInfo().boundingBox.minimum.y, 0));
  return mesh;
}

/** A ball of radius 1. */
export function ballMesh(name: string, scene: Scene): Mesh {
  return onFloor(MeshBuilder.CreateSphere(name, { diameter: 2, segments: 24 }, scene));
}

/** A cube of side √2: its corners lie on the circle. */
export function cubeMesh(name: string, scene: Scene): Mesh {
  return onFloor(MeshBuilder.CreateBox(name, { size: Math.SQRT2 }, scene));
}

/** A square pyramid, stretched up, its base corners on the circle and its edges along the cube's. */
export function pyramidMesh(name: string, scene: Scene): Mesh {
  const mesh = MeshBuilder.CreateCylinder(name, { height: 2.4, diameterTop: 0, diameterBottom: 2, tessellation: 4, cap: Mesh.CAP_START }, scene);
  mesh.bakeTransformIntoVertices(Matrix.RotationY(Math.PI / 4));
  mesh.convertToFlatShadedMesh();
  return onFloor(mesh);
}

/** A regular icosahedron with flat faces, turned to rest on a face like a die. */
export function d20Mesh(name: string, scene: Scene): Mesh {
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

const visual = (id: UnitTypeId, motion: Motion, build: (name: string, scene: Scene) => Mesh): UnitTypeVisual => ({
  id,
  motion,
  createMesh: (scene) => build(id, scene),
});

/** The game's UnitTypeVisuals, paired to `gameRegistries.unitTypes` by UnitTypeId. Browser only: a headless run never loads them. */
export const gameVisuals: UnitTypeVisualRegistry = {
  [UnitTypeId.Ball]: visual(UnitTypeId.Ball, Motion.Roll, ballMesh),
  [UnitTypeId.Cube]: visual(UnitTypeId.Cube, Motion.Hop, cubeMesh),
  [UnitTypeId.Pyramid]: visual(UnitTypeId.Pyramid, Motion.Hop, pyramidMesh),
  [UnitTypeId.D20]: visual(UnitTypeId.D20, Motion.Hop, d20Mesh),
  // A placeholder, until ticket 34 brings the crown's own mesh and Float.
  [UnitTypeId.Crown]: visual(UnitTypeId.Crown, Motion.Hop, ballMesh),
};
