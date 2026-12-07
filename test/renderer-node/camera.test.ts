import { fc, test } from '@fast-check/vitest';
import { describe, expect } from 'vitest';
import {
  type CameraInput,
  type CameraState,
  E_TURN,
  ISOMETRIC_TILT_BETA,
  ROTATE_DURATION_MS,
  type Turn,
  ZOOM_DEFAULT,
  ZOOM_MAX,
  ZOOM_MIN,
  alphaOf,
  cameraAlpha,
  clampTarget,
  orthoExtent,
  pan,
  panBounds,
  updateCamera,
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

const MAP = { width: 96, depth: 80 };
const ASPECT = 16 / 9;
const D = ROTATE_DURATION_MS;
const Q_TURN = -E_TURN as Turn;
const at = (facing: number): CameraState => ({ target: { x: 48, z: 40 }, cellsVisible: ZOOM_DEFAULT, facing, turns: [], turnMs: 0 });
/** One frame `dtMs` long; input not given is idle. */
const frame = (state: CameraState, dtMs: number, input: Partial<CameraInput> = {}) =>
  updateCamera(state, { pan: { right: 0, up: 0 }, wheel: 0, turns: [], ...input }, dtMs, MAP, ASPECT);
const press = (state: CameraState, ...turns: Turn[]) => frame(state, 0, { turns });
/** a − b, wrapped into (−π, π]. */
const angleBetween = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

describe('camera rotation', () => {
  describe('T16.1 a Q/E step changes the Facing by ±1 mod 4 and turns alpha the short ±90° way', () => {
    const next = new Map<Turn, number[]>([
      [1, [1, 2, 3, 0]],
      [-1, [3, 0, 1, 2]],
    ]);
    for (const [turn, after] of next) {
      for (const facing of FACINGS) {
        test(`Facing ${facing}, step ${turn} → Facing ${after[facing]}`, () => {
          const pressed = press(at(facing), turn);
          const from = alphaOf(facing);
          expect(pressed.facing).toBe(facing);
          expect(cameraAlpha(pressed)).toBeCloseTo(from, 12);
          let previous = from;
          for (let k = 1; k < 10; k++) {
            const during = frame(pressed, (k * D) / 10);
            expect(during.facing).toBe(facing);
            const alpha = cameraAlpha(during);
            expect((alpha - previous) * turn).toBeGreaterThan(0);
            previous = alpha;
          }
          const almost = cameraAlpha(frame(pressed, D - 1e-6));
          expect(almost - from).toBeCloseTo((turn * Math.PI) / 2, 6);
          const landed = frame(pressed, D);
          expect(landed.facing).toBe(after[facing]);
          expect(landed.turns).toEqual([]);
          expect(angleBetween(cameraAlpha(landed), almost)).toBeCloseTo(0, 6);
        });
      }
    }
  });

  test('T16.2 two presses within one step reach two Facings away as two chained steps', () => {
    const once = frame(press(at(0), E_TURN), D / 3);
    const twice = frame(press(at(0), E_TURN), D / 3, { turns: [E_TURN] });
    // The second press neither re-plans the step in flight nor is dropped.
    expect(cameraAlpha(frame(twice, D / 6))).toBe(cameraAlpha(frame(once, D / 6)));
    const landed = frame(twice, (2 * D) / 3);
    expect(landed.facing).toBe(1);
    expect(cameraAlpha(landed)).toBeCloseTo(alphaOf(1), 12); // settles at the middle Facing
    expect(cameraAlpha(frame(landed, D / 2))).toBe(cameraAlpha(frame(press(at(1), E_TURN), D / 2)));
    const done = frame(landed, D);
    expect(done.facing).toBe(2);
    expect(done.turns).toEqual([]);
  });

  test('a turn in the other direction queues as its own step, not cancelling the one in flight', () => {
    const back = frame(press(at(0), E_TURN), D / 3, { turns: [Q_TURN] });
    expect(frame(back, (2 * D) / 3).facing).toBe(1);
    expect(frame(back, (5 * D) / 3).facing).toBe(0);
  });

  test('one long frame lands every step it covers, carrying the leftover time into the next', () => {
    const queued = press(at(2), E_TURN, E_TURN, E_TURN);
    const later = frame(queued, 2.5 * D);
    expect(later.facing).toBe(0);
    expect(cameraAlpha(later)).toBe(cameraAlpha(frame(press(at(0), E_TURN), D / 2)));
  });

  test('T16.3 pan input during a rotation is a no-op until the Facing settles', () => {
    const right = { pan: { right: 1, up: 0 } };
    let state = frame(at(0), D / 4, { ...right, turns: [E_TURN] });
    expect(state.target).toEqual(at(0).target);
    for (let k = 0; k < 3; k++) {
      state = frame(state, D / 4, right);
      expect(state.target).toEqual(at(0).target);
    }
    state = frame(state, D / 4, right); // lands
    expect(state.turns).toEqual([]);
    expect(state.target).toEqual(at(0).target);
    const panned = frame(state, D / 4, right);
    expect(panned.target).not.toEqual(at(0).target);
  });

  test('E spins the world clockwise on screen: what was screen-right ends screen-down; Q mirrors it', () => {
    const target = { x: 48, z: 40 };
    for (const facing of FACINGS) {
      const p = pan(target, { right: 1, up: 0 }, 3, facing);
      for (const [turn, down] of [[E_TURN, -1], [Q_TURN, 1]] as const) {
        const landed = frame(press(at(facing), turn), D).facing;
        const s = screenOf([p.x, 0, p.z], target, landed);
        expect(s.x).toBeCloseTo(0, 9);
        expect(Math.sign(s.y)).toBe(down);
      }
    }
  });

  test('T15.1 when a step lands at the map edge, the target is pulled into the new Facing\'s pan clamp', () => {
    for (const facing of FACINGS) {
      const b = panBounds(MAP.width, MAP.depth, ZOOM_DEFAULT, ASPECT, facing);
      for (const corner of [{ x: b.minX, z: b.minZ }, { x: b.maxX, z: b.maxZ }, { x: b.minX, z: b.maxZ }, { x: b.maxX, z: b.minZ }]) {
        for (const turn of [E_TURN, Q_TURN]) {
          const pressed = press({ ...at(facing), target: corner }, turn);
          expect(frame(pressed, D / 2).target).toEqual(corner); // the pivot holds during the step
          const landed = frame(pressed, D);
          expect(clampTarget(landed.target, panBounds(MAP.width, MAP.depth, ZOOM_DEFAULT, ASPECT, landed.facing))).toEqual(landed.target);
        }
      }
    }
  });
});
