import { Color3, Engine, Matrix, Vector3 } from '@babylonjs/core';
import { afterEach, describe, expect, test } from 'vitest';
import { VOID_COLOUR, applyCamera, createScene } from '../../src/renderer/scene';
import { type CameraState, groundAxes, panBounds } from '../../src/renderer/camera';
import { BLOCK_HEIGHT, terrainAccessor } from '../../src/renderer/terrain';
import { createTerrain } from '../../src/renderer/terrainMesh';
import { packGrid } from '../../src/sim/grid';
import { level } from '../fixtures/world';

const [W, H] = [400, 300];
const engines: Engine[] = [];
afterEach(() => engines.splice(0).forEach((e) => e.dispose()));

/** Renders `rows` (string k = X) at `camera`, and returns a pixel reader in screen coordinates (origin top-left). */
async function render(rows: string[], camera: Partial<CameraState> = {}) {
  const canvas = document.createElement('canvas');
  Object.assign(canvas.style, { width: `${W}px`, height: `${H}px` });
  [canvas.width, canvas.height] = [W, H];
  document.body.append(canvas);
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true });
  engines.push(engine);
  const { grid } = level(rows);
  const view = createScene(engine);
  const terrain = createTerrain(view.scene, grid.width, grid.depth, terrainAccessor(packGrid(grid)));
  const state: CameraState = { target: { x: grid.width / 2, z: grid.depth / 2 }, cellsVisible: 16, facing: 0, turns: [], turnMs: 0, ...camera };
  applyCamera(view.camera, state, W / H);
  await withTimeout(view.scene.whenReadyAsync(), 'terrain materials never became ready (shader compile error?)');
  view.scene.render();
  const pixels = (await engine.readPixels(0, 0, W, H)) as Uint8Array;
  const project = (x: number, y: number, z: number) =>
    Vector3.Project(new Vector3(x, y, z), Matrix.Identity(), view.scene.getTransformMatrix(), view.camera.viewport.toGlobal(W, H));
  /** RGB at the screen pixel showing world point (x, y, z). Rows in `pixels` run bottom-up. */
  const at = (x: number, y: number, z: number) => {
    const p = project(x, y, z);
    const k = ((H - 1 - Math.floor(p.y)) * W + Math.floor(p.x)) * 4;
    return [pixels[k]!, pixels[k + 1]!, pixels[k + 2]!];
  };
  return { ...view, terrain, state, at, project, pixels };
}

function withTimeout<T>(promise: Promise<T>, message: string): Promise<T> {
  return Promise.race([promise, new Promise<T>((_, reject) => setTimeout(() => reject(new Error(message)), 5000))]);
}

const closeTo = (a: number[], b: number[], tolerance = 2) => a.every((c, k) => Math.abs(c - b[k]!) <= tolerance);
const VOID_RGB = Color3.FromHexString(VOID_COLOUR).asArray().map((c) => Math.round(c * 255));

