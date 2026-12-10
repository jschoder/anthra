import { Color3, Engine, Matrix, type Mesh, RawTexture, Vector3, VertexBuffer } from '@babylonjs/core';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { VOID_COLOUR, applyCamera, createScene } from '../../src/renderer/scene';
import { type CameraState, groundAxes, panBounds } from '../../src/renderer/camera';
import { FOG_FADE_MS } from '../../src/renderer/fog';
import { groundOnScreen } from '../../src/renderer/renderer';
import { BLOCK_HEIGHT, TERRAIN_CHUNK } from '../../src/renderer/terrain';
import { createTerrain } from '../../src/renderer/terrainMesh';
import { TERRAIN_TWEEN_MS } from '../../src/renderer/terrainTween';
import { TICK_MS } from '../../src/sim/match';
import { rendererViewOf } from '../fixtures/rendererView';

const [W, H] = [400, 300];
const engines: Engine[] = [];
afterEach(() => engines.splice(0).forEach((e) => e.dispose()));

/**
 * Draws `rows` (as `rendererViewOf` reads them, string k = X) at `camera`, the view arrived at time 0.
 * `frame` renders at wall-clock `now` (default: the fog has faded in) and returns a pixel reader in
 * screen coordinates (origin top-left).
 */
function stage(rows: string[], camera: Partial<CameraState> = {}) {
  const canvas = document.createElement('canvas');
  Object.assign(canvas.style, { width: `${W}px`, height: `${H}px` });
  [canvas.width, canvas.height] = [W, H];
  document.body.append(canvas);
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true });
  engines.push(engine);
  const seen = rendererViewOf(rows);
  const view = createScene(engine);
  const terrain = createTerrain(view.scene, seen.bounds.width, seen.bounds.depth, []);
  terrain.receive(seen, 0);
  let state: CameraState = { target: { x: seen.bounds.width / 2, z: seen.bounds.depth / 2 }, cellsVisible: 16, facing: 0, turns: [], turnMs: 0, ...camera };
  const project = (x: number, y: number, z: number) =>
    Vector3.Project(new Vector3(x, y, z), Matrix.Identity(), view.scene.getTransformMatrix(), view.camera.viewport.toGlobal(W, H));
  async function frame(now = FOG_FADE_MS) {
    applyCamera(view.camera, state, W / H);
    terrain.draw(now, groundOnScreen(state, W / H));
    await withTimeout(view.scene.whenReadyAsync(), 'terrain materials never became ready (shader compile error?)');
    view.scene.render();
    const pixels = (await engine.readPixels(0, 0, W, H)) as Uint8Array;
    /** RGB at the screen pixel showing world point (x, y, z). Rows in `pixels` run bottom-up. */
    const at = (x: number, y: number, z: number) => {
      const p = project(x, y, z);
      const k = ((H - 1 - Math.floor(p.y)) * W + Math.floor(p.x)) * 4;
      return [pixels[k]!, pixels[k + 1]!, pixels[k + 2]!];
    };
    return { at, pixels };
  }
  const moveTo = (camera: Partial<CameraState>) => (state = { ...state, ...camera });
  return { ...view, terrain, project, frame, moveTo };
}

/** Draws `rows` at `camera` once the fog has faded in: see `stage`. */
async function render(rows: string[], camera: Partial<CameraState> = {}) {
  const s = stage(rows, camera);
  return { ...s, ...(await s.frame()) };
}

function withTimeout<T>(promise: Promise<T>, message: string): Promise<T> {
  return Promise.race([promise, new Promise<T>((_, reject) => setTimeout(() => reject(new Error(message)), 5000))]);
}

const closeTo = (a: number[], b: number[], tolerance = 2) => a.every((c, k) => Math.abs(c - b[k]!) <= tolerance);
const VOID_RGB = Color3.FromHexString(VOID_COLOUR).asArray().map((c) => Math.round(c * 255));

/**
 * The Tick terrain changes in: late enough that the first view has faded in. Each view restarts the fade from the
 * shade shown, so with a view per Tick it only nears its end geometrically: 40 fade times is well past its last step.
 */
const CHANGE = Math.ceil((40 * FOG_FADE_MS) / TICK_MS);
/** Views arrive on time, so the Tick drawn at wall-clock `now` is now / TICK_MS − 1: a change's tween is `age` ms in at this time. */
const tweenAt = (age: number) => (CHANGE + 1) * TICK_MS + age;

