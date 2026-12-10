import { type AbstractMesh, Color3, Engine, Matrix, type Mesh, MeshBuilder, type Scene, Vector3, VertexBuffer, VertexData } from '@babylonjs/core';
import { afterEach, describe, expect, test } from 'vitest';
import { type CameraState, groundAxes } from '../../src/renderer/camera';
import { type Rgb, factionColours, rgbOf } from '../../src/renderer/factionColour';
import { VOID_COLOUR, applyCamera, createScene } from '../../src/renderer/scene';
import { FOG_FADE_MS } from '../../src/renderer/fog';
import { TERRAIN_CHUNK } from '../../src/renderer/terrain';
import { createTerrain } from '../../src/renderer/terrainMesh';
import { corpseAt, corpseVariation } from '../../src/renderer/corpse';
import { pyramidMesh } from '../../src/game/visuals';
import type { DrawnUnit } from '../../src/renderer/drawnUnit';
import { createUnitLayer } from '../../src/renderer/units';
import { Motion, type UnitTypeVisual, type UnitTypeVisualRegistry } from '../../src/renderer/unitVisual';
import { createViewIntake } from '../../src/renderer/viewIntake';
import { position } from '../../src/sim/coords';
import { TICK_MS } from '../../src/sim/match';
import { HEADING_STEPS } from '../../src/sim/unit';
import type { UnitTypeRegistry } from '../../src/sim/unitType';
import type { ObservableUnit } from '../../src/sim/view';
import { fixtureType } from '../fixtures/registry';
import { FixtureShape, fixtureVisuals, shapeTypes } from '../fixtures/visuals';
import { rendererViewOf } from '../fixtures/rendererView';

const [W, H] = [400, 300];
const engines: Engine[] = [];
afterEach(() => engines.splice(0).forEach((e) => e.dispose()));

const RED = rgbOf('#e0352b');
const MINT = rgbOf('#3fe0b5');
const SHAPES = Object.values(FixtureShape);
type Pixel = readonly number[];

interface StageOptions {
  /** Grid strings (string k = X), as `rendererViewOf` reads them. Default: 7 × 7 visible floor. */
  readonly terrain?: string[];
  readonly camera?: Partial<CameraState>;
  readonly unitTypes?: UnitTypeRegistry;
  readonly visuals?: UnitTypeVisualRegistry;
  /** Whether units and blocks cast the sun's shadow. */
  readonly shadows?: boolean;
}

/**
 * The Renderer's scene with terrain and the unit layer, ready to draw units and read pixels. No MSAA,
 * so a unit covers exactly the same pixels in every render.
 */
