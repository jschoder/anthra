import { Engine } from '@babylonjs/core';
import type { ObserverView } from '../sim/match';
import { PAN_SPEED, ZOOM_DEFAULT, clampTarget, pan, panBounds, zoomBy } from './camera';
import { createControls } from './controls';
import { type CameraState, applyCamera, createScene } from './scene';
import { terrainAccessor } from './terrain';
import { createTerrain } from './terrainMesh';

/**
 * Starts drawing on `canvas` from `view`: its terrain, through the isometric camera the Player pans
 * and zooms. Until fog (ticket 12) every cell counts as explored.
 */
export function startRenderer(canvas: HTMLCanvasElement, view: ObserverView): void {
  const engine = new Engine(canvas, true);
  const { scene, camera } = createScene(engine);
  const { width, depth } = view.grid;
  createTerrain(scene, width, depth, terrainAccessor(view.grid));
  const controls = createControls(canvas);
  let state: CameraState = { target: { x: width / 2, z: depth / 2 }, cellsVisible: ZOOM_DEFAULT, facing: 0 };
  engine.runRenderLoop(() => {
    const aspect = engine.getRenderWidth() / engine.getRenderHeight();
    const cellsVisible = zoomBy(state.cellsVisible, controls.takeWheel());
    const distance = (PAN_SPEED * cellsVisible * engine.getDeltaTime()) / 1000;
    const target = pan(state.target, controls.pan(), distance, state.facing);
    // Clamped every frame, so a zoom or a resize that moves the bounds pulls the target back in.
    state = { ...state, cellsVisible, target: clampTarget(target, panBounds(width, depth, cellsVisible, aspect, state.facing)) };
    applyCamera(camera, state, aspect);
    scene.render();
  });
  addEventListener('resize', () => engine.resize());
}
