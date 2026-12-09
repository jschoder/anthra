import {
  type AbstractEngine,
  type AbstractMesh,
  ArcRotateCamera,
  Camera,
  Color3,
  Color4,
  DirectionalLight,
  HemisphericLight,
  Scene,
  ShadowGenerator,
  Vector3,
} from '@babylonjs/core';
import { CAMERA_RADIUS, type CameraState, ISOMETRIC_TILT_BETA, alphaOf, cameraAlpha, orthoExtent } from './camera';
import { type GroundRect, SHADOW_MAP_SIZE, fitShadow, sunDirection, visibleGround } from './sun';
import { BLOCK_HEIGHT } from './terrain';

/** What is drawn where nothing is: unexplored cells and off-map. */
export const VOID_COLOUR = '#141518';

// Light look from the terrain prototype ([41], [27]).
const LIGHT_COLOUR = '#c9ccd4';
const HEMI_GROUND_COLOUR = '#1a1b1f';
const HEMI_INTENSITY = 0.42;
const SUN_INTENSITY = 0.55;
/** A horizontal light from screen-left, so the two visible block faces read apart. */
const SIDE_INTENSITY = 0.1;
// Crisp shadows from the sun ([27], [41]).
const SHADOW_STRENGTH = 0.45;
const SHADOW_BIAS = 0.00005;
/** The shadow map covers casters up to this height. */
const SHADOW_TOP = BLOCK_HEIGHT + 1;
/** Ground beyond the view kept in the shadow map, so casters just off screen still cast onto it. */
const SHADOW_MARGIN = 1.5 * BLOCK_HEIGHT + 1;

export interface RenderScene {
  readonly scene: Scene;
  readonly camera: ArcRotateCamera;
  /** The sun's: add casters to its shadow map's render list. */
  readonly shadows: ShadowGenerator;
}

/** The scene, its orthographic isometric camera at Facing 0, its lights and the sun's shadows. No input is attached. */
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
  // The shadow frustum is fitted to the view by hand each frame.
  sun.autoUpdateExtends = false;
  sun.autoCalcShadowZBounds = false;
  sun.shadowOrthoScale = 0;
  const shadows = new ShadowGenerator(SHADOW_MAP_SIZE, sun);
  shadows.usePercentageCloserFiltering = true;
  shadows.filteringQuality = ShadowGenerator.QUALITY_HIGH;
  shadows.darkness = 1 - SHADOW_STRENGTH;
  shadows.bias = SHADOW_BIAS;
  shadows.normalBias = 0;
  // Babylon draws every listed caster into the shadow map, wherever it is. Only those over the fitted
  // ground cast, plus the meshes never culled (the unit batches), so the cost follows the screen ([41]).
  // Until the first frame fits it, readiness checks get the whole list.
  let ground: GroundRect | undefined;
  shadows.getShadowMap()!.getCustomRenderList = (_, list, length) =>
    ground ? ((list ?? []).slice(0, length) as AbstractMesh[]).filter((mesh) => mesh.alwaysSelectAsActiveMesh || isOver(mesh, ground!)) : null;

  const side = new DirectionalLight('side', Vector3.Down(), scene);
  side.intensity = SIDE_INTENSITY;
  side.diffuse = Color3.FromHexString(LIGHT_COLOUR);
  side.specular = Color3.Black();

  // The lights keep their place relative to the camera: each frame they turn by as much as alpha has.
  scene.onBeforeRenderObservable.add(() => {
    const direction = sunDirection(camera.alpha);
    sun.direction.set(direction.x, direction.y, direction.z);
    // Travelling toward screen-right: the camera's right axis on the ground.
    side.direction.set(-Math.sin(camera.alpha), 0, Math.cos(camera.alpha));
    const { orthoLeft, orthoRight, orthoTop, orthoBottom } = camera;
    const extent = { left: orthoLeft!, right: orthoRight!, top: orthoTop!, bottom: orthoBottom! };
    ground = visibleGround({ x: camera.target.x, z: camera.target.z }, camera.alpha, extent, SHADOW_TOP, SHADOW_MARGIN);
    const frustum = fitShadow(ground, SHADOW_TOP, direction);
    sun.position.set(frustum.position.x, frustum.position.y, frustum.position.z);
    sun.orthoLeft = sun.orthoBottom = -frustum.halfSize;
    sun.orthoRight = sun.orthoTop = frustum.halfSize;
    sun.shadowMinZ = frustum.minZ;
    sun.shadowMaxZ = frustum.maxZ;
    // Moving the light recomputes its projection, but a zoom alone may not move it.
    sun.forceProjectionMatrixCompute();
  });

  return { scene, camera, shadows };
}

/** `colour` as a face turned straight up shows it in full light: lit by the sky and the sun, unshadowed and unfogged. */
export function litFromAbove(colour: Color3): Color3 {
  const sun = SUN_INTENSITY * -sunDirection(0).y;
  return colour.multiply(Color3.FromHexString(LIGHT_COLOUR).scale(HEMI_INTENSITY).add(new Color3(sun, sun, sun)));
}

/** Whether `mesh`'s world bounding box reaches over `rect`. */
function isOver(mesh: AbstractMesh, rect: GroundRect): boolean {
  const { minimumWorld: min, maximumWorld: max } = mesh.getBoundingInfo().boundingBox;
  return min.x <= rect.x1 && max.x >= rect.x0 && min.z <= rect.z1 && max.z >= rect.z0;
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
