import { Engine } from '@babylonjs/core';
import type { MatchConfig } from '../sim/config';
import type { ObserverView } from '../sim/match';
import type { UnitTypeRegistry } from '../sim/unitType';
import type { FactionView } from '../sim/view';
import { type CameraState, ZOOM_DEFAULT, cameraAlpha, orthoExtent, updateCamera } from './camera';
import { createControls } from './controls';
import { factionColours } from './factionColour';
import { type RendererView, rendererView } from './rendererView';
import { applyCamera, createScene } from './scene';
import { type GroundRect, visibleGround } from './sun';
import { BLOCK_HEIGHT } from './terrain';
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

/** Ground beyond the screen whose fog textures are kept up to date: covers the bilinear border. */
const FOG_UPLOAD_MARGIN = 1;

/** The ground the camera in `state` shows at `aspect`, between floor and block top: the chunks whose fog textures are uploaded. */
export function groundOnScreen(state: CameraState, aspect: number): GroundRect {
  return visibleGround(state.target, cameraAlpha(state), orthoExtent(state.cellsVisible, aspect), BLOCK_HEIGHT, FOG_UPLOAD_MARGIN);
}

/**
 * Starts drawing on `canvas` from `view`: the bound faction's view, or the Observer view for
 * spectating ([37]). Terrain comes from Terrain memory and is shaded by fog; units are drawn one Tick
 * behind, moving smoothly between the last two views. Through the isometric camera the Player pans,
 * zooms and turns. Throws at startup on a player faction without a colour, a UnitType without a
 * visual, or a visual that leaves its footprint. Returns where later views go.
 */
export function startRenderer(
  canvas: HTMLCanvasElement,
  view: FactionView | ObserverView,
  setup: RendererSetup,
): (view: FactionView | ObserverView) => void {
  const colourOf = factionColours(setup.config.factions);
  const engine = new Engine(canvas, true);
  const { scene, camera, shadows } = createScene(engine);
  const first = rendererView(view);
  const { bounds } = first;
  const casters = shadows.getShadowMap()!.renderList!;
  const terrain = createTerrain(scene, bounds.width, bounds.depth, casters);
  const units = createUnitLayer(scene, camera, setup.unitTypes, setup.visuals);
  casters.push(...units.casters);
  const intake = createViewIntake(setup.unitTypes, colourOf);
  const receive = (drawn: RendererView) => {
    const now = performance.now();
    terrain.receive(drawn, now);
    intake.receive(drawn.units, now);
  };
  receive(first);
  const controls = createControls(canvas);
  let state: CameraState = { target: { x: bounds.width / 2, z: bounds.depth / 2 }, cellsVisible: ZOOM_DEFAULT, facing: 0, turns: [], turnMs: 0 };
  engine.runRenderLoop(() => {
    const aspect = engine.getRenderWidth() / engine.getRenderHeight();
    const input = { pan: controls.pan(), wheel: controls.takeWheel(), turns: controls.takeTurns() };
    state = updateCamera(state, input, engine.getDeltaTime(), bounds, aspect);
    applyCamera(camera, state, aspect);
    const now = performance.now();
    terrain.draw(now, groundOnScreen(state, aspect));
    units.draw(intake.drawnAt(now));
    scene.render();
  });
  addEventListener('resize', () => engine.resize());
  return (latest) => receive(rendererView(latest));
}
