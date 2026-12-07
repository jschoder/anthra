import { BLOCK_HEIGHT } from './terrain';

// Camera tunables ([15], [16]). Tests read these; they never assert their values.

/** True isometric tilt from vertical: the camera looks down at atan(1/√2) ≈ 35.26°. */
export const ISOMETRIC_TILT_BETA = Math.PI / 2 - Math.atan(1 / Math.SQRT2);
/** Facing 0: the camera on the low-index (0, 0) side, looking toward +X and +Z. */
export const CAMERA_INITIAL_ALPHA = (-3 * Math.PI) / 4;
/** Orthographic, so it only has to keep the camera outside the scene. */
export const CAMERA_RADIUS = 1000;
/** Zoom, in Cells visible across the screen. */
export const ZOOM_MIN = 6;
export const ZOOM_DEFAULT = 24;
export const ZOOM_MAX = 64;
/** Zoom factor per 100 px of mouse-wheel delta. */
export const ZOOM_STEP = 1.1;
/** Pan speed, in screen widths per second. */
export const PAN_SPEED = 0.8;
/** Width of the screen-edge band that scrolls the view, in CSS px. */
export const EDGE_SCROLL_PX = 8;

/** A camera Facing, 0–3; Facing k is `alpha = CAMERA_INITIAL_ALPHA + k·π/2`. */
export type Facing = number;

export interface Target {
  readonly x: number;
  readonly z: number;
}

/** Pan input in screen terms: each component −1..1. */
export interface PanDirection {
  readonly right: number;
  readonly up: number;
}

export interface OrthoExtent {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

export interface PanBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export function alphaOf(facing: Facing): number {
  return CAMERA_INITIAL_ALPHA + (facing * Math.PI) / 2;
}

/** The horizontal extent is the zoom; the vertical one follows the aspect ratio (width / height). */
export function orthoExtent(cellsVisible: number, aspect: number): OrthoExtent {
  const half = cellsVisible / 2;
  return { left: -half, right: half, top: half / aspect, bottom: -half / aspect };
}

export function zoomBy(cellsVisible: number, wheelDelta: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, cellsVisible * ZOOM_STEP ** (wheelDelta / 100)));
}

/** The unit ground directions of screen-up (away from the camera) and screen-right at `facing`. */
export function groundAxes(facing: Facing): { readonly forward: Target; readonly right: Target } {
  const alpha = alphaOf(facing);
  const forward = { x: -Math.cos(alpha), z: -Math.sin(alpha) };
  return { forward, right: { x: forward.z, z: -forward.x } };
}

/**
 * Where the target may go: into the void only until a corner of the map's rim (at the void's
 * height, BLOCK_HEIGHT) is flush with the viewport edge it faces. A per-axis box, so where the
 * view's half width and half ground depth differ, one pair of corners can go a little past flush.
 * On an axis narrower than the view, the inset shrinks to half the map, so the target stays centred.
 */
export function panBounds(width: number, depth: number, cellsVisible: number, aspect: number, facing: Facing): PanBounds {
  const { right, top } = orthoExtent(cellsVisible, aspect);
  const halfGround = top / Math.cos(ISOMETRIC_TILT_BETA);
  const viewInset = Math.min(right, halfGround) / Math.SQRT2;
  // A point at height h shows where the ground h·tan(β) further along the view direction does.
  const { forward } = groundAxes(facing);
  const shift = BLOCK_HEIGHT * Math.tan(ISOMETRIC_TILT_BETA);
  const axis = (size: number, offset: number) => {
    const inset = Math.min(viewInset, size / 2);
    return [inset + offset, size - inset + offset] as const;
  };
  const [minX, maxX] = axis(width, shift * forward.x);
  const [minZ, maxZ] = axis(depth, shift * forward.z);
  return { minX, maxX, minZ, maxZ };
}

export function clampTarget(target: Target, bounds: PanBounds): Target {
  const { minX, maxX, minZ, maxZ } = bounds;
  return { x: Math.min(maxX, Math.max(minX, target.x)), z: Math.min(maxZ, Math.max(minZ, target.z)) };
}

/** Moves the target `distance` world units in screen direction `dir`, camera-relative. Unclamped. */
export function pan(target: Target, dir: PanDirection, distance: number, facing: Facing): Target {
  const length = Math.hypot(dir.right, dir.up);
  if (length === 0) return target;
  const { forward, right } = groundAxes(facing);
  const k = distance / length;
  return {
    x: target.x + (right.x * dir.right + forward.x * dir.up) * k,
    z: target.z + (right.z * dir.right + forward.z * dir.up) * k,
  };
}
