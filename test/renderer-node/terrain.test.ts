import { fc, test } from '@fast-check/vitest';
import { describe, expect } from 'vitest';
import {
  BLOCK_HEIGHT,
  type ChunkGeometry,
  type QuadGeometry,
  TERRAIN_CHUNK,
  type TerrainAccessor,
  VOID_FRAME,
  chunkGeometry,
  chunksAround,
  chunksOver,
  dirtyChunks,
  movingBlockGeometry,
  terrainAccessor,
  voidFrameGeometry,
} from '../../src/renderer/terrain';
import { type Cell, cell } from '../../src/sim/coords';
import { type CellData, height } from '../../src/sim/grid';
import { rendererViewOf, uniformRows } from '../fixtures/rendererView';

const KINDS: Record<string, CellData | null> = { '.': { height: height(0) }, '#': { height: height(1) }, '?': null };

/** Terrain from grid strings (string k = X, character m = Z): `.` floor, `#` block, `?` unexplored. Off-map is null. */
function terrain(rows: string[]): { cellAt: TerrainAccessor; width: number; depth: number } {
  const width = rows.length;
  const depth = rows[0]!.length;
  const cellAt = (c: Cell) => (c.i < 0 || c.j < 0 || c.i >= width || c.j >= depth ? null : KINDS[rows[c.i]![c.j]!]!);
  return { cellAt, width, depth };
}

function allChunks(rows: string[]) {
  const { cellAt, width, depth } = terrain(rows);
  const chunks: ChunkGeometry[] = [];
  for (let cx = 0; cx * TERRAIN_CHUNK < width; cx++) {
    for (let cz = 0; cz * TERRAIN_CHUNK < depth; cz++) chunks.push(chunkGeometry(cellAt, width, depth, cx, cz));
  }
  return chunks;
}

interface Quad {
  readonly xs: number[];
  readonly ys: number[];
  readonly zs: number[];
  readonly normal: [number, number, number];
}

function quadsOf(g: QuadGeometry): Quad[] {
  expect(g.positions.length % 12).toBe(0);
  expect(g.indices.length).toBe((g.positions.length / 12) * 6);
  const quads: Quad[] = [];
  for (let q = 0; q < g.positions.length / 12; q++) {
    const at = (k: number, axis: number) => g.positions[q * 12 + k * 3 + axis]!;
    const n = q * 12;
    quads.push({
      xs: [0, 1, 2, 3].map((k) => at(k, 0)),
      ys: [0, 1, 2, 3].map((k) => at(k, 1)),
      zs: [0, 1, 2, 3].map((k) => at(k, 2)),
      normal: [g.normals[n]!, g.normals[n + 1]!, g.normals[n + 2]!],
    });
  }
  return quads;
}

/** `floor i,j`, `top i,j`, or `face i,j ±x|±z` naming the block cell a face belongs to. */
function label(q: Quad): string {
  const [nx, , nz] = q.normal;
  const x0 = Math.min(...q.xs);
  const z0 = Math.min(...q.zs);
  if (nx === 0 && nz === 0) return `${Math.max(...q.ys) === 0 ? 'floor' : 'top'} ${x0},${z0}`;
  if (nx === -1) return `face ${x0},${z0} -x`;
  if (nx === 1) return `face ${x0 - 1},${z0} +x`;
  if (nz === -1) return `face ${x0},${z0} -z`;
  return `face ${x0},${z0 - 1} +z`;
}

const described = (rows: string[]) =>
  allChunks(rows)
    .flatMap(({ floor, block }) => [...quadsOf(floor), ...quadsOf(block)])
    .map(label)
    .sort();

