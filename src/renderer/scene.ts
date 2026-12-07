import { type AbstractEngine, ArcRotateCamera, Camera, Color3, Color4, DirectionalLight, HemisphericLight, Scene, Vector3 } from '@babylonjs/core';
import { CAMERA_INITIAL_ALPHA, CAMERA_RADIUS, type CameraState, ISOMETRIC_TILT_BETA, alphaOf, cameraAlpha, orthoExtent } from './camera';

/** What is drawn where nothing is: unexplored cells and off-map. */
export const VOID_COLOUR = '#141518';

// Light look from the terrain prototype ([41], [27]).
const LIGHT_COLOUR = '#c9ccd4';
const HEMI_GROUND_COLOUR = '#1a1b1f';
const HEMI_INTENSITY = 0.42;
const SUN_INTENSITY = 0.55;
const SUN_ELEVATION_DEG = 35;
/** The sun's direction at Facing 0. It turns with the camera, so every Facing is lit alike. */
const SUN_DIRECTION_DEG = 195;
/** A horizontal light from screen-left, so the two visible block faces read apart. */
const SIDE_INTENSITY = 0.1;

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

  const sun = new DirectionalLight('sun', Vector3.Down(), scene);
  sun.intensity = SUN_INTENSITY;
  sun.specular = Color3.Black();

  const side = new DirectionalLight('side', Vector3.Down(), scene);
  side.intensity = SIDE_INTENSITY;
  side.diffuse = Color3.FromHexString(LIGHT_COLOUR);
  side.specular = Color3.Black();

  // The lights keep their place relative to the camera: each frame they turn by as much as alpha has.
  const elevation = (SUN_ELEVATION_DEG * Math.PI) / 180;
  scene.onBeforeRenderObservable.add(() => {
    const turned = camera.alpha - CAMERA_INITIAL_ALPHA;
    const azimuth = (SUN_DIRECTION_DEG * Math.PI) / 180 + turned;
    sun.direction.set(Math.cos(azimuth) * Math.cos(elevation), -Math.sin(elevation), Math.sin(azimuth) * Math.cos(elevation));
    // Travelling toward screen-right: the camera's right axis on the ground.
    side.direction.set(-Math.sin(camera.alpha), 0, Math.cos(camera.alpha));
  });

  return { scene, camera };
}

/** Points the camera as `state` says. It writes target, alpha and the ortho extent, never beta or radius. */
export function applyCamera(camera: ArcRotateCamera, state: CameraState, aspect: number): void {
  // Mutated in place: assigning `camera.target` would recompute alpha, beta and radius.
  camera.target.copyFromFloats(state.target.x, 0, state.target.z);
  camera.alpha = cameraAlpha(state);
  const extent = orthoExtent(state.cellsVisible, aspect);
  camera.orthoLeft = extent.left;
  camera.orthoRight = extent.right;
  camera.orthoTop = extent.top;
  camera.orthoBottom = extent.bottom;
}
