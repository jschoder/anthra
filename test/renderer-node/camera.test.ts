import { fc, test } from '@fast-check/vitest';
import { describe, expect } from 'vitest';
import {
  ISOMETRIC_TILT_BETA,
  ZOOM_MAX,
  ZOOM_MIN,
  alphaOf,
  clampTarget,
  orthoExtent,
  pan,
  panBounds,
  zoomBy,
} from '../../src/renderer/camera';
import { BLOCK_HEIGHT } from '../../src/renderer/terrain';

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => a.map((c) => c / Math.hypot(...a)) as V3;

/**
 * Oracle: where world point `p` lands on screen, relative to the screen centre, for an orthographic
 * ArcRotateCamera at `facing` looking at `target` (Babylon's left-handed LookAt: x = up × forward).
 */
function screenOf(p: V3, target: { x: number; z: number }, facing: number) {
  const alpha = alphaOf(facing);
  const beta = ISOMETRIC_TILT_BETA;
  const forward = unit([-Math.cos(alpha) * Math.sin(beta), -Math.cos(beta), -Math.sin(alpha) * Math.sin(beta)]);
  const right = unit(cross([0, 1, 0], forward));
  const up = cross(forward, right);
  const d = sub(p, [target.x, 0, target.z]);
  return { x: dot(d, right), y: dot(d, up) };
}

const FACINGS = [0, 1, 2, 3];