/**
 * `stage(before)`, then fed a view per Tick as wall-clock time passes: `before` until Tick CHANGE, `after` from
 * then on. `frame(now)` renders at `now`.
 */
function changing(before: string[], after: string[], camera: Partial<CameraState> = {}) {
  const s = stage(before, camera);
  let next = 1;
  const frame = (now: number) => {
    for (; next * TICK_MS <= now; next++) s.terrain.receive(rendererViewOf(next < CHANGE ? before : after), next * TICK_MS);
    return s.frame(now);
  };
  return { ...s, frame };
}

/** The block top of the one moving block `s` draws. */
const topOfMoving = (s: { terrain: { meshes: readonly Mesh[] } }) => {
  const moving = s.terrain.meshes.filter((m) => m.name.startsWith('moving') && m.isEnabled());
  expect(moving).toHaveLength(1);
  return Math.max(...[...moving[0]!.getVerticesData(VertexBuffer.PositionKind)!].filter((_, k) => k % 3 === 1));
};

/**
 * How many pixels two renders differ at by more than rounding, not counting lines one pixel wide: a pixel counts
 * if the pixels right of it and below it differ too.
 */
const differing = (a: Uint8Array, b: Uint8Array) => {
  const differs = (p: number) => !closeTo([a[4 * p]!, a[4 * p + 1]!, a[4 * p + 2]!], [b[4 * p]!, b[4 * p + 1]!, b[4 * p + 2]!]);
  let count = 0;
  for (let p = 0; p < W * (H - 1); p++) if (p % W < W - 1 && differs(p) && differs(p + 1) && differs(p + W)) count++;
  return count;
};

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

  test('T41.9 an explored cell outside the visible mask is darker than a visible one and lighter than the void, and an unexplored cell equals the void', async () => {
    // From X = 0: visible, remembered, unexplored. Floor in the low Z half, blocks in the high.
    const rows = ['......####', '......####', '::::::====', '::::::====', '??????????', '??????????'];
    const { at } = await render(rows, { target: { x: 3, z: 5 }, cellsVisible: 12 });
    const luminance = ([r, g, b]: number[]) => 0.299 * r! + 0.587 * g! + 0.114 * b!;
    const unexplored = at(4.5, 0, 2.5);
    expect(closeTo(unexplored, VOID_RGB, 1), `unexplored ${unexplored}`).toBe(true);
    for (const [name, y, z] of [['floor', 0, 2.5], ['block top', BLOCK_HEIGHT, 7.5]] as const) {
      const [visible, remembered] = [at(1.5, y, z), at(3.5, y, z)];
      expect(luminance(remembered), `${name}: remembered ${remembered} vs visible ${visible}`).toBeLessThan(luminance(visible) - 3);
      expect(luminance(remembered), `${name}: remembered ${remembered} vs void`).toBeGreaterThan(luminance(VOID_RGB) + 3);
    }
  });

  test('the first view fades in from void: at its arrival every cell is drawn as void, one fade time later lit', async () => {
    const s = stage(['....', '.#..', '....']);
    // Points no block or void frame hides from the camera.
    const points: [number, number, number][] = [[2.5, 0, 3.5], [1.5, BLOCK_HEIGHT, 1.5]];
    const atArrival = await s.frame(0);
    for (const p of points) expect(closeTo(atArrival.at(...p), VOID_RGB, 1), `${p} at arrival`).toBe(true);
    const faded = await s.frame(FOG_FADE_MS);
    for (const p of points) expect(closeTo(faded.at(...p), VOID_RGB), `${p} one fade time later`).toBe(false);
  });

  test('fog textures upload only for chunks on screen: once when a view arrives, once when one comes into view', async () => {
    const rows = Array.from({ length: 2 * TERRAIN_CHUNK }, () => '....');
    const s = stage(rows, { target: { x: 3.5, z: 2 } });
    const update = vi.spyOn(RawTexture.prototype, 'update');
    const uploads = async () => {
      update.mockClear();
      await s.frame();
      return update.mock.contexts.map((t) => (t as RawTexture).name);
    };
    try {
      expect(await uploads()).toEqual(['fog 0,0']);
      expect(await uploads()).toEqual([]);
      s.moveTo({ target: { x: TERRAIN_CHUNK + 36.5, z: 2 } });
      expect(await uploads()).toEqual(['fog 1,0']);
      s.terrain.receive(rendererViewOf(rows.map(() => '::::')), 1000);
      expect(await uploads()).toEqual(['fog 1,0']);
      s.moveTo({ target: { x: 3.5, z: 2 } });
      expect(await uploads()).toEqual(['fog 0,0']);
    } finally {
      update.mockRestore();
    }
  });

  test('the void around the map is drawn exactly as the background void', async () => {
    const { at } = await render(['....', '....', '....']);
    expect(closeTo(at(5, BLOCK_HEIGHT, 2), VOID_RGB, 1)).toBe(true); // on the void frame
    expect(closeTo(at(1.5, 0, 1.5), VOID_RGB)).toBe(false); // floor
  });

  test('T48.7 a block seen sinking or rising is drawn as the old terrain when its tween starts, part-way through it, and as the new terrain at its end', async () => {
    // Column X = 2: the changing cell at Z = 2, a block that stays beside it at Z = 3, whose face toward it shows.
    const [block, floor] = [['.....', '.....', '..##.', '.....', '.....'], ['.....', '.....', '...#.', '.....', '.....']];
    const camera = { target: { x: 2.5, z: 2.5 }, cellsVisible: 5 };
    for (const [before, after] of [[block, floor], [floor, block]] as const) {
      const name = before === block ? 'sinking' : 'rising';
      // The old and the new terrain as they stand, fed the same views as wall-clock time passes, so with the same fog.
      const [s, oldTerrain, newTerrain] = [changing(before, after, camera), changing(before, before, camera), changing(after, after, camera)];
      const shots = async (age: number) => (await Promise.all([s, oldTerrain, newTerrain].map(async (x) => (await x.frame(tweenAt(age))).pixels))) as [Uint8Array, Uint8Array, Uint8Array];
      const [start, oldAtStart, newAtStart] = await shots(0);
      expect(differing(oldAtStart, newAtStart), `${name}: the change shows`).toBeGreaterThan(1000);
      // Edges may differ by a pixel: the moving block's faces are not the chunk's.
      expect(differing(start, oldAtStart), `${name}: as it starts`).toBe(0);
      const [mid, oldAtMid, newAtMid] = await shots(TERRAIN_TWEEN_MS / 2);
      expect(differing(mid, oldAtMid), `${name}: half way, against the old terrain`).toBeGreaterThan(300);
      expect(differing(mid, newAtMid), `${name}: half way, against the new terrain`).toBeGreaterThan(300);
      // Above the moving top, the block beside it shows its face toward it: no hole into the void.
      const { at } = await s.frame(tweenAt(TERRAIN_TWEEN_MS / 2));
      const top = topOfMoving(s);
      expect(top, `${name}: half way`).toBeGreaterThan(0);
      expect(top, `${name}: half way`).toBeLessThan(BLOCK_HEIGHT);
      for (const x of [2.25, 2.5, 2.75]) expect(closeTo(at(x, (top + 1) / 2, 3), VOID_RGB), `${name}: the face beside it at X ${x}`).toBe(false);
      const [end, , newAtEnd] = await shots(TERRAIN_TWEEN_MS);
      expect(differing(end, newAtEnd), `${name}: at its end`).toBe(0);
    }
  });

  test('T48.8 a sinking block at Y = −0.5 next to a void edge draws no pixels below the floor', async () => {
    // The block at X = 3, Z = 3, everything toward the camera from it unexplored void.
    const before = ['???....', '???....', '???....', '???#...', '.......', '.......', '.......'];
    const after = ['???....', '???....', '???....', '???....', '.......', '.......', '.......'];
    const s = changing(before, after, { target: { x: 3.5, z: 3.5 }, cellsVisible: 4 });
    const { at } = await s.frame(tweenAt(TERRAIN_TWEEN_MS / 2));
    const top = topOfMoving(s);
    const base = top - BLOCK_HEIGHT;
    expect(base, 'part sunk').toBeLessThan(-0.25);
    expect(top, 'part sunk').toBeGreaterThan(0.25);
    expect(closeTo(at(3.5, top, 3.5), VOID_RGB), 'its top is drawn').toBe(false);
    // Its −Z face, turned toward the camera across the void: drawn above the floor, nothing below it.
    for (const x of [3.25, 3.5, 3.75]) {
      expect(closeTo(at(x, top / 2, 3), VOID_RGB), `above the floor at X ${x}`).toBe(false);
      for (const y of [base / 2, base / 4]) expect(closeTo(at(x, y, 3), VOID_RGB, 1), `below the floor at X ${x}, Y ${y}`).toBe(true);
    }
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
