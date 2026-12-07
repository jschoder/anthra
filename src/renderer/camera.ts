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
/** How long one Q/E step takes. Chained steps play back to back. */
export const ROTATE_DURATION_MS = 250;
/** One Q/E step turns alpha by 90°: four Facings. */
export const ROTATE_STEP = Math.PI / 2;
/** The easing of one step: cubic ease-in/ease-out over progress 0..1. */
export const ROTATE_EASE = (t: number): number => (t < 0.5 ? 4 * t ** 3 : 1 - 4 * (1 - t) ** 3);
/**
 * E's step: alpha grows, so the camera orbits counterclockwise seen from above and the world spins
 * clockwise. Q is the mirror. Flip the sign to swap the keys.
 */
export const E_TURN: Turn = 1;

/** A camera Facing, 0–3; Facing k is `alpha = CAMERA_INITIAL_ALPHA + k·ROTATE_STEP`. */
export type Facing = number;

/** One queued Q/E step, in Facings. */
export type Turn = 1 | -1;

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

/** The camera as the Player moves it. */
export interface CameraState {
  readonly target: Target;
  readonly cellsVisible: number;
  /** The settled Facing, or the one the step in flight is leaving. */
  readonly facing: Facing;
  /** Q/E steps not yet finished, oldest first: `turns[0]` is in flight. */
  readonly turns: readonly Turn[];
  /** Time into `turns[0]`, ms. */
  readonly turnMs: number;
}

/** The Player's camera input over one frame. */
export interface CameraInput {
  readonly pan: PanDirection;
  /** Mouse-wheel delta, px. */
  readonly wheel: number;
  /** Q/E key-downs, in press order. */
  readonly turns: readonly Turn[];
}

export function alphaOf(facing: Facing): number {
  return CAMERA_INITIAL_ALPHA + facing * ROTATE_STEP;
}

/** The camera's alpha now: the Facing, plus the eased part of the step in flight (always the short way). */
export function cameraAlpha(state: CameraState): number {
  const turn = state.turns[0] ?? 0;
  return alphaOf(state.facing) + turn * ROTATE_STEP * ROTATE_EASE(state.turnMs / ROTATE_DURATION_MS);
}

/**
 * One frame of camera movement. Each Q/E press is its own eased step, played after the ones before
 * it. Pan is frozen while a step is in flight, so the pan clamp only ever sees a settled Facing.
 */
export function updateCamera(
  state: CameraState,
  input: CameraInput,
  dtMs: number,
  map: { readonly width: number; readonly depth: number },
  aspect: number,
): CameraState {
  const cellsVisible = zoomBy(state.cellsVisible, input.wheel);
  let { facing, turns, turnMs } = state;
  turnMs = turns.length > 0 ? turnMs + dtMs : 0;
  // A step that lands hands its leftover time to the next one.
  while (turns.length > 0 && turnMs >= ROTATE_DURATION_MS) {
    facing = (facing + turns[0]! + 4) % 4;
    turns = turns.slice(1);
    turnMs = turns.length > 0 ? turnMs - ROTATE_DURATION_MS : 0;
  }
  turns = [...turns, ...input.turns];
  const distance = (PAN_SPEED * cellsVisible * dtMs) / 1000;
  const turning = state.turns.length > 0 || turns.length > 0;
  const target = turning ? state.target : pan(state.target, input.pan, distance, facing);
  // Clamped every frame, so a zoom or a resize that moves the bounds pulls the target back in.
  return { cellsVisible, facing, turns, turnMs, target: clampTarget(target, panBounds(map.width, map.depth, cellsVisible, aspect, facing)) };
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
