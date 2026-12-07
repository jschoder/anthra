import { type AbstractEngine, ArcRotateCamera, Camera, Color3, Color4, DirectionalLight, HemisphericLight, Scene, Vector3 } from '@babylonjs/core';
import { CAMERA_RADIUS, type Facing, ISOMETRIC_TILT_BETA, type Target, alphaOf, groundAxes, orthoExtent } from './camera';

/** What is drawn where nothing is: unexplored cells and off-map. */
export const VOID_COLOUR = '#141518';

// Light look from the terrain prototype ([41], [27]).
const LIGHT_COLOUR = '#c9ccd4';
const HEMI_GROUND_COLOUR = '#1a1b1f';
const HEMI_INTENSITY = 0.42;
const SUN_INTENSITY = 0.55;
const SUN_ELEVATION_DEG = 35;
/** The sun's direction at Facing 0. Turning it with the Facing arrives with rotation (04) and shadows (06). */
const SUN_DIRECTION_DEG = 195;
/** A horizontal light from screen-left, so the two visible block faces read apart. */
const SIDE_INTENSITY = 0.1;

/** The camera as the Player moves it. */
export interface CameraState {
  readonly target: Target;
  readonly cellsVisible: number;
  readonly facing: Facing;
}

export interface RenderScene {
  readonly scene: Scene;
  readonly camera: ArcRotateCamera;
}

/** The scene, its orthographic isometric camera at Facing 0 and its lights. No input is attached. */
export function createScene(engine: AbstractEngine): RenderScene {
  const scene = new Scene(engine);
  const voidColour = Color3.FromHexString(VOID_COLOUR);
  scene.clearColor = new Color4(voidColour.r, voidColour.g, voidColour.b, 1);
  scene.skipPointerMovePicking = true;

  // beta and radius are set here once and never written again ([15], [16]).
  const camera = new ArcRotateCamera('camera', alphaOf(0), ISOMETRIC_TILT_BETA, CAMERA_RADIUS, Vector3.Zero(), scene);
  camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
  camera.minZ = 1;
  camera.maxZ = 2 * CAMERA_RADIUS;

  const hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), scene);
  hemi.intensity = HEMI_INTENSITY;
  hemi.diffuse = Color3.FromHexString(LIGHT_COLOUR);
  hemi.groundColor = Color3.FromHexString(HEMI_GROUND_COLOUR);
  hemi.specular = Color3.Black();

  const azimuth = (SUN_DIRECTION_DEG * Math.PI) / 180;
  const elevation = (SUN_ELEVATION_DEG * Math.PI) / 180;
  const sunDirection = new Vector3(Math.cos(azimuth) * Math.cos(elevation), -Math.sin(elevation), Math.sin(azimuth) * Math.cos(elevation));
  const sun = new DirectionalLight('sun', sunDirection, scene);
  sun.intensity = SUN_INTENSITY;
  sun.specular = Color3.Black();

  const { right } = groundAxes(0); // travelling toward screen-right
  const side = new DirectionalLight('side', new Vector3(right.x, 0, right.z), scene);
  side.intensity = SIDE_INTENSITY;
  side.diffuse = Color3.FromHexString(LIGHT_COLOUR);
  side.specular = Color3.Black();

  return { scene, camera };
}

/** Points the camera as `state` says. It writes target, alpha and the ortho extent, never beta or radius. */
export function applyCamera(camera: ArcRotateCamera, state: CameraState, aspect: number): void {
  // Mutated in place: assigning `camera.target` would recompute alpha, beta and radius.
  camera.target.copyFromFloats(state.target.x, 0, state.target.z);
  camera.alpha = alphaOf(state.facing);
  const extent = orthoExtent(state.cellsVisible, aspect);
  camera.orthoLeft = extent.left;
  camera.orthoRight = extent.right;
  camera.orthoTop = extent.top;
  camera.orthoBottom = extent.bottom;
}
