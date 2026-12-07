import { Matrix, Vector3 } from '@babylonjs/core';
import { fc, test } from '@fast-check/vitest';
import { describe, expect } from 'vitest';
import { ISOMETRIC_TILT_BETA, ZOOM_MAX, ZOOM_MIN, alphaOf, groundAxes, orthoExtent } from '../../src/renderer/camera';
import { SHADOW_MAP_SIZE, type ShadowFrustum, type Vec3, fitShadow, sunDirection, visibleGround } from '../../src/renderer/sun';

const vector = ({ x, y, z }: Vec3) => new Vector3(x, y, z);
/** Where `p` lies in the sun's view, as Babylon's ShadowGenerator builds it: LookAtLH from the light, up = +Y. Float32. */
function inSunView(p: Vec3, frustum: ShadowFrustum, sun: Vec3): Vector3 {
  const eye = vector(frustum.position);
  return Vector3.TransformCoordinates(vector(p), Matrix.LookAtLH(eye, eye.add(vector(sun)), Vector3.Up()));
}

const view = fc.record({
  x: fc.double({ min: -50, max: 1100, noNaN: true }),
  z: fc.double({ min: -50, max: 1100, noNaN: true }),
  facing: fc.integer({ min: 0, max: 3 }),
  zoom: fc.double({ min: ZOOM_MIN, max: ZOOM_MAX, noNaN: true }),
  aspect: fc.double({ min: 0.5, max: 3, noNaN: true }),
});

describe('the sun and its shadow map', () => {
  test('the sun turns with the camera: it keeps its elevation, and its azimuth moves by as much as alpha', () => {
    const a = sunDirection(alphaOf(0));
    const b = sunDirection(alphaOf(1));
    expect(Math.hypot(a.x, a.y, a.z)).toBeCloseTo(1, 12);
    expect(a.y).toBeLessThan(0);
    expect(b.y).toBeCloseTo(a.y, 12);
    const turned = Math.atan2(b.z, b.x) - Math.atan2(a.z, a.x);
    expect(Math.cos(turned)).toBeCloseTo(Math.cos(alphaOf(1) - alphaOf(0)), 12);
    expect(Math.sin(turned)).toBeCloseTo(Math.sin(alphaOf(1) - alphaOf(0)), 12);
  });

  test.prop([view, fc.double({ min: 0, max: 3, noNaN: true }), fc.double({ min: 0, max: 3, noNaN: true })])(
    'the visible ground is the box around what the screen shows between heights 0 and top, plus a margin',
    ({ x, z, facing, zoom, aspect }, top, margin) => {
      const extent = orthoExtent(zoom, aspect);
      const rect = visibleGround({ x, z }, alphaOf(facing), extent, top, margin);
      // At y = 0 the screen shows a rectangle around the target: its width across, its height stretched by 1/cos β along.
      const { forward, right } = groundAxes(facing);
      const halfAlong = extent.top / Math.cos(ISOMETRIC_TILT_BETA);
      const corners = [-1, 1].flatMap((a) => [-1, 1].map((b) => [x + right.x * extent.right * a + forward.x * halfAlong * b, z + right.z * extent.right * a + forward.z * halfAlong * b]));
      // A point at height `top` shows where the ground top·tan β further along the view does.
      const shift = top * Math.tan(ISOMETRIC_TILT_BETA);
      const all = [...corners, ...corners.map(([cx, cz]) => [cx! - forward.x * shift, cz! - forward.z * shift])];
      expect(rect.x0).toBeCloseTo(Math.min(...all.map((p) => p[0]!)) - margin, 6);
      expect(rect.x1).toBeCloseTo(Math.max(...all.map((p) => p[0]!)) + margin, 6);
      expect(rect.z0).toBeCloseTo(Math.min(...all.map((p) => p[1]!)) - margin, 6);
      expect(rect.z1).toBeCloseTo(Math.max(...all.map((p) => p[1]!)) + margin, 6);
    },
  );

  test.prop([view, fc.double({ min: 0.5, max: 3, noNaN: true })])(
    'the shadow frustum holds the whole visible ground box, from the floor up to top',
    ({ x, z, facing, zoom, aspect }, top) => {
      const sun = sunDirection(alphaOf(facing));
      const rect = visibleGround({ x, z }, alphaOf(facing), orthoExtent(zoom, aspect), top, 1);
      const frustum = fitShadow(rect, top, sun);
      for (const x of [rect.x0, rect.x1]) {
        for (const y of [0, top]) {
          for (const z of [rect.z0, rect.z1]) {
            const v = inSunView({ x, y, z }, frustum, sun);
            // Float32 rounding: far below the half texel or more of slack the fit leaves.
            expect(Math.abs(v.x)).toBeLessThanOrEqual(frustum.halfSize + 1e-3);
            expect(Math.abs(v.y)).toBeLessThanOrEqual(frustum.halfSize + 1e-3);
            expect(v.z).toBeGreaterThanOrEqual(frustum.minZ);
            expect(v.z).toBeLessThanOrEqual(frustum.maxZ);
          }
        }
      }
    },
  );

  test.prop([view, fc.double({ min: -20, max: 20, noNaN: true }), fc.double({ min: -20, max: 20, noNaN: true })])(
    'the shadow texels stay put in the world while the camera pans: same size, edges on one fixed texel grid',
    ({ x, z, facing, zoom, aspect }, dx, dz) => {
      const sun = sunDirection(alphaOf(facing));
      const fit = (tx: number, tz: number) => fitShadow(visibleGround({ x: tx, z: tz }, alphaOf(facing), orthoExtent(zoom, aspect), 2, 1), 2, sun);
      const a = fit(x, z);
      const b = fit(x + dx, z + dz);
      expect(b.halfSize).toBe(a.halfSize);
      const texel = (2 * a.halfSize) / SHADOW_MAP_SIZE;
      for (const frustum of [a, b]) {
        // The frustum's left and bottom edges, in texels from the world origin as the light sees it.
        const origin = inSunView({ x: 0, y: 0, z: 0 }, frustum, sun);
        for (const offset of [origin.x, origin.y]) {
          const edge = (-offset - frustum.halfSize) / texel;
          // Float32 rounding again, a small part of a texel.
          expect(Math.abs(edge - Math.round(edge))).toBeLessThan(0.01);
        }
      }
    },
  );
});