describe('terrain geometry', () => {
  test('T41.1 faces toward floor, unexplored and off-map neighbours only; unexplored and off-map cells draw nothing', () => {
    expect(described(['#.?', '##.', '?#.'])).toEqual(
      [
        'top 0,0', 'face 0,0 -x', 'face 0,0 -z', 'face 0,0 +z',
        'top 1,0', 'face 1,0 +x', 'face 1,0 -z',
        'top 1,1', 'face 1,1 -x', 'face 1,1 +z',
        'top 2,1', 'face 2,1 +x', 'face 2,1 -z', 'face 2,1 +z',
        'floor 0,1', 'floor 1,2', 'floor 2,2',
      ].sort(),
    );
  });

  test('blocks stand BLOCK_HEIGHT tall on a floor at Y = 0', () => {
    const { floor, block } = allChunks(['#.'])[0]!;
    expect(new Set(quadsOf(floor).flatMap((q) => q.ys))).toEqual(new Set([0]));
    expect(new Set(quadsOf(block).flatMap((q) => q.ys))).toEqual(new Set([0, BLOCK_HEIGHT]));
  });

  test('each chunk holds the cells of its TERRAIN_CHUNK × TERRAIN_CHUNK square, and its faces still see across the border', () => {
    const width = TERRAIN_CHUNK + 2;
    const rows = Array.from({ length: width }, (_, i) => (i === TERRAIN_CHUNK - 1 ? '#' : '.'));
    const [first, second] = allChunks(rows);
    expect(quadsOf(first!.floor).length).toBe(TERRAIN_CHUNK - 1);
    expect(quadsOf(second!.floor).length).toBe(2);
    expect(quadsOf(first!.block).map(label).sort()).toEqual(
      [`top ${TERRAIN_CHUNK - 1},0`, `face ${TERRAIN_CHUNK - 1},0 -x`, `face ${TERRAIN_CHUNK - 1},0 +x`, `face ${TERRAIN_CHUNK - 1},0 -z`, `face ${TERRAIN_CHUNK - 1},0 +z`].sort(),
    );
  });

  const world = fc
    .record({ width: fc.integer({ min: 1, max: TERRAIN_CHUNK + 6 }), depth: fc.integer({ min: 1, max: 6 }) })
    .chain(({ width, depth }) =>
      fc.array(fc.array(fc.constantFrom('.', '#', '?'), { minLength: depth, maxLength: depth }).map((r) => r.join('')), {
        minLength: width,
        maxLength: width,
      }),
    );

  test.prop([world])('T41.2 every terrain vertex X/Z is an exact integer, and no face lies between two drawn blocks', (rows) => {
    const { cellAt, width, depth } = terrain(rows);
    const isBlock = (i: number, j: number) => (cellAt({ i, j } as Cell)?.height ?? 0) >= 1;
    const chunks = allChunks(rows);
    for (const g of [...chunks.flatMap(({ floor, block }) => [floor, block]), voidFrameGeometry(width, depth)]) {
      for (const q of quadsOf(g)) for (const v of [...q.xs, ...q.zs]) expect(Number.isInteger(v)).toBe(true);
    }
    for (const q of chunks.flatMap(({ block }) => quadsOf(block))) {
      const [nx, , nz] = q.normal;
      if (nx === 0 && nz === 0) continue;
      const x0 = Math.min(...q.xs);
      const z0 = Math.min(...q.zs);
      // The cells on the two sides of the face.
      const [a, b] = nx !== 0 ? [[x0 - 1, z0], [x0, z0]] : [[x0, z0 - 1], [x0, z0]];
      expect(isBlock(a![0]!, a![1]!) && isBlock(b![0]!, b![1]!)).toBe(false);
    }
  });

  test('the void frame is a flat ring at BLOCK_HEIGHT, VOID_FRAME cells wide, touching the map on every side', () => {
    const quads = quadsOf(voidFrameGeometry(5, 3));
    expect(new Set(quads.flatMap((q) => q.ys))).toEqual(new Set([BLOCK_HEIGHT]));
    for (const q of quads) expect(q.normal).toEqual([0, 1, 0]);
    const area = quads.reduce((sum, q) => sum + (Math.max(...q.xs) - Math.min(...q.xs)) * (Math.max(...q.zs) - Math.min(...q.zs)), 0);
    expect(area).toBe((5 + 2 * VOID_FRAME) * (3 + 2 * VOID_FRAME) - 5 * 3);
    // Every frame quad lies inside the frame's outer edge and outside the map.
    for (const q of quads) {
      expect(Math.min(...q.xs, ...q.zs)).toBeGreaterThanOrEqual(-VOID_FRAME);
      expect(Math.max(...q.xs)).toBeLessThanOrEqual(5 + VOID_FRAME);
      expect(Math.max(...q.zs)).toBeLessThanOrEqual(3 + VOID_FRAME);
      const outside = Math.max(...q.xs) <= 0 || Math.min(...q.xs) >= 5 || Math.max(...q.zs) <= 0 || Math.min(...q.zs) >= 3;
      expect(outside).toBe(true);
    }
  });
});

