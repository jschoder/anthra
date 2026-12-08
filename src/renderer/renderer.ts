import { Engine } from '@babylonjs/core';
import type { MatchConfig } from '../sim/config';
import type { ObserverView } from '../sim/match';
import type { UnitTypeRegistry } from '../sim/unitType';
import { type CameraState, ZOOM_DEFAULT, updateCamera } from './camera';
import { createControls } from './controls';
import { factionColours } from './factionColour';
import { applyCamera, createScene } from './scene';
import { terrainAccessor } from './terrain';
import { createTerrain } from './terrainMesh';
import { createUnitLayer } from './units';
import type { UnitTypeVisualRegistry } from './unitVisual';
import { createViewIntake } from './viewIntake';

/** What the Renderer draws a Match with, besides its views. */
export interface RendererSetup {
  /** Its Renderer-only part: the Faction colours. */
  readonly config: MatchConfig;
  readonly unitTypes: UnitTypeRegistry;
  readonly visuals: UnitTypeVisualRegistry;
}

/**
 * Starts drawing on `canvas` from `view`: its terrain and units, through the isometric camera the
 * Player pans, zooms and turns. Units are drawn one Tick behind, moving smoothly between the last
 * two views. Until fog (ticket 12) every cell counts as explored. Throws at startup on a player
 * faction without a colour, a UnitType without a visual, or a visual that leaves its footprint.
 * Returns where later views go.
 */
export function startRenderer(canvas: HTMLCanvasElement, view: ObserverView, setup: RendererSetup): (view: ObserverView) => void {
  const colourOf = factionColours(setup.config.factions);
  const engine = new Engine(canvas, true);
  const { scene, camera, shadows } = createScene(engine);
  const { width, depth } = view.grid;
  const terrain = createTerrain(scene, width, depth, terrainAccessor(view.grid));
  const units = createUnitLayer(scene, camera, setup.unitTypes, setup.visuals);
  shadows.getShadowMap()!.renderList!.push(...terrain.casters, ...units.casters);
  const intake = createViewIntake(setup.unitTypes, colourOf);
  const show = (latest: ObserverView) => intake.receive(latest.units, performance.now());
  show(view);
  const controls = createControls(canvas);
  let state: CameraState = { target: { x: width / 2, z: depth / 2 }, cellsVisible: ZOOM_DEFAULT, facing: 0, turns: [], turnMs: 0 };
  engine.runRenderLoop(() => {
    const aspect = engine.getRenderWidth() / engine.getRenderHeight();
    const input = { pan: controls.pan(), wheel: controls.takeWheel(), turns: controls.takeTurns() };
    state = updateCamera(state, input, engine.getDeltaTime(), view.grid, aspect);
    applyCamera(camera, state, aspect);
    units.draw(intake.drawnAt(performance.now()));
    scene.render();
  });
  addEventListener('resize', () => engine.resize());
  return show;
}
