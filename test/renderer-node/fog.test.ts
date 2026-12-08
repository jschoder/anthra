import { fc, test } from '@fast-check/vitest';
import { describe, expect } from 'vitest';
import { DIM, FOG_FADE_MS, FOG_TEXTURE_SIZE, createFog, fogAmount } from '../../src/renderer/fog';
import { TERRAIN_CHUNK } from '../../src/renderer/terrain';
import { cell } from '../../src/sim/coords';
import { TICK_MS } from '../../src/sim/match';
import { rendererViewOf } from '../fixtures/rendererView';

/** k is drawn in steps of 1/255: a fade ends within half a step of its target. */
const STEP = 1 / 255;

/** A run of 3 × 2 views (see `rendererViewOf`), each arriving `gap` ms after the one before. */
const views = fc.array(
  fc.record({
    rows: fc.array(fc.array(fc.constantFrom('.', '#', ':', '=', '?'), { minLength: 2, maxLength: 2 }).map((r) => r.join('')), {
      minLength: 3,
      maxLength: 3,
    }),
    gap: fc.integer({ min: 0, max: 2 * FOG_FADE_MS }),
  }),
  { minLength: 1, maxLength: 12 },
);

describe('fog amount', () => {
  test('T41.4 k is 1 for an unexplored cell, DIM for an explored cell outside the visible mask, and 0 for a visible cell', () => {
    expect(fogAmount(false, false)).toBe(1);
    expect(fogAmount(true, false)).toBe(DIM);
    expect(fogAmount(true, true)).toBe(0);
  });
});

describe('fog fade', () => {
  const c = cell(1, 0);

  test('T41.6 right after a tick the drawn k equals the k shown just before it, and one fade time later the newest view\'s', () => {
    const fog = createFog(2, 1);
    fog.receive(rendererViewOf(['.', '.']), 0);
    fog.receive(rendererViewOf(['.', ':']), 1000);
    expect(fog.shownAt(c, 1000)).toBe(0);
    const halfway = fog.shownAt(c, 1000 + FOG_FADE_MS / 2);
    expect(halfway).toBeGreaterThan(0);
    expect(halfway).toBeLessThan(DIM);
    expect(fog.shownAt(c, 1000 + FOG_FADE_MS)).toBe(DIM);
    expect(fog.shownAt(c, 1000 + 2 * FOG_FADE_MS)).toBe(DIM);
  });

  test('T41.6 a cell still fading when the next tick arrives continues from the shade it shows at that moment', () => {
    for (const third of ['.', ':']) {
      const fog = createFog(2, 1);
      fog.receive(rendererViewOf(['.', '.']), 0);
      fog.receive(rendererViewOf(['.', ':']), 1000);
      const arrival = 1000 + FOG_FADE_MS / 3;
      const shown = fog.shownAt(c, arrival);
      fog.receive(rendererViewOf(['.', third]), arrival);
      expect(fog.shownAt(c, arrival), `then ${third}`).toBe(shown);
      expect(fog.shownAt(c, arrival + FOG_FADE_MS), `then ${third}`).toBe(third === '.' ? 0 : DIM);
    }
  });

  test('the first view fades in from void, like any newly explored cell', () => {
    const fog = createFog(3, 1);
    expect(fog.shownAt(c, 0)).toBe(1);
    fog.receive(rendererViewOf(['.', ':', '?']), 500);
    for (const i of [0, 1, 2]) expect(fog.shownAt(cell(i, 0), 500)).toBe(1);
    expect([0, 1, 2].map((i) => fog.shownAt(cell(i, 0), 500 + FOG_FADE_MS))).toEqual([0, DIM, 1]);
  });

  test.prop([views])('T41.6 over any run of views: no jump at a tick, and one fade time after the last view its k', (run) => {
    const fog = createFog(3, 2);
    const cells = [0, 1, 2].flatMap((i) => [0, 1].map((j) => cell(i, j)));
    let now = 0;
    for (const { rows, gap } of run) {
      now += gap;
      const before = cells.map((c) => fog.shownAt(c, now));
      fog.receive(rendererViewOf(rows), now);
      cells.forEach((c, k) => {
        // Exact, but for a fade ending within half a step of its target.
        expect(Math.abs(fog.shownAt(c, now) - before[k]!)).toBeLessThanOrEqual(STEP / 2);
      });
    }
    const last = rendererViewOf(run.at(-1)!.rows);
    const expected = cells.map((c) => fogAmount(last.memory.explored[c.i * 2 + c.j] === 1, last.visible[c.i * 2 + c.j] === 1));
    expect(cells.map((c) => fog.shownAt(c, now + FOG_FADE_MS))).toEqual(expected);
  });

  test('under a steady stream of Ticks a fade still ends: the cell then shows the newest view\'s k at once', () => {
    const fog = createFog(2, 1);
    fog.receive(rendererViewOf(['.', '.']), 0);
    let now = FOG_FADE_MS;
    const nextTick = () => fog.receive(rendererViewOf(['.', ':']), (now += TICK_MS));
    nextTick();
    expect(fog.shownAt(c, now)).toBe(0);
    for (let n = 0; n < 100; n++) nextTick();
    expect(fog.shownAt(c, now)).toBe(DIM);
  });

  test('a cell whose explored and visible bits stay the same never fades', () => {
    const fog = createFog(2, 1);
    fog.receive(rendererViewOf([':', '.']), 0);
    fog.receive(rendererViewOf(['=', ':']), 1000);
    for (const now of [1000, 1000 + FOG_FADE_MS / 2, 1000 + FOG_FADE_MS]) expect(fog.shownAt(cell(0, 0), now)).toBe(DIM);
  });
});

