import { Engine } from '@babylonjs/core';
import type { ObserverView } from '../sim/match';
import { type CameraState, ZOOM_DEFAULT, updateCamera } from './camera';
import { createControls } from './controls';
import { applyCamera, createScene } from './scene';
import { terrainAccessor } from './terrain';
import { createTerrain } from './terrainMesh';

/**
 * Starts drawing on `canvas` from `view`: its terrain, through the isometric camera the Player pans,
 * zooms and turns. Until fog (ticket 12) every cell counts as explored.
 */
export function startRenderer(canvas: HTMLCanvasElement, view: ObserverView): void {
  const engine = new Engine(canvas, true);
  const { scene, camera } = createScene(engine);
  const { width, depth } = view.grid;
  createTerrain(scene, width, depth, terrainAccessor(view.grid));
  const controls = createControls(canvas);
  let state: CameraState = { target: { x: width / 2, z: depth / 2 }, cellsVisible: ZOOM_DEFAULT, facing: 0, turns: [], turnMs: 0 };
  engine.runRenderLoop(() => {
    const aspect = engine.getRenderWidth() / engine.getRenderHeight();
    const input = { pan: controls.pan(), wheel: controls.takeWheel(), turns: controls.takeTurns() };
    state = updateCamera(state, input, engine.getDeltaTime(), view.grid, aspect);
    applyCamera(camera, state, aspect);
    scene.render();
  });
  addEventListener('resize', () => engine.resize());
}
