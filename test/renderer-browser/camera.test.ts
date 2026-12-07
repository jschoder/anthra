import { Engine } from '@babylonjs/core';
import { fc, test } from '@fast-check/vitest';
import { afterAll, describe, expect } from 'vitest';
import {
  CAMERA_RADIUS,
  type CameraState,
  E_TURN,
  ISOMETRIC_TILT_BETA,
  ROTATE_DURATION_MS,
  type Turn,
  ZOOM_DEFAULT,
  cameraAlpha,
  updateCamera,
} from '../../src/renderer/camera';
import { createControls } from '../../src/renderer/controls';
import { applyCamera, createScene } from '../../src/renderer/scene';

const engine = new Engine(document.createElement('canvas'));
afterAll(() => engine.dispose());

/** A scene camera whose beta and radius throw on any write. */
function guardedCamera() {
  const { camera } = createScene(engine);
  for (const key of ['beta', 'radius'] as const) {
    const value = camera[key];
    Object.defineProperty(camera, key, {
      get: () => value,
      set: () => {
        throw new Error(`${key} written`);
      },
    });
  }
  return camera;
}

const frameInput = fc.record({
  dtMs: fc.double({ min: 0, max: 2 * ROTATE_DURATION_MS, noNaN: true }),
  turns: fc.array(fc.constantFrom<Turn>(1, -1), { maxLength: 3 }),
  pan: fc.record({ right: fc.constantFrom(-1, 0, 1), up: fc.constantFrom(-1, 0, 1) }),
  wheel: fc.double({ min: -500, max: 500, noNaN: true }),
});

describe('camera in Chromium', () => {
  test.prop([fc.array(frameInput, { maxLength: 40 })])(
    'T16.3 the rotation code never writes beta or radius for any sequence of Q/E inputs',
    (frames) => {
      const camera = guardedCamera();
      try {
        let state: CameraState = { target: { x: 48, z: 40 }, cellsVisible: ZOOM_DEFAULT, facing: 0, turns: [], turnMs: 0 };
        for (const { dtMs, ...input } of frames) {
          state = updateCamera(state, input, dtMs, { width: 96, depth: 80 }, 16 / 9);
          applyCamera(camera, state, 16 / 9);
          expect(camera.alpha).toBe(cameraAlpha(state));
        }
        expect(camera.beta).toBe(ISOMETRIC_TILT_BETA);
        expect(camera.radius).toBe(CAMERA_RADIUS);
      } finally {
        camera.getScene().dispose();
      }
    },
  );

  test('Q/E are edge-triggered: each key-down is one step, auto-repeat adds none', () => {
    const canvas = document.createElement('canvas');
    const controls = createControls(canvas);
    const key = (code: string, repeat = false) => dispatchEvent(new KeyboardEvent('keydown', { code, repeat }));
    key('KeyE');
    key('KeyE', true);
    key('KeyE', true);
    dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyE' }));
    key('KeyQ');
    key('KeyE');
    expect(controls.takeTurns()).toEqual([E_TURN, -E_TURN, E_TURN]);
    expect(controls.takeTurns()).toEqual([]);
  });
});
