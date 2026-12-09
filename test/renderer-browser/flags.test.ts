import { Engine, Matrix, Vector3 } from '@babylonjs/core';
import { afterEach, describe, expect, test } from 'vitest';
import type { CameraState } from '../../src/renderer/camera';
import { rgbOf } from '../../src/renderer/factionColour';
import { type DrawnFlag, GHOST_OPACITY } from '../../src/renderer/flagIntake';
import { COIN_RADIUS, RING_MIDDLE, SYMBOL_BOX, coinMiddle, createFlagLayer, flagLight } from '../../src/renderer/flags';
import { FOG_FADE_MS } from '../../src/renderer/fog';
import { applyCamera, createScene } from '../../src/renderer/scene';
import type { TerrainLight } from '../../src/renderer/terrainMesh';
import { createTerrain } from '../../src/renderer/terrainMesh';
import { FlagKind } from '../../src/sim/flags';
import { rendererViewOf, uniformRows } from '../fixtures/rendererView';

const [W, H] = [400, 300];
const engines: Engine[] = [];
afterEach(() => engines.splice(0).forEach((e) => e.dispose()));

const RED = rgbOf('#e0352b');
const MINT = rgbOf('#3fe0b5');
type Pixel = readonly number[];

const flagAt = (fields: Partial<DrawnFlag> = {}): DrawnFlag => ({
  key: 1,
  kind: FlagKind.Attack,
  colour: RED,
  x: 3.5,
  z: 3.5,
  floor: 0,
  beamFoot: 0,
  ring: true,
  size: 1,
  opacity: 1,
  spin: 0,
  ...fields,
});

function withTimeout<T>(promise: Promise<T>, message: string): Promise<T> {
  return Promise.race([promise, new Promise<T>((_, reject) => setTimeout(() => reject(new Error(message)), 5000))]);
}

/** The Renderer's scene over 7 × 7 visible floor, with the Flag layer. No MSAA. */
function stage(camera: Partial<CameraState> = {}) {
  const canvas = document.createElement('canvas');
  Object.assign(canvas.style, { width: `${W}px`, height: `${H}px` });
  [canvas.width, canvas.height] = [W, H];
  document.body.append(canvas);
  const engine = new Engine(canvas, false, { preserveDrawingBuffer: true });
  engines.push(engine);
  const view = createScene(engine);
  const terrain = createTerrain(view.scene, 7, 7, []);
  terrain.receive(rendererViewOf(uniformRows(7, 7, '.')), 0);
  const layer = createFlagLayer(view.scene, view.camera);
  const state: CameraState = { target: { x: 3.5, z: 3.5 }, cellsVisible: 8, facing: 0, turns: [], turnMs: 0, ...camera };
  applyCamera(view.camera, state, W / H);
  const project = (x: number, y: number, z: number) =>
    Vector3.Project(new Vector3(x, y, z), Matrix.Identity(), view.scene.getTransformMatrix(), view.camera.viewport.toGlobal(W, H));

  /** Draws `flags`, the terrain lit by `lights`, renders a frame and returns its pixels. */
  async function shot(flags: readonly DrawnFlag[], lights: readonly TerrainLight[] = flags.map(flagLight)) {
    layer.draw(flags);
    terrain.draw(FOG_FADE_MS, { x0: 0, x1: 7, z0: 0, z1: 7 }, lights);
    await withTimeout(view.scene.whenReadyAsync(), 'flag materials never became ready (shader compile error?)');
    view.scene.render();
    const pixels = (await engine.readPixels(0, 0, W, H)) as Uint8Array;
    /** RGB where world point (x, y, z) lands on screen. Rows in `pixels` run bottom-up. */
    const at = (x: number, y: number, z: number): Pixel => {
      const p = project(x, y, z);
      const k = ((H - 1 - Math.floor(p.y)) * W + Math.floor(p.x)) * 4;
      return [pixels[k]!, pixels[k + 1]!, pixels[k + 2]!];
    };
    return { pixels, at };
  }
  return { ...view, layer, shot };
}