function stage({ terrain = Array(7).fill('.......'), camera = {}, unitTypes = shapeTypes(), visuals = fixtureVisuals, shadows = true }: StageOptions = {}) {
  const canvas = document.createElement('canvas');
  Object.assign(canvas.style, { width: `${W}px`, height: `${H}px` });
  [canvas.width, canvas.height] = [W, H];
  document.body.append(canvas);
  const engine = new Engine(canvas, false, { preserveDrawingBuffer: true });
  engines.push(engine);
  const view = createScene(engine);
  const seen = rendererViewOf(terrain);
  const { width, depth } = seen.bounds;
  const casters: AbstractMesh[] = shadows ? view.shadows.getShadowMap()!.renderList! : [];
  const drawnTerrain = createTerrain(view.scene, width, depth, casters);
  drawnTerrain.receive(seen, 0);
  const layer = createUnitLayer(view.scene, view.camera, unitTypes, visuals);
  casters.push(...layer.casters);
  const state: CameraState = { target: { x: 3.5, z: 3.5 }, cellsVisible: 2, facing: 0, turns: [], turnMs: 0, ...camera };
  applyCamera(view.camera, state, W / H);
  const project = (x: number, y: number, z: number) =>
    Vector3.Project(new Vector3(x, y, z), Matrix.Identity(), view.scene.getTransformMatrix(), view.camera.viewport.toGlobal(W, H));

  /** Draws `units`, renders a frame and returns its pixels. */
  async function shot(units: readonly DrawnUnit[]) {
    layer.draw(units);
    drawnTerrain.draw(FOG_FADE_MS, { x0: 0, x1: width, z0: 0, z1: depth }); // the fog faded in
    await withTimeout(view.scene.whenReadyAsync(), 'unit materials never became ready (shader compile error?)');
    view.scene.render();
    const pixels = (await engine.readPixels(0, 0, W, H)) as Uint8Array;
    /** RGB at screen pixel (sx, sy), origin top-left. Rows in `pixels` run bottom-up. */
    const px = (sx: number, sy: number): Pixel => {
      const k = ((H - 1 - Math.floor(sy)) * W + Math.floor(sx)) * 4;
      return [pixels[k]!, pixels[k + 1]!, pixels[k + 2]!];
    };
    const at = (x: number, y: number, z: number) => {
      const p = project(x, y, z);
      return px(p.x, p.y);
    };
    return { pixels, px, at };
  }

  const probes = new Map<string, Mesh>();
  /**
   * Where the camera ray through the centre of screen pixel (sx, sy) first meets `unit`'s mesh, as a
   * height relative to the mesh top (0 = base, 1 = top), or null if it misses. Heading 0 only.
   */
  function relativeHeightAt(unit: DrawnUnit, sx: number, sy: number): number | null {
    let mesh = probes.get(unit.typeId);
    if (!mesh) {
      mesh = visuals[unit.typeId]!.createMesh(view.scene);
      mesh.isVisible = false;
      probes.set(unit.typeId, mesh);
    }
    mesh.position.set(unit.x, unit.y, unit.z);
    mesh.scaling.setAll(unit.scale);
    mesh.computeWorldMatrix(true);
    const hit = view.scene.createPickingRay(sx + 0.5, sy + 0.5, Matrix.Identity(), view.camera).intersectsMesh(mesh);
    return hit.hit ? (hit.pickedPoint!.y - unit.y) / (layer.groups.get(unit.typeId)!.height * unit.scale) : null;
  }
  return { ...view, engine, layer, project, shot, relativeHeightAt };
}
type Stage = ReturnType<typeof stage>;

/**
 * Counts the GL draws of one frame showing `units`: all of them, and those of the main pass (not of
 * render targets such as the shadow map).
 */
function drawCounter(s: Stage) {
  let draws = { all: 0, main: 0 };
  let inMain = true;
  const drawElementsType = s.engine.drawElementsType.bind(s.engine);
  s.engine.drawElementsType = (...args) => {
    draws.all++;
    if (inMain) draws.main++;
    drawElementsType(...args);
  };
  s.scene.onBeforeRenderTargetsRenderObservable.add(() => (inMain = false));
  s.scene.onAfterRenderTargetsRenderObservable.add(() => (inMain = true));
  return async (units: readonly DrawnUnit[]) => {
    await s.shot(units);
    draws = { all: 0, main: 0 };
    s.scene.render();
    return { ...draws };
  };
}

function withTimeout<T>(promise: Promise<T>, message: string): Promise<T> {
  return Promise.race([promise, new Promise<T>((_, reject) => setTimeout(() => reject(new Error(message)), 5000))]);
}

const unitAt = (typeId: string, x: number, z: number, fields: Partial<DrawnUnit> = {}): DrawnUnit => ({
  id: 1,
  typeId,
  x,
  y: 0,
  z,
  heading: 0,
  scale: 0.45,
  colour: RED,
  fill: 0.5,
  tiltX: 0,
  tiltZ: 0,
  rise: 0,
  seed: 0,
  lean: 0,
  stretch: 1,
  morph: null,
  ...fields,
});

const pixelAt = (pixels: Uint8Array, k: number): Pixel => [pixels[4 * k]!, pixels[4 * k + 1]!, pixels[4 * k + 2]!];
const chroma = (p: Pixel) => Math.max(...p) - Math.min(...p);
const luminance = (p: Pixel) => 0.299 * p[0]! + 0.587 * p[1]! + 0.114 * p[2]!;
const same = (a: Pixel, b: Pixel) => a.every((c, k) => c === b[k]);
/** HSV saturation. Unit shading only scales a colour, so every shade of a Faction colour keeps its saturation, and the milky shell lowers it. */
const saturation = (p: Pixel) => chroma(p) / (Math.max(...p) || 1);
/** A pixel in the hue of `colour`: clearly chromatic, with the same strongest channel. */
const hued = (p: Pixel, colour: Rgb) => chroma(p) >= 25 && p.indexOf(Math.max(...p)) === colour.indexOf(Math.max(...colour));
/** A shade of `colour`: its hue and its saturation, with no milky shell blended in. */
const shadeOf = (p: Pixel, colour: Rgb) => hued(p, colour) && Math.abs(saturation(p) - saturation(colour)) < 0.02;
const allPixels = () => Array.from({ length: W * H }, (_, k) => k);
/** Pixel indices where two renders differ. */
const differing = (a: Uint8Array, b: Uint8Array) => allPixels().filter((k) => !same(pixelAt(a, k), pixelAt(b, k)));

