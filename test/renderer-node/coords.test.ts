import { fc, test } from '@fast-check/vitest';
import { expect } from 'vitest';
import { positionFromWorld, worldOf } from '../../src/renderer/coords';
import { position } from '../../src/sim/coords';

test('T13.5 a float world point rounds half away from zero to sub-units', () => {
  expect(positionFromWorld(1.5, -0.25)).toEqual(position(1500, -250));
});

test.prop([fc.integer({ min: -5_000_000, max: 5_000_000 }), fc.integer({ min: -5_000_000, max: 5_000_000 })])(
  'T13.2 Position → Renderer float → Position loses nothing',
  (x, z) => {
    const world = worldOf(position(x, z));
    expect(positionFromWorld(world.x, world.z)).toEqual(position(x, z));
  },
);