describe('terrain in Chromium', () => {
  test('T41.10 every terrain material compiles (WebGL2, SwiftShader)', async () => {
    const { terrain } = await render(['....', '.#..', '....']);
    expect(terrain.materials.length).toBeGreaterThanOrEqual(3);
    for (const material of terrain.materials) {
      const meshes = terrain.meshes.filter((m) => m.material === material);
      expect(meshes.length, `material ${material.name} draws something`).toBeGreaterThan(0);
      for (const mesh of meshes) {
        const effect = mesh.subMeshes[0]!.effect!;
        expect(effect.getCompilationError()).toBe('');
        expect(material.isReady(mesh)).toBe(true);
      }
    }
  });

  test('T41.8 along a lit run of block faces, pixels at cell boundaries match their neighbours (no seams)', async () => {
    // At Facing 0 the camera looks toward +X and +Z, so −X faces (lit from screen-left) and −Z faces show.
    const rows = Array.from({ length: 14 }, (_, i) =>
      Array.from({ length: 10 }, (_, j) => ((i === 3 && j >= 2 && j <= 8) || (j === 4 && i >= 6 && i <= 12) ? '#' : '.')).join(''),
    );
    const { at } = await render(rows, { target: { x: 7, z: 5 } });
    const floor = at(1.5, 0, 1.5);
    const top = at(3.5, BLOCK_HEIGHT, 5.5);
    type Point = [number, number, number];
    const runs: { face: (b: number, y: number) => Point; boundaries: number[]; litFromLeft: boolean }[] = [
      { face: (b, y) => [3, y, b], boundaries: [3, 4, 5, 6, 7, 8], litFromLeft: true }, // −X face, x = 3
      { face: (b, y) => [b, y, 4], boundaries: [7, 8, 9, 10, 11, 12], litFromLeft: false }, // −Z face, z = 4
    ];
    for (const { face, boundaries, litFromLeft } of runs) {
      for (const b of boundaries) {
        for (const y of [0.3, 0.5, 0.7]) {
          const here = at(...face(b, y));
          expect(closeTo(here, floor) || closeTo(here, top), `face at ${b} is a face, not floor or top`).toBe(false);
          // The tuned look lights a screen-left face to exactly the void colour, so only the
          // screen-right face can show it is drawn (winding for every quad: terrain.test.ts in Node).
          if (!litFromLeft) expect(closeTo(here, VOID_RGB), `face at ${b} is drawn`).toBe(false);
          expect(at(...face(b - 0.15, y)), `boundary ${b}, y ${y}, before`).toEqual(here);
          expect(at(...face(b + 0.15, y)), `boundary ${b}, y ${y}, after`).toEqual(here);
        }
      }
    }
  });

  test('the void around the map is drawn exactly as the background void', async () => {
    const { at } = await render(['....', '....', '....']);
    expect(closeTo(at(5, BLOCK_HEIGHT, 2), VOID_RGB, 1)).toBe(true); // on the void frame
    expect(closeTo(at(1.5, 0, 1.5), VOID_RGB)).toBe(false); // floor
  });

  for (const facing of [0, 1, 2, 3]) {
    test(`T15.1 with Babylon projecting at Facing ${facing}: at the pan clamp, side rim corners touch the screen edge and the others stay on screen`, async () => {
      const [width, depth, zoom] = [40, 30, 16];
      const b = panBounds(width, depth, zoom, W / H, facing);
      const rows = Array.from({ length: width }, () => '.'.repeat(depth));
      const cases = [
        { target: { x: b.minX, z: b.maxZ }, corner: [0, depth] },
        { target: { x: b.maxX, z: b.minZ }, corner: [width, 0] },
        { target: { x: b.minX, z: b.minZ }, corner: [0, 0] },
        { target: { x: b.maxX, z: b.maxZ }, corner: [width, depth] },
      ];
      const { right } = groundAxes(facing);
      for (const { target, corner } of cases) {
        const { project } = await render(rows, { target, cellsVisible: zoom, facing });
        const p = project(corner[0]!, BLOCK_HEIGHT, corner[1]!);
        expect(p.x).toBeGreaterThanOrEqual(-0.5);
        expect(p.x).toBeLessThanOrEqual(W + 0.5);
        expect(p.y).toBeGreaterThanOrEqual(-0.5);
        expect(p.y).toBeLessThanOrEqual(H + 0.5);
        // At 4:3 the half ground depth exceeds the half width, so the rim corners out along the
        // screen-right axis (±√2 along it from the map centre's diagonal) bind exactly, each on its side.
        const along = Math.sign(corner[0]! - width / 2) * right.x + Math.sign(corner[1]! - depth / 2) * right.z;
        if (Math.abs(along) > 1) expect(p.x).toBeCloseTo(along > 0 ? W : 0, 1);
      }
    });
  }

  test('the lights turn with the camera: a scene symmetric under 90° turns renders the same at every Facing', async () => {
    const rows = Array.from({ length: 9 }, (_, i) => Array.from({ length: 9 }, (_, j) => (i === 4 && j === 4 ? '#' : '.')).join(''));
    const shot = async (facing: number) => (await render(rows, { target: { x: 4.5, z: 4.5 }, facing })).pixels;
    const reference = await shot(0);
    for (const facing of [1, 2, 3]) {
      const pixels = await shot(facing);
      let differing = 0;
      for (let k = 0; k < pixels.length; k += 4) {
        if (!closeTo([pixels[k]!, pixels[k + 1]!, pixels[k + 2]!], [reference[k]!, reference[k + 1]!, reference[k + 2]!])) differing++;
      }
      // Only edge pixels may differ (rounding in the turned projection); unturned lights differ on ~750.
      expect(differing, `pixels differing from Facing 0 at Facing ${facing}`).toBeLessThan(50);
    }
  });
});