/** The front surface along screen column `sx` (default: through `unit`'s axis): each row the unit covers, with its relative height there. */
function frontColumn(s: Stage, unit: DrawnUnit, sx = Math.floor(s.project(unit.x, 0, unit.z).x)) {
  const rows: { sy: number; h: number }[] = [];
  for (let sy = 0; sy < H; sy++) {
    const h = s.relativeHeightAt(unit, sx, sy);
    if (h !== null) rows.push({ sy, h });
  }
  return { sx, rows };
}

/** Relative height of unit k's drawn fill boundary: the lowest point of its front column that a full unit would draw differently. */
async function drawnBoundary(s: Stage, units: readonly DrawnUnit[], k: number) {
  const atFill = await s.shot(units);
  const full = await s.shot(units.map((u) => ({ ...u, fill: 1 })));
  const { sx, rows } = frontColumn(s, units[k]!);
  return Math.min(...rows.filter(({ sy }) => !same(atFill.px(sx, sy), full.px(sx, sy))).map((r) => r.h));
}

describe('unit fill rendering in Chromium', () => {
  test('T27.1 at fill 1 a unit shows no empty part, and at fill 0 no faction colour', async () => {
    for (const shape of SHAPES) {
      const s = stage({ shadows: false });
      const empty = (await s.shot([])).pixels;
      const full = (await s.shot([unitAt(shape, 3.5, 3.5, { fill: 1 })])).pixels;
      const none = (await s.shot([unitAt(shape, 3.5, 3.5, { fill: 0 })])).pixels;
      const silhouette = differing(empty, full);
      expect(silhouette.length, `${shape} draws`).toBeGreaterThan(1000);
      expect(differing(empty, none), `${shape} has the same silhouette at fill 0`).toEqual(silhouette);
      expect(silhouette.filter((k) => !shadeOf(pixelAt(full, k), RED)), `${shape} at fill 1: pixels not in the faction colour`).toEqual([]);
      expect(silhouette.filter((k) => chroma(pixelAt(none, k)) > 12), `${shape} at fill 0: coloured pixels`).toEqual([]);
    }
  });

  test('T27.2 for every shape at rest, the fill boundary is at fill × meshHeight: just below it the faction colour, just above it milky', async () => {
    for (const shape of SHAPES) {
      for (const fill of [0.3, 0.7]) {
        const s = stage({ shadows: false, camera: { cellsVisible: 1.6 } });
        const unit = unitAt(shape, 3.5, 3.5, { fill });
        const atFill = await s.shot([unit]);
        const full = await s.shot([{ ...unit, fill: 1 }]);
        const { sx, rows } = frontColumn(s, unit);
        // Rows within 1 % of the mesh height of the boundary (about 2 px here) may round either way.
        const below = rows.filter(({ h }) => h < fill - 0.01);
        const above = rows.filter(({ h }) => h > fill + 0.01);
        expect(below.length, `${shape} ${fill}: rows below`).toBeGreaterThan(10);
        expect(above.length, `${shape} ${fill}: rows above`).toBeGreaterThan(10);
        for (const { sy, h } of below) {
          const p = atFill.px(sx, sy);
          expect(same(p, full.px(sx, sy)), `${shape} ${fill}: drawn as when full, at height ${h}`).toBe(true);
          expect(shadeOf(p, RED), `${shape} ${fill}: faction colour at height ${h}: ${p}`).toBe(true);
        }
        for (const { sy, h } of above) {
          // Milky: the see-through shell is blended in, so the pixel is paler than any shade of the faction colour.
          const p = atFill.px(sx, sy);
          expect(saturation(p), `${shape} ${fill}: milky at height ${h}: ${p}`).toBeLessThan(saturation(RED) - 0.05);
        }
      }
    }
  });

  test('T27.3 two units at rest at the same fill level have their boundary at the same relative height', async () => {
    const s = stage({ shadows: false, camera: { cellsVisible: 3 } });
    const units = [unitAt(FixtureShape.Ball, 3, 3.5, { fill: 0.4, scale: 0.45 }), unitAt(FixtureShape.Pyramid, 4, 3.5, { fill: 0.4, scale: 0.25 })];
    const ball = await drawnBoundary(s, units, 0);
    const pyramid = await drawnBoundary(s, units, 1);
    // One pixel row is about 1 % of the ball's drawn height and 2 % of the pyramid's.
    expect(Math.abs(ball - 0.4)).toBeLessThan(0.02);
    expect(Math.abs(ball - pyramid)).toBeLessThan(0.03);
  });

  test('T27.4 each UnitType draws as two groups, the solid and the see-through, in a fixed number of draw calls whatever its unit count', async () => {
    const count = drawCounter(stage({ terrain: ['.'] }));
    const many = (n: number) =>
      Array.from({ length: n }, (_, k) => [unitAt(FixtureShape.Cube, 0.1 + 0.02 * k, 0.5, { scale: 0.01 }), unitAt(FixtureShape.Ball, 0.5, 0.1 + 0.02 * k, { scale: 0.01 })]).flat();
    const none = await count([]);
    const few = await count(many(2));
    const lots = await count(many(40));
    expect(lots).toEqual(few);
    // Per type: the solid group, then the see-through group's back faces and front faces ([27]). Only the solid group casts a shadow.
    expect(few.main - none.main).toBe(2 * 3);
    expect(few.all - few.main - (none.all - none.main)).toBe(2 * 1);
  });

  test("T27.5 changing one unit's fill or colour changes only that instance", async () => {
    const s = stage({ shadows: false, camera: { cellsVisible: 5 } });
    // Side by side across the screen: at Facing 0, screen-right is +X −Z.
    const units = [-1.2, 0, 1.2].map((d) => unitAt(FixtureShape.Cube, 3.5 + d, 3.5 - d, { fill: 0.4 }));
    /** The screen box around unit k's footprint circle and height. */
    const box = (k: number) => {
      const { x, z, scale } = units[k]!;
      const corners = [-1, 1].flatMap((dx) => [-1, 1].flatMap((dz) => [0, 1].map((y) => s.project(x + dx * scale, y * scale * Math.SQRT2, z + dz * scale))));
      const xs = corners.map((p) => p.x);
      const ys = corners.map((p) => p.y);
      return { x0: Math.min(...xs) - 1, x1: Math.max(...xs) + 1, y0: Math.min(...ys) - 1, y1: Math.max(...ys) + 1 };
    };
    const outside = (k: number, b: ReturnType<typeof box>) => {
      const [sx, sy] = [k % W, H - 1 - Math.floor(k / W)];
      return sx < b.x0 || sx > b.x1 || sy < b.y0 || sy > b.y1;
    };
    const before = (await s.shot(units)).pixels;
    expect(box(0).x1 < box(1).x0 && box(1).x1 < box(2).x0, 'the units lie apart on screen').toBe(true);
    for (const change of [{ fill: 0.8 }, { colour: MINT }]) {
      const after = (await s.shot(units.map((u, k) => (k === 1 ? { ...u, ...change } : u)))).pixels;
      const changed = differing(before, after);
      expect(changed.length, JSON.stringify(change)).toBeGreaterThan(100);
      expect(changed.filter((k) => outside(k, box(1))), JSON.stringify(change)).toEqual([]);
    }
  });

  test("T27.6 the empty part's colour doesn't depend on the faction", async () => {
    for (const shape of SHAPES) {
      const s = stage();
      const empty = (await s.shot([])).pixels;
      const red = (await s.shot([unitAt(shape, 3.5, 3.5, { fill: 0, colour: RED })])).pixels;
      const mint = (await s.shot([unitAt(shape, 3.5, 3.5, { fill: 0, colour: MINT })])).pixels;
      expect(differing(empty, red).length, shape).toBeGreaterThan(1000);
      expect(differing(red, mint).map((k) => [k, pixelAt(empty, k), pixelAt(red, k), pixelAt(mint, k)]), shape).toEqual([]);
    }
  });

  test("T27.7 a unit's shadow is its full silhouette at every fill level: its pixel count is the same at fill 0 and fill 1", async () => {
    for (const shape of SHAPES) {
      const s = stage();
      const empty = (await s.shot([])).pixels;
      const none = (await s.shot([unitAt(shape, 3.5, 3.5, { fill: 0 })])).pixels;
      const full = (await s.shot([unitAt(shape, 3.5, 3.5, { fill: 1 })])).pixels;
      // Off the unit itself (all faction colour at fill 1), the only change a unit makes is its shadow.
      const offUnit = allPixels().filter((k) => !hued(pixelAt(full, k), RED));
      const shadow = (pixels: Uint8Array) => offUnit.filter((k) => luminance(pixelAt(pixels, k)) < luminance(pixelAt(empty, k)) - 3);
      expect(shadow(full).length, shape).toBeGreaterThan(500);
      expect(shadow(none).length, shape).toBe(shadow(full).length);
      expect(shadow(none), shape).toEqual(shadow(full));
    }
  });

  test('only block chunks near the view cast into the shadow map, so its cost follows the screen, not the map ([41])', async () => {
    // Two chunks across X, a block in each: one in view, the other far off screen.
    const terrain = Array.from({ length: 2 * TERRAIN_CHUNK }, (_, x) => (x === 3 || x === 100 ? '#...' : '....'));
    for (const x of [3.5, 100.5]) {
      const draws = await drawCounter(stage({ terrain, camera: { target: { x, z: 2 } } }))([]);
      expect(draws.all - draws.main, `camera at X ${x}`).toBe(1);
    }
  });

  for (const facing of [0, 1, 2, 3]) {
    test(`T27.8 at Facing ${facing}, faces turned toward screen-left are lighter than faces turned toward screen-right`, async () => {
      const s = stage({ shadows: false, camera: { facing } });
      const unit = unitAt(FixtureShape.Cube, 3.5, 3.5, { fill: 1 });
      const { at } = await s.shot([unit]);
      const { forward, right } = groundAxes(facing);
      const half = (Math.SQRT2 / 2) * unit.scale;
      const normals = [
        { x: 1, z: 0 },
        { x: -1, z: 0 },
        { x: 0, z: 1 },
        { x: 0, z: -1 },
      ];
      const facingCamera = normals.filter((n) => n.x * forward.x + n.z * forward.z < 0);
      expect(facingCamera).toHaveLength(2);
      const toRight = (n: { x: number; z: number }) => n.x * right.x + n.z * right.z;
      const [left, rightFace] = facingCamera.sort((a, b) => toRight(a) - toRight(b));
      const sample = (n: { x: number; z: number }) => at(unit.x + n.x * half, half, unit.z + n.z * half);
      expect(hued(sample(left!), RED) && hued(sample(rightFace!), RED), 'both faces drawn in the faction colour').toBe(true);
      expect(luminance(sample(left!))).toBeGreaterThan(luminance(sample(rightFace!)) + 10);
    });
  }

  test('T27.9 every unit material compiles for every shape, including the see-through group (WebGL2, SwiftShader)', async () => {
    const s = stage();
    expect(s.engine.webGLVersion).toBe(2);
    await s.shot(SHAPES.map((shape, k) => unitAt(shape, 1.5 + k, 3.5, { scale: 0.3 })));
    for (const shape of SHAPES) {
      const group = s.layer.groups.get(shape)!;
      expect(group.mesh.subMeshes.map((sm) => sm.getMaterial())).toEqual([group.solid, group.seeThrough]);
      for (const subMesh of group.mesh.subMeshes) {
        const name = `${shape} ${subMesh.getMaterial()!.name}`;
        expect(subMesh.effect?.getCompilationError(), name).toBe('');
        expect(subMesh.getMaterial()!.isReadyForSubMesh(group.mesh, subMesh, true), name).toBe(true);
      }
      expect(s.shadows.isReady(group.mesh.subMeshes[0]!, true, false), `${shape} shadow`).toBe(true);
    }
  });

  test('T29.1 Renderer startup throws when any UnitTypeVisual mesh has a vertex with X² + Z² > 1', () => {
    const slab = (id: string, width: number): UnitTypeVisual => ({
      id,
      motion: Motion.Hop,
      createMesh: (scene: Scene) => MeshBuilder.CreateBox(id, { width, height: 1, depth: 0.02 }, scene),
    });
    // Used by no UnitType (as if reached only by a Morph), and checked all the same.
    expect(() => stage({ visuals: { ...fixtureVisuals, Wide: slab('Wide', 2.002) } })).toThrow(/visuals\.Wide: vertex .* outside the radius-1 footprint/);
    expect(() => stage({ visuals: { ...fixtureVisuals, Fits: slab('Fits', 1.998) } })).not.toThrow();
  });

  test('Renderer startup throws when a UnitType has no UnitTypeVisual, or a visual is keyed by another id', () => {
    expect(() => stage({ unitTypes: { ...shapeTypes(), Lost: fixtureType('Lost') } })).toThrow(/visuals\.Lost: expected a UnitTypeVisual for UnitType "Lost"/);
    expect(() => stage({ visuals: { ...fixtureVisuals, Other: fixtureVisuals[FixtureShape.Cube]! } })).toThrow(/visuals\.Other\.id/);
  });

  test('T39.8 while a unit speeds up, its fill line is higher on its rear side than on its front side', async () => {
    const s = stage({ shadows: false, camera: { cellsVisible: 1.6 } });
    // A ball, the same at every Heading, setting off toward screen-right: its rear is on screen-left.
    const { right } = groundAxes(0);
    const heading = Math.round((Math.atan2(right.z, right.x) * HEADING_STEPS) / (2 * Math.PI) + HEADING_STEPS) % HEADING_STEPS;
    const intake = createViewIntake(shapeTypes(), fixtureVisuals, factionColours([{ id: 1, player: 'human', colour: '#e0352b' }]));
    /** Tick k's view: 40·k sub-units faster each Tick. */
    const ball = (k: number): ObservableUnit => {
      const d = 20 * k * (k + 1);
      return { id: 1, typeId: FixtureShape.Ball, factionId: 1, position: position(Math.round(d * right.x), Math.round(d * right.z)), heading, speed: 40 * k, health: 50, maxHealth: 100 };
    };
    let drawn: DrawnUnit | undefined;
    for (let now = 0; now <= 3.5 * TICK_MS; now += 16) {
      const k = Math.floor(now / TICK_MS);
      if (k > Math.floor((now - 16) / TICK_MS)) intake.receive({ units: [ball(k)], deaths: [] }, k * TICK_MS);
      drawn = intake.drawnAt(now)[0];
    }
    // Drawn mid-screen.
    const speedingUp = { ...drawn!, x: 3.5, z: 3.5 };
    /** Relative height of the drawn fill line on the front surface, `side` radii toward screen-right of the unit's axis. */
    const lineAt = async (unit: DrawnUnit, side: number) => {
      const atFill = await s.shot([unit]);
      const full = await s.shot([{ ...unit, fill: 1 }]);
      const sx = Math.floor(s.project(unit.x + side * unit.scale * right.x, 0, unit.z + side * unit.scale * right.z).x);
      const { rows } = frontColumn(s, unit, sx);
      return Math.min(...rows.filter(({ sy }) => !same(atFill.px(sx, sy), full.px(sx, sy))).map((r) => r.h));
    };
    const atRest = { ...speedingUp, tiltX: 0, tiltZ: 0 };
    expect(Math.abs((await lineAt(atRest, -0.5)) - (await lineAt(atRest, 0.5))), 'level at rest').toBeLessThan(0.02);
    expect((await lineAt(speedingUp, -0.5)) - (await lineAt(speedingUp, 0.5)), 'rear above front').toBeGreaterThan(0.05);
  });

  test('T41.7 a unit placed at Y = −0.5 next to a void edge draws no pixels', async () => {
    // Floor only on the far side: the unit's cell and everything toward the camera is unexplored void.
    const terrain = ['????...', '????...', '????...', '????...', '.......', '.......', '.......'];
    const s = stage({ terrain, shadows: false });
    const sunk = unitAt(FixtureShape.Cube, 3.5, 3.5, { y: -0.5, scale: 0.3 });
    const empty = await s.shot([]);
    // Drawn, it would show: there is void in front of it, and partly raised it does draw.
    const voidRgb = Color3.FromHexString(VOID_COLOUR).asArray().map((c) => Math.round(c * 255));
    expect(empty.at(3.5, -0.3, 3.5)).toEqual(voidRgb);
    expect(differing(empty.pixels, (await s.shot([{ ...sunk, y: -0.2 }])).pixels).length).toBeGreaterThan(100);
    expect(differing(empty.pixels, (await s.shot([sunk])).pixels)).toEqual([]);
  });

  test('T41.11 seen from above, a unit standing on the floor at fill below 1 shows its fill-surface colour through its empty part, with no floor pixels', async () => {
    for (const fill of [0.2, 0.5, 0.8]) {
      const s = stage({ camera: { cellsVisible: 1.5 } });
      s.camera.beta = s.camera.lowerBetaLimit!; // straight down, as near as the camera goes
      const unit = unitAt(FixtureShape.Cube, 3.5, 3.5, { fill });
      const { at } = await s.shot([unit]);
      const half = 0.95 * (Math.SQRT2 / 2) * unit.scale; // inside the footprint, clear of its edges
      for (let u = -10; u <= 10; u++) {
        for (let v = -10; v <= 10; v++) {
          const p = at(unit.x + (u / 10) * half, 0, unit.z + (v / 10) * half);
          expect(hued(p, RED), `fill ${fill}: (${u}, ${v}) is ${p}`).toBe(true);
        }
      }
    }
  });

  test('mid-Morph the old and the new mesh cross-fade by dither: each pixel shows one of them, never both, and at the ends only the one', async () => {
    for (const [from, to] of [
      [FixtureShape.Cube, FixtureShape.Ball],
      [FixtureShape.D20, FixtureShape.Pyramid],
    ] as const) {
      const s = stage({ shadows: false });
      const unit = unitAt(to, 3.5, 3.5, { fill: 0.4 });
      const alone = { old: (await s.shot([{ ...unit, typeId: from }])).pixels, new: (await s.shot([unit])).pixels };
      const morphing = async (share: number) => (await s.shot([{ ...unit, morph: { fromTypeId: from, share } }])).pixels;
      expect(differing(alone.old, alone.new).length, `${from} and ${to} look apart`).toBeGreaterThan(500);
      expect(differing(await morphing(0), alone.old), `${from} → ${to} at 0`).toEqual([]);
      const mid = await morphing(0.5);
      const neither = allPixels().filter((k) => !same(pixelAt(mid, k), pixelAt(alone.old, k)) && !same(pixelAt(mid, k), pixelAt(alone.new, k)));
      expect(neither, `${from} → ${to} half way: pixels showing neither mesh alone`).toEqual([]);
      const apart = differing(alone.old, alone.new);
      const asOld = apart.filter((k) => same(pixelAt(mid, k), pixelAt(alone.old, k))).length;
      expect(asOld / apart.length, `${from} → ${to} half way: share shown as the old mesh`).toBeGreaterThan(0.3);
      expect(asOld / apart.length, `${from} → ${to} half way: share shown as the old mesh`).toBeLessThan(0.7);
      // Just short of its end, the cross-fade keeps one 64th of the pattern for the old mesh.
      expect(differing(await morphing(63 / 64), alone.new).length, `${from} → ${to} near the end`).toBeGreaterThan(0);
      expect(differing(await morphing(1), alone.new), `${from} → ${to} at 1`).toEqual([]);
    }
  });

  test('mid-Morph the shadow cross-fades too: the old mesh casts it at 0, the new one at 1', async () => {
    const s = stage();
    const unit = unitAt(FixtureShape.Ball, 3.5, 3.5, { fill: 1, scale: 0.3 });
    const morphing = (share: number) => s.shot([{ ...unit, morph: { fromTypeId: FixtureShape.Cube, share } }]);
    expect(differing((await morphing(0)).pixels, (await s.shot([{ ...unit, typeId: FixtureShape.Cube }])).pixels)).toEqual([]);
    expect(differing((await morphing(1)).pixels, (await s.shot([unit])).pixels)).toEqual([]);
  });

  test("a Corpse's stretch keeps its faces' normals: a pyramid stretched twice as tall shades as a pyramid built that tall", async () => {
    const tall: UnitTypeVisual = {
      id: 'Tall',
      motion: Motion.Hop,
      createMesh: (scene) => {
        const mesh = pyramidMesh('Tall', scene);
        mesh.bakeTransformIntoVertices(Matrix.Scaling(1, 2, 1));
        // Baking turns the normals with the matrix itself: each flat face's own, from its corners, instead.
        const normals: number[] = [];
        VertexData.ComputeNormals(mesh.getVerticesData(VertexBuffer.PositionKind), mesh.getIndices(), normals);
        mesh.setVerticesData(VertexBuffer.NormalKind, normals);
        return mesh;
      },
    };
    for (const facing of [0, 1]) {
      const s = stage({ shadows: false, camera: { facing }, unitTypes: { ...shapeTypes(), Tall: fixtureType('Tall') }, visuals: { ...fixtureVisuals, Tall: tall } });
      const stretched = (await s.shot([unitAt(FixtureShape.Pyramid, 3.5, 3.5, { fill: 1, scale: 0.3, stretch: 2, heading: 300 })])).pixels;
      const built = (await s.shot([unitAt('Tall', 3.5, 3.5, { fill: 1, scale: 0.3, heading: 300 })])).pixels;
      const empty = (await s.shot([])).pixels;
      expect(differing(empty, built).length, `Facing ${facing}: drawn`).toBeGreaterThan(1000);
      const apart = allPixels().filter((k) => pixelAt(stretched, k).some((c, j) => Math.abs(c - pixelAt(built, k)[j]!) > 2));
      expect(apart, `Facing ${facing}: pixels shaded apart`).toEqual([]);
    }
  });

  /** The Corpse of unit 1 dying at rest mid-screen, of `shape`, at rise progress k. */
  const corpse = (shape: string, k: number) => corpseAt(unitAt(shape, 3.5, 3.5, { fill: 0, scale: 0.3 }), corpseVariation(1), k);

  test('T55.4 mid-rise a Corpse\'s shell shows eroded holes: it covers fewer pixels than at k = 0 at the same stretch, and at its end it draws nothing', async () => {
    for (const shape of SHAPES) {
      const s = stage({ shadows: false, camera: { cellsVisible: 4 } });
      const empty = (await s.shot([])).pixels;
      const covered = async (unit: DrawnUnit) => differing(empty, (await s.shot([unit])).pixels).length;
      const mid = corpse(shape, 0.5);
      const whole = await covered({ ...mid, rise: 0 });
      const eroded = await covered(mid);
      expect(whole, shape).toBeGreaterThan(1000);
      expect(eroded, `${shape}: holes`).toBeLessThan(whole);
      expect(eroded, `${shape}: holes, not gone`).toBeGreaterThan(0.5 * whole);
      expect(await covered(corpse(shape, 1)), `${shape} at its end`).toBe(0);
    }
  });

  test("T55.5 mid-rise a Corpse's shadow on the floor lies farther from its death position than at k = 0, and it is fainter: at its end there is none", async () => {
    const camera = { cellsVisible: 4 };
    const [lit, unlit] = [stage({ camera }), stage({ camera, shadows: false })];
    /** The shadow `unit` casts: how much it darkens each floor pixel, the same frame drawn without shadows against with. */
    const shadowOf = async (unit: DrawnUnit) => {
      const [on, off] = [(await lit.shot([unit])).pixels, (await unlit.shot([unit])).pixels];
      return allPixels().map((k) => Math.max(0, luminance(pixelAt(off, k)) - luminance(pixelAt(on, k))));
    };
    /** The shadow's total darkening, and its centre's screen distance from the death position. */
    const measure = (shadow: number[]) => {
      const death = lit.project(3.5, 0, 3.5);
      const total = shadow.reduce((a, b) => a + b, 0);
      const [sx, sy] = [0, 1].map((axis) => shadow.reduce((a, d, k) => a + d * (axis === 0 ? k % W : H - 1 - Math.floor(k / W)), 0) / total);
      return { total, distance: Math.hypot(sx! - death.x, sy! - death.y) };
    };
    for (const shape of SHAPES) {
      const atDeath = measure(await shadowOf(corpse(shape, 0)));
      const mid = corpse(shape, 0.5);
      const risen = measure(await shadowOf(mid));
      expect(atDeath.total, shape).toBeGreaterThan(500);
      expect(risen.distance, `${shape}: farther`).toBeGreaterThan(atDeath.distance + 5);
      // Stretched, it casts a longer shadow than at k = 0: fainter than at the same stretch uneroded, as T55.4.
      expect(risen.total, `${shape}: fainter`).toBeLessThan(measure(await shadowOf({ ...mid, rise: 0 })).total);
      expect(measure(await shadowOf(corpse(shape, 1))).total, `${shape} at its end`).toBe(0);
    }
  });
});