describe('camera framing', () => {
  test('T15.1 the ortho extent spans cellsVisible horizontally and follows the aspect ratio vertically', () => {
    expect(orthoExtent(24, 2)).toEqual({ left: -12, right: 12, top: 6, bottom: -6 });
    expect(orthoExtent(10, 0.5)).toEqual({ left: -5, right: 5, top: 10, bottom: -10 });
  });

  test('T15.1 the pan clamp gives the expected [min, max] for target.x/target.z', () => {
    // At aspect √3 the half view depth on the ground equals the half width (12), so the inset is 12/√2 = 6√2.
    // The map's rim at height h shows h·√2 further along the view direction (tan β = √2 at the true
    // isometric tilt): h on x and h on z, toward +X+Z at Facing 0 and −X−Z at Facing 2.
    const r = 6 * Math.SQRT2;
    const h = BLOCK_HEIGHT;
    const at0 = panBounds(96, 80, 24, Math.sqrt(3), 0);
    expect(at0.minX).toBeCloseTo(r + h, 9);
    expect(at0.maxX).toBeCloseTo(96 - r + h, 9);
    expect(at0.minZ).toBeCloseTo(r + h, 9);
    expect(at0.maxZ).toBeCloseTo(80 - r + h, 9);
    const at2 = panBounds(96, 80, 24, Math.sqrt(3), 2);
    expect(at2.minX).toBeCloseTo(r - h, 9);
    expect(at2.maxZ).toBeCloseTo(80 - r - h, 9);
  });

  describe('T15.1 at the pan clamp a corner of the map rim is flush with the viewport edge it faces', () => {
    const [width, depth, zoom] = [96, 80, 24];
    for (const facing of FACINGS) {
      test(`aspect √3 (exact), Facing ${facing}`, () => {
        const aspect = Math.sqrt(3);
        const { top, right } = orthoExtent(zoom, aspect);
        const b = panBounds(width, depth, zoom, aspect, facing);
        for (const [x, cx] of [[b.minX, 0], [b.maxX, width]] as const) {
          for (const [z, cz] of [[b.minZ, 0], [b.maxZ, depth]] as const) {
            const s = screenOf([cx, BLOCK_HEIGHT, cz], { x, z }, facing);
            // On the boundary, at the middle of one edge.
            expect(Math.max(Math.abs(s.x) / right, Math.abs(s.y) / top)).toBeCloseTo(1, 9);
            expect(Math.min(Math.abs(s.x) / right, Math.abs(s.y) / top)).toBeCloseTo(0, 9);
          }
        }
      });

      test(`aspect 16:9, Facing ${facing}: every rim corner reaches the screen, the near and far ones exactly`, () => {
        const aspect = 16 / 9;
        const { top, right } = orthoExtent(zoom, aspect);
        const b = panBounds(width, depth, zoom, aspect, facing);
        for (const [x, cx] of [[b.minX, 0], [b.maxX, width]] as const) {
          for (const [z, cz] of [[b.minZ, 0], [b.maxZ, depth]] as const) {
            const s = screenOf([cx, BLOCK_HEIGHT, cz], { x, z }, facing);
            expect(Math.abs(s.x)).toBeLessThanOrEqual(right + 1e-9);
            expect(Math.abs(s.y)).toBeLessThanOrEqual(top + 1e-9);
            if (Math.abs(s.x) < 1e-9) expect(Math.abs(s.y)).toBeCloseTo(top, 9);
          }
        }
      });
    }
  });

  test('T15.1 on an axis where the map is narrower than the view the target stays centred on the rim', () => {
    const b = panBounds(4, 80, 24, 16 / 9, 0);
    expect(b.minX).toBeCloseTo(2 + BLOCK_HEIGHT, 9);
    expect(b.maxX).toBe(b.minX);
    expect(b.minZ).toBeLessThan(b.maxZ);
  });

  test.prop([fc.double({ min: ZOOM_MIN, max: ZOOM_MAX, noNaN: true }), fc.double({ min: -1e6, max: 1e6, noNaN: true })])(
    'T15.2 zoom never leaves [ZOOM_MIN, ZOOM_MAX]',
    (cellsVisible, wheelDelta) => {
      const zoomed = zoomBy(cellsVisible, wheelDelta);
      expect(zoomed).toBeGreaterThanOrEqual(ZOOM_MIN);
      expect(zoomed).toBeLessThanOrEqual(ZOOM_MAX);
    },
  );

  test('T15.2 zoom exactly at ZOOM_MIN / ZOOM_MAX clamps and never exceeds it', () => {
    expect(zoomBy(ZOOM_MIN, -100)).toBe(ZOOM_MIN);
    expect(zoomBy(ZOOM_MAX, 100)).toBe(ZOOM_MAX);
    expect(zoomBy(ZOOM_MIN, 100)).toBeGreaterThan(ZOOM_MIN);
    expect(zoomBy(ZOOM_MAX, -100)).toBeLessThan(ZOOM_MAX);
  });

  test('T15.2 a pan at the exact computed bound holds, and pushing past it does not overshoot', () => {
    for (const facing of FACINGS) {
      const b = panBounds(96, 80, 24, 16 / 9, facing);
      for (const corner of [{ x: b.minX, z: b.minZ }, { x: b.maxX, z: b.maxZ }, { x: b.minX, z: b.maxZ }]) {
        expect(clampTarget(corner, b)).toEqual(corner);
        for (const dir of [{ right: 1, up: 0 }, { right: -1, up: 0 }, { right: 0, up: 1 }, { right: 0, up: -1 }]) {
          const moved = clampTarget(pan(corner, dir, 5, facing), b);
          expect(moved.x).toBeGreaterThanOrEqual(b.minX);
          expect(moved.x).toBeLessThanOrEqual(b.maxX);
          expect(moved.z).toBeGreaterThanOrEqual(b.minZ);
          expect(moved.z).toBeLessThanOrEqual(b.maxZ);
        }
      }
      expect(clampTarget({ x: b.maxX + 3, z: b.minZ - 3 }, b)).toEqual({ x: b.maxX, z: b.minZ });
    }
  });

  test('pan is camera-relative: screen-up and screen-right move the view that way on screen at every Facing', () => {
    const target = { x: 50, z: 40 };
    for (const facing of FACINGS) {
      const movedUp = pan(target, { right: 0, up: 1 }, 3, facing);
      const up = screenOf([movedUp.x, 0, movedUp.z], target, facing);
      expect(up.x).toBeCloseTo(0, 9);
      expect(up.y).toBeGreaterThan(0);
      const movedRight = pan(target, { right: 1, up: 0 }, 3, facing);
      const right = screenOf([movedRight.x, 0, movedRight.z], target, facing);
      expect(right.x).toBeCloseTo(3, 9);
      expect(right.y).toBeCloseTo(0, 9);
    }
  });

  test('a diagonal pan moves the same distance as a straight one', () => {
    const moved = pan({ x: 0, z: 0 }, { right: 1, up: 1 }, 2, 0);
    expect(Math.hypot(moved.x, moved.z)).toBeCloseTo(2, 9);
  });
});