const brightness = (p: Pixel) => p[0]! + p[1]! + p[2]!;
/** How much redder than green: positive for red, negative for mint. */
const redness = (p: Pixel) => p[0]! - p[1]!;
const distance = (a: Pixel, b: Pixel) => Math.hypot(...a.map((c, k) => c - b[k]!));
/** The channel a pixel or colour is strongest in. */
const strongest = (p: readonly number[]) => p.indexOf(Math.max(...p));
/** The middle of `flag`'s coin, and a point on its pane `share` of the coin radius to its local +X. */
const coin = (flag: DrawnFlag) => {
  const y = coinMiddle(flag);
  const side = Math.cos(flag.spin) * COIN_RADIUS * SYMBOL_BOX * flag.size;
  return { middle: [flag.x, y, flag.z] as const, pane: (share: number) => [flag.x + share * side, y, flag.z] as const };
};

describe('Flag look in Chromium', () => {
  test('every Flag material compiles, for every kind, in two colours, with the terrain they light', async () => {
    const s = stage();
    const empty = (await s.shot([])).pixels;
    const flags = Object.values(FlagKind).flatMap((kind, k) => [
      flagAt({ key: 2 * k, kind, x: 1.5 + k, z: 2.5 }),
      flagAt({ key: 2 * k + 1, kind, colour: MINT, x: 1.5 + k, z: 4.5, ring: false, spin: 1 }),
    ]);
    expect((await s.shot(flags)).pixels).not.toEqual(empty);
  });

  test("a Flag's coin is drawn in its Faction colour", async () => {
    const s = stage();
    const red = flagAt();
    const mint = flagAt({ key: 2, colour: MINT });
    const [onRed, onMint] = [(await s.shot([red])).at(...coin(red).middle), (await s.shot([mint])).at(...coin(mint).middle)];
    expect(strongest(onRed)).toBe(strongest(RED));
    expect(strongest(onMint)).toBe(strongest(MINT));
    expect(redness(onRed)).toBeGreaterThan(redness(onMint));
  });

  test('the flat symbol shows on both faces of the coin, brighter than the pane around it', async () => {
    const s = stage();
    // At spin 0 the camera sees the coin's −Z face, at spin π its +Z face.
    for (const spin of [0, Math.PI]) {
      const flag = flagAt({ spin });
      const behind = (await s.shot([])).at(...coin(flag).pane(0.55));
      const { at } = await s.shot([flag]);
      const symbol = at(...coin(flag).middle);
      const pane = at(...coin(flag).pane(0.55));
      expect(brightness(symbol), `spin ${spin}`).toBeGreaterThan(brightness(pane) + 60);
      expect(redness(pane), `spin ${spin}: the pane is tinted`).toBeGreaterThan(redness(behind));
    }
  });

  test('a ghost is fainter than a confirmed Flag: its coin and its beam', async () => {
    const s = stage();
    const background = (await s.shot([])).at(3.5, 1, 3.5);
    const look = async (opacity: number) => {
      const flag = flagAt({ opacity });
      const { at } = await s.shot([flag], []);
      return { coin: at(...coin(flag).middle), beam: at(3.5, 1, 3.5) };
    };
    const [solid, ghost] = [await look(1), await look(GHOST_OPACITY)];
    expect(distance(solid.beam, background)).toBeGreaterThan(distance(ghost.beam, background) + 10);
    expect(redness(solid.coin)).toBeGreaterThan(redness(ghost.coin) + 30);
  });

  test('the ring shows around a Cell anchor, and not where none is drawn', async () => {
    const s = stage({ cellsVisible: 2 });
    const onRing = [3.5 + RING_MIDDLE, 0, 3.5] as const;
    const withRing = (await s.shot([flagAt()], [])).at(...onRing);
    const without = (await s.shot([flagAt({ ring: false })], [])).at(...onRing);
    expect(redness(withRing)).toBeGreaterThan(redness(without) + 15);
  });

  test("the beam's light tints the floor around its foot, and fades with distance", async () => {
    const s = stage();
    const flag = flagAt();
    const lit = await s.shot([flag]);
    const unlit = await s.shot([flag], []);
    // One cell from the foot, and a cell corner past the light's reach.
    const { radius } = flagLight(flag);
    const near = [4.5, 0, 3.5] as const;
    const beyond = Math.ceil(radius / Math.SQRT2 + 0.5);
    const far = [3.5 + beyond, 0, 3.5 - beyond] as const;
    expect(far.every((c) => c >= 0 && c <= 7), 'the far point lies on the 7 × 7 map').toBe(true);
    expect(redness(lit.at(...near))).toBeGreaterThan(redness(unlit.at(...near)));
    expect(lit.at(...far)).toEqual(unlit.at(...far));
  });
});