describe('fog textures', () => {
  // 2 × 2 chunks, the far ones partial.
  const [width, depth] = [TERRAIN_CHUNK + 3, TERRAIN_CHUNK + 5];
  const N = FOG_TEXTURE_SIZE;
  const rows = fc
    .uint8Array({ minLength: width * depth, maxLength: width * depth })
    .map((bytes) => Array.from({ length: width }, (_, i) => Array.from(bytes.subarray(i * depth, (i + 1) * depth), (b) => '.:?'[b % 3]).join('')));

  test.prop([rows, rows], { numRuns: 20 })(
    "T41.5 a chunk's border texels equal the edge cells of the neighbouring chunks, and 1 beyond the map edge",
    (first, second) => {
      const fog = createFog(width, depth);
      fog.receive(rendererViewOf(first), 0);
      fog.receive(rendererViewOf(second), FOG_FADE_MS / 2); // mid-fade, so start and target differ
      const textures = [0, 1].map((cx) => [0, 1].map((cz) => fog.texels(cx, cz, new Uint8Array(N * N * 2))));
      /** The (start, target) bytes chunk (cx, cz) holds for the cell at world (x, z), or undefined if it holds none. */
      const held = (cx: number, cz: number, x: number, z: number) => {
        const [tx, tz] = [x - cx * TERRAIN_CHUNK + 1, z - cz * TERRAIN_CHUNK + 1];
        if (tx < 0 || tx >= N || tz < 0 || tz >= N) return undefined;
        const k = (tz * N + tx) * 2;
        return [textures[cx]![cz]![k]!, textures[cx]![cz]![k + 1]!];
      };
      const wrong: string[] = [];
      for (const cx of [0, 1]) {
        for (const cz of [0, 1]) {
          for (let tx = 0; tx < N; tx++) {
            for (let tz = 0; tz < N; tz++) {
              const [x, z] = [cx * TERRAIN_CHUNK + tx - 1, cz * TERRAIN_CHUNK + tz - 1];
              const onMap = x >= 0 && z >= 0 && x < width && z < depth;
              // On the map, the cell's own chunk holds it inside its border, and every other copy matches.
              const expected = onMap ? held(Math.floor(x / TERRAIN_CHUNK), Math.floor(z / TERRAIN_CHUNK), x, z)! : [255, 255];
              const texel = held(cx, cz, x, z)!;
              if (texel[0] !== expected[0] || texel[1] !== expected[1]) wrong.push(`chunk ${cx},${cz} texel ${tx},${tz}: ${texel}, not ${expected}`);
            }
          }
        }
      }
      expect(wrong).toEqual([]);
    },
  );

  test("a texel holds its cell's k when the newest view arrived and the newest view's k, as bytes", () => {
    const fog = createFog(2, 2);
    const texels = new Uint8Array(N * N * 2);
    /** The bytes of Cell (x, z)'s texel, one in from the border. */
    const at = (x: number, z: number) => [...texels.subarray(((z + 1) * N + x + 1) * 2, ((z + 1) * N + x + 1) * 2 + 2)];
    const dim = Math.round(DIM * 255);
    fog.receive(rendererViewOf(['..', '??']), 0);
    fog.receive(rendererViewOf([':.', '??']), FOG_FADE_MS);
    fog.texels(0, 0, texels);
    expect([at(0, 0), at(0, 1), at(1, 0), at(1, 1)]).toEqual([[0, dim], [0, 0], [255, 255], [255, 255]]);
    fog.receive(rendererViewOf([':.', '?:']), 2 * FOG_FADE_MS);
    expect(at(1, 1)).toEqual([255, 255]); // written only by `texels`
    expect(fog.texels(0, 0, texels)).toBe(texels);
    expect([at(0, 0), at(0, 1), at(1, 0), at(1, 1)]).toEqual([[dim, dim], [0, 0], [255, 255], [255, dim]]);
  });

  test.prop([views, fc.double({ min: 0, max: 1, noNaN: true })])(
    'what the shader draws, the texels mixed by progress, is the shown k to within half a drawn step',
    (run, part) => {
      const fog = createFog(3, 2);
      let now = 0;
      for (const { rows, gap } of run) fog.receive(rendererViewOf(rows), (now += gap));
      const at = now + part * FOG_FADE_MS;
      const s = fog.progress(at);
      const texels = fog.texels(0, 0, new Uint8Array(N * N * 2));
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 2; j++) {
          const o = ((j + 1) * N + i + 1) * 2;
          const drawn = (texels[o]! * (1 - s) + texels[o + 1]! * s) / 255;
          expect(Math.abs(drawn - fog.shownAt(cell(i, j), at))).toBeLessThanOrEqual(STEP / 2 + 1e-12); // float slack
        }
      }
    },
  );
});