test('a moving block is a block top at its top and a side face toward every neighbour, BLOCK_HEIGHT down from it, whatever is next to it ([48])', () => {
  const blocks = [{ i: 2, j: 5, top: 0.25 }, { i: 3, j: 5, top: BLOCK_HEIGHT }];
  const quads = quadsOf(movingBlockGeometry(blocks));
  expect(quads.map(label).sort()).toEqual(
    ['top 2,5', 'face 2,5 -x', 'face 2,5 +x', 'face 2,5 -z', 'face 2,5 +z', 'top 3,5', 'face 3,5 -x', 'face 3,5 +x', 'face 3,5 -z', 'face 3,5 +z'].sort(),
  );
  for (const { i, top } of blocks) {
    const own = quads.filter((q) => label(q).includes(` ${i},5`));
    expect(new Set(own.flatMap((q) => q.ys)), `block ${i}`).toEqual(new Set([top - BLOCK_HEIGHT, top]));
    expect(own.filter((q) => q.normal[1] === 1).flatMap((q) => q.ys), `block ${i}: top`).toEqual([top, top, top, top]);
  }
  expect(movingBlockGeometry([]).indices.length).toBe(0);
});

test('Terrain memory reads as terrain: an explored cell as remembered, visible or not, and unexplored and off-map as nothing', () => {
  const cellAt = terrainAccessor(rendererViewOf(['.#', ':=', '??']));
  expect([cell(0, 0), cell(0, 1), cell(1, 0), cell(1, 1)].map(cellAt)).toEqual([{ height: 0 }, { height: 1 }, { height: 0 }, { height: 1 }]);
  for (const [i, j] of [[2, 0], [2, 1], [-1, 0], [3, 0], [0, -1], [0, 2]] as const) expect(cellAt(cell(i, j))).toBeNull();
});

test('every terrain triangle winds the same way around its normal, whatever way the quad faces', () => {
  const { cellAt, width, depth } = terrain(['?.#', '#..', '.#?']);
  const chunk = chunkGeometry(cellAt, width, depth, 0, 0);
  const signs = new Set<number>();
  for (const g of [chunk.floor, chunk.block, voidFrameGeometry(width, depth), movingBlockGeometry([{ i: 1, j: 1, top: 0.5 }])]) {
    for (let t = 0; t < g.indices.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => {
        const v = g.indices[t + k]! * 3;
        return [g.positions[v]!, g.positions[v + 1]!, g.positions[v + 2]!];
      }) as [number[], number[], number[]];
      const n = [0, 1, 2].map((axis) => g.normals[g.indices[t]! * 3 + axis]!);
      const u = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
      const w = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
      const cross = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!];
      signs.add(Math.sign(cross[0]! * n[0]! + cross[1]! * n[1]! + cross[2]! * n[2]!));
    }
  }
  // One sign for all: Chromium (T41.8) shows it is Babylon's front face.
  expect(signs.size).toBe(1);
  expect(signs.has(0)).toBe(false);
});

