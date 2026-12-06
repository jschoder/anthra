import { expect, test } from 'vitest';

// Guards the GPU-check toolchain: later Renderer tests need a real WebGL2 context (SwiftShader).
test('Chromium provides a WebGL2 context', () => {
  const gl = document.createElement('canvas').getContext('webgl2');
  expect(gl).not.toBeNull();
});
