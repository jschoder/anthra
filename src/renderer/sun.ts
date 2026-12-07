import { CAMERA_INITIAL_ALPHA, ISOMETRIC_TILT_BETA, type OrthoExtent, type Target } from './camera';

// The sun from the chosen look ([27], [41]).
const SUN_ELEVATION_DEG = 35;
/** The sun's direction at Facing 0. It turns with the camera, so every Facing is lit alike. */
const SUN_DIRECTION_DEG = 195;
/** Shadow map side, in texels ([41]). */
export const SHADOW_MAP_SIZE = 2048;
/** Depth kept free before and after the fitted box (from the terrain prototype). */
const SHADOW_DEPTH_PAD = 5;
/** How far unit shading's key light leans from straight up toward the sun, as a horizontal share. */
const KEY_LIGHT_TILT = 0.6;

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A ground box: X in x0..x1, Z in z0..z1. */
export interface GroundRect {
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
}

/** The sun's light as a DirectionalLight sends it (travelling, unit length), at camera `alpha`. */
export function sunDirection(alpha: number): Vec3 {
  const elevation = (SUN_ELEVATION_DEG * Math.PI) / 180;
  const azimuth = (SUN_DIRECTION_DEG * Math.PI) / 180 + alpha - CAMERA_INITIAL_ALPHA;
  return { x: Math.cos(azimuth) * Math.cos(elevation), y: -Math.sin(elevation), z: Math.sin(azimuth) * Math.cos(elevation) };
}

/** Unit shading's key light, at camera `alpha`: mostly from above, tilted toward the sun (the prototype's `lightDirW`). */
export function keyLightDirection(alpha: number): Vec3 {
  const sun = sunDirection(alpha);
  const horizontal = Math.hypot(sun.x, sun.z);
  return normalize({ x: (-sun.x / horizontal) * KEY_LIGHT_TILT, y: 1, z: (-sun.z / horizontal) * KEY_LIGHT_TILT });
}

/**
 * The ground box the orthographic camera at `target`, `alpha` (and the fixed isometric beta) sees
 * between heights 0 and `top`, grown by `margin` on every side.
 */
export function visibleGround(target: Target, alpha: number, extent: OrthoExtent, top: number, margin: number): GroundRect {
  const toCamera = { x: Math.cos(alpha) * Math.sin(ISOMETRIC_TILT_BETA), y: Math.cos(ISOMETRIC_TILT_BETA), z: Math.sin(alpha) * Math.sin(ISOMETRIC_TILT_BETA) };
  const { f, r, u } = viewAxes(scale(toCamera, -1));
  const xs: number[] = [];
  const zs: number[] = [];
  for (const sx of [extent.left, extent.right]) {
    for (const sy of [extent.bottom, extent.top]) {
      const p = add({ x: target.x, y: 0, z: target.z }, add(scale(r, sx), scale(u, sy)));
      for (const y of [0, top]) {
        const g = add(p, scale(f, (y - p.y) / f.y));
        xs.push(g.x);
        zs.push(g.z);
      }
    }
  }
  return { x0: Math.min(...xs) - margin, x1: Math.max(...xs) + margin, z0: Math.min(...zs) - margin, z1: Math.max(...zs) + margin };
}

/** Where the sun's shadow camera goes: an orthographic box `halfSize` wide each way, `minZ..maxZ` deep from `position`. */
export interface ShadowFrustum {
  readonly position: Vec3;
  readonly halfSize: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/**
 * The shadow frustum fitted to `rect` from the floor to `top`, seen along `sun` ([41]). Its size goes
 * up in steps of 4 world units and its centre snaps to whole texels, so while the camera pans the
 * texels stay put in the world and the shadows don't shimmer.
 */
export function fitShadow(rect: GroundRect, top: number, sun: Vec3): ShadowFrustum {
  const { f, r, u } = viewAxes(sun);
  let [minR, maxR, minU, maxU, minF, maxF] = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
  for (const x of [rect.x0, rect.x1]) {
    for (const y of [0, top]) {
      for (const z of [rect.z0, rect.z1]) {
        const p = { x, y, z };
        [minR, maxR] = [Math.min(minR, dot(p, r)), Math.max(maxR, dot(p, r))];
        [minU, maxU] = [Math.min(minU, dot(p, u)), Math.max(maxU, dot(p, u))];
        [minF, maxF] = [Math.min(minF, dot(p, f)), Math.max(maxF, dot(p, f))];
      }
    }
  }
  // The extra world unit leaves room for the snap, at most half a texel each way (a texel is far below a unit).
  const size = Math.ceil((Math.max(maxR - minR, maxU - minU) + 1) / 4) * 4;
  const texel = size / SHADOW_MAP_SIZE;
  const snap = (v: number) => Math.round(v / texel) * texel;
  const back = minF - SHADOW_DEPTH_PAD;
  const position = add(add(scale(r, snap((minR + maxR) / 2)), scale(u, snap((minU + maxU) / 2))), scale(f, back));
  return { position, halfSize: size / 2, minZ: SHADOW_DEPTH_PAD / 10, maxZ: maxF - back + SHADOW_DEPTH_PAD };
}

/** The view axes Babylon builds looking along `direction` (LookAtLH, up = +Y): forward, right, up. */
function viewAxes(direction: Vec3): { f: Vec3; r: Vec3; u: Vec3 } {
  const f = normalize(direction);
  const r = normalize({ x: f.z, y: 0, z: -f.x });
  return { f, r, u: { x: f.y * r.z - f.z * r.y, y: f.z * r.x - f.x * r.z, z: f.x * r.y - f.y * r.x } };
}

const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const scale = (a: Vec3, k: number): Vec3 => ({ x: a.x * k, y: a.y * k, z: a.z * k });
const normalize = (a: Vec3) => scale(a, 1 / Math.hypot(a.x, a.y, a.z));