describe('dirty chunks', () => {
  // 3 × 3 chunks, the far ones partial.
  const size = 2 * TERRAIN_CHUNK + 5;
  const before = rendererViewOf(uniformRows(size, size, ':'));
  /** `before` with Cell (i, j) changed in Terrain memory: its height, or whether it is explored. */
  const changed = (i: number, j: number, field: 'heights' | 'explored') => {
    const memory = { heights: before.memory.heights.slice(), explored: before.memory.explored.slice() };
    memory[field][i * size + j] = 1 - memory[field][i * size + j]!;
    return { ...before, memory };
  };
  const sorted = (chunks: readonly { cx: number; cz: number }[]) => chunks.map(({ cx, cz }) => `${cx},${cz}`).sort();

  test('T41.3 a cell inside a chunk dirties only that chunk; one on a border also the chunk across it, two at a corner', () => {
    const [last, inner] = [TERRAIN_CHUNK - 1, TERRAIN_CHUNK + 10];
    expect(sorted(dirtyChunks(before, changed(inner, inner, 'heights')))).toEqual(['1,1']);
    expect(sorted(dirtyChunks(before, changed(TERRAIN_CHUNK, inner, 'explored')))).toEqual(['0,1', '1,1']);
    expect(sorted(dirtyChunks(before, changed(inner, last, 'heights')))).toEqual(['1,0', '1,1']);
    expect(sorted(dirtyChunks(before, changed(last, TERRAIN_CHUNK, 'explored')))).toEqual(['0,1', '1,1', '0,0'].sort());
    expect(sorted(dirtyChunks(before, changed(0, 0, 'heights')))).toEqual(['0,0']); // the map edge has no chunk beyond
  });

  test.prop([fc.integer({ min: 0, max: size - 1 }), fc.integer({ min: 0, max: size - 1 }), fc.constantFrom('heights' as const, 'explored' as const)])(
    'T41.3 changing a cell in Terrain memory dirties exactly the chunks holding it or a neighbour its faces look toward',
    (i, j, field) => {
      const chunkOf = (x: number, z: number) => `${Math.floor(x / TERRAIN_CHUNK)},${Math.floor(z / TERRAIN_CHUNK)}`;
      const near = [[i, j], [i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]].filter(([x, z]) => x! >= 0 && z! >= 0 && x! < size && z! < size);
      expect(sorted(dirtyChunks(before, changed(i, j, field)))).toEqual([...new Set(near.map(([x, z]) => chunkOf(x!, z!)))].sort());
    },
  );

  test('the chunks around changed cells: the same rule, for any cells', () => {
    const [last, inner] = [TERRAIN_CHUNK - 1, TERRAIN_CHUNK + 10];
    expect(sorted(chunksAround([inner * size + inner, last * size + TERRAIN_CHUNK], size, size))).toEqual(['0,0', '0,1', '1,1']);
    expect(chunksAround([], size, size)).toEqual([]);
  });

  test('a view with the same Terrain memory dirties nothing, whatever it sees', () => {
    const seeingAll = { ...before, visible: before.visible.slice().fill(1) };
    expect(dirtyChunks(before, seeingAll)).toEqual([]);
  });
});

test('the chunks over a ground box: those it reaches, clipped to the map', () => {
  const [width, depth] = [2 * TERRAIN_CHUNK + 5, TERRAIN_CHUNK + 1]; // 3 × 2 chunks
  const sorted = (chunks: readonly { cx: number; cz: number }[]) => chunks.map(({ cx, cz }) => `${cx},${cz}`).sort();
  const T = TERRAIN_CHUNK;
  expect(sorted(chunksOver({ x0: 1, x1: 2, z0: 1, z1: 2 }, width, depth))).toEqual(['0,0']);
  expect(sorted(chunksOver({ x0: T - 1, x1: T + 1, z0: T - 1, z1: T + 1 }, width, depth))).toEqual(['0,0', '0,1', '1,0', '1,1']);
  expect(sorted(chunksOver({ x0: -100, x1: 1e6, z0: -100, z1: 1 }, width, depth))).toEqual(['0,0', '1,0', '2,0']);
  expect(chunksOver({ x0: -10, x1: -1, z0: 0, z1: 5 }, width, depth)).toEqual([]);
  expect(chunksOver({ x0: 0, x1: 5, z0: depth + 1, z1: depth + 9 }, width, depth)).toEqual([]);
});
