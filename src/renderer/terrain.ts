import { type Cell, cell } from '../sim/coords';
import { type CellData, height, onMap } from '../sim/grid';
import type { RendererView } from './rendererView';
import type { GroundRect } from './sun';

/** Drawn height of a block (every Blocking cell), and of the void plane around the map. */
export const BLOCK_HEIGHT = 1;
/** Side of a terrain chunk mesh, in Cells. */
export const TERRAIN_CHUNK = 64;
/** Width of the void plane drawn around the map, in Cells: enough to hide what a block-high edge would. */
export const VOID_FRAME = 2;

/** Terrain as the Renderer may read it. `null` (unexplored or off-map) draws nothing. */
export type TerrainAccessor = (c: Cell) => CellData | null;

/** A view's Terrain memory as terrain ([41]): an explored cell as remembered; unexplored and off-map cells are null. */
export function terrainAccessor({ bounds, memory }: Pick<RendererView, 'bounds' | 'memory'>): TerrainAccessor {
  return (c) => {
    const k = c.i * bounds.depth + c.j;
    return onMap(bounds, c) && memory.explored[k] === 1 ? { height: height(memory.heights[k]!) } : null;
  };
}

/**
 * Calls `onChange(k)` for each index where `a` and `b` (same length) differ, comparing 4 bytes at a
 * time ([47]). Both must start at a multiple of 4 in their buffer, as a view's fresh arrays do.
 */
export function forEachChange(a: Uint8Array, b: Uint8Array, onChange: (k: number) => void): void {
  const words = a.length >> 2;
  const wa = new Uint32Array(a.buffer, a.byteOffset, words);
  const wb = new Uint32Array(b.buffer, b.byteOffset, words);
  for (let w = 0; w < words; w++) {
    if (wa[w] === wb[w]) continue;
    for (let k = w << 2; k < (w + 1) << 2; k++) if (a[k] !== b[k]) onChange(k);
  }
  for (let k = words << 2; k < a.length; k++) if (a[k] !== b[k]) onChange(k);
}

/** A terrain chunk: Cells cx · TERRAIN_CHUNK … and cz · TERRAIN_CHUNK … on each axis. */
export interface ChunkIndex {
  readonly cx: number;
  readonly cz: number;
}

/**
 * The chunks to rebuild for `next` after `prev`, a view of the same map ([41], [47]): each one holding
 * a cell whose Terrain memory changed, and, for a cell on a chunk border, the chunk across it, whose
 * block faces look at that cell.
 */
export function dirtyChunks(prev: Pick<RendererView, 'memory'>, next: Pick<RendererView, 'bounds' | 'memory'>): ChunkIndex[] {
  const changed: number[] = [];
  const onChange = (k: number) => changed.push(k);
  forEachChange(prev.memory.heights, next.memory.heights, onChange);
  forEachChange(prev.memory.explored, next.memory.explored, onChange);
  return chunksAround(changed, next.bounds.width, next.bounds.depth);
}

/**
 * The chunks to rebuild when cells `ks` (index `i * depth + j`) of a `width` × `depth` map change: each one
 * holding such a cell, and, for a cell on a chunk border, the chunk across it, whose block faces look at that cell.
 */
export function chunksAround(ks: Iterable<number>, width: number, depth: number): ChunkIndex[] {
  const [nx, nz] = [Math.ceil(width / TERRAIN_CHUNK), Math.ceil(depth / TERRAIN_CHUNK)];
  const dirty = new Map<number, ChunkIndex>();
  const mark = (cx: number, cz: number) => {
    if (cx >= 0 && cz >= 0 && cx < nx && cz < nz && !dirty.has(cx * nz + cz)) dirty.set(cx * nz + cz, { cx, cz });
  };
  for (const k of ks) {
    const i = Math.floor(k / depth);
    const j = k - i * depth;
    const cx = Math.floor(i / TERRAIN_CHUNK);
    const cz = Math.floor(j / TERRAIN_CHUNK);
    mark(cx, cz);
    if (i % TERRAIN_CHUNK === 0) mark(cx - 1, cz);
    if (i % TERRAIN_CHUNK === TERRAIN_CHUNK - 1) mark(cx + 1, cz);
    if (j % TERRAIN_CHUNK === 0) mark(cx, cz - 1);
    if (j % TERRAIN_CHUNK === TERRAIN_CHUNK - 1) mark(cx, cz + 1);
  }
  return [...dirty.values()];
}

/** The chunks holding a cell of the `width` × `depth` map that `rect` reaches. */
export function chunksOver(rect: GroundRect, width: number, depth: number): ChunkIndex[] {
  /** The chunks along one axis whose cells lo..hi reach, if any do. */
  const span = (lo: number, hi: number, size: number) => {
    const [first, last] = [Math.max(0, Math.floor(lo)), Math.min(size - 1, Math.floor(hi))];
    return first > last ? [0, -1] : [Math.floor(first / TERRAIN_CHUNK), Math.floor(last / TERRAIN_CHUNK)];
  };
  const [cx0, cx1] = span(rect.x0, rect.x1, width);
  const [cz0, cz1] = span(rect.z0, rect.z1, depth);
  const chunks: ChunkIndex[] = [];
  for (let cx = cx0!; cx <= cx1!; cx++) for (let cz = cz0!; cz <= cz1!; cz++) chunks.push({ cx, cz });
  return chunks;
}

/** Quads as vertex data: 4 vertices and 6 indices per quad, flat normals. */
export interface QuadGeometry {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint32Array;
}

/** One chunk's terrain: floor quads and block quads, drawn with different materials. */
export interface ChunkGeometry {
  readonly floor: QuadGeometry;
  readonly block: QuadGeometry;
}

type Vec3 = readonly [number, number, number];

function createQuadBuilder() {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  return {
    /** Corners a, b, c, d in order around the quad; `n` is its outward normal. */
    add(a: Vec3, b: Vec3, c: Vec3, d: Vec3, n: Vec3): void {
      const base = positions.length / 3;
      positions.push(...a, ...b, ...c, ...d);
      for (let k = 0; k < 4; k++) normals.push(...n);
      // Babylon's front faces wind so that (b − a) × (c − a) points against the normal.
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const along = (u[1]! * w[2]! - u[2]! * w[1]!) * n[0] + (u[2]! * w[0]! - u[0]! * w[2]!) * n[1] + (u[0]! * w[1]! - u[1]! * w[0]!) * n[2];
      if (along < 0) indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      else indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
    },
    build(): QuadGeometry {
      return { positions: new Float32Array(positions), normals: new Float32Array(normals), indices: new Uint32Array(indices) };
    },
  };
}

const isBlock = (c: CellData | null) => c !== null && c.height >= 1;

/**
 * Chunk (cx, cz)'s terrain: a floor quad on each non-Blocking cell `cellAt` knows, and on each
 * Blocking cell a block top plus a side face toward every neighbour that has no block drawn.
 */
export function chunkGeometry(
  cellAt: TerrainAccessor,
  width: number,
  depth: number,
  cx: number,
  cz: number,
): ChunkGeometry {
  const floor = createQuadBuilder();
  const block = createQuadBuilder();
  const h = BLOCK_HEIGHT;
  const i1 = Math.min((cx + 1) * TERRAIN_CHUNK, width);
  const j1 = Math.min((cz + 1) * TERRAIN_CHUNK, depth);
  for (let i = cx * TERRAIN_CHUNK; i < i1; i++) {
    for (let j = cz * TERRAIN_CHUNK; j < j1; j++) {
      const here = cellAt(cell(i, j));
      if (here === null) continue;
      if (!isBlock(here)) {
        floor.add([i, 0, j], [i + 1, 0, j], [i + 1, 0, j + 1], [i, 0, j + 1], [0, 1, 0]);
        continue;
      }
      block.add([i, h, j], [i + 1, h, j], [i + 1, h, j + 1], [i, h, j + 1], [0, 1, 0]);
      if (!isBlock(cellAt(cell(i - 1, j)))) block.add([i, 0, j], [i, 0, j + 1], [i, h, j + 1], [i, h, j], [-1, 0, 0]);
      if (!isBlock(cellAt(cell(i + 1, j)))) block.add([i + 1, 0, j], [i + 1, 0, j + 1], [i + 1, h, j + 1], [i + 1, h, j], [1, 0, 0]);
      if (!isBlock(cellAt(cell(i, j - 1)))) block.add([i, 0, j], [i + 1, 0, j], [i + 1, h, j], [i, h, j], [0, 0, -1]);
      if (!isBlock(cellAt(cell(i, j + 1)))) block.add([i, 0, j + 1], [i + 1, 0, j + 1], [i + 1, h, j + 1], [i, h, j + 1], [0, 0, 1]);
    }
  }
  return { floor: floor.build(), block: block.build() };
}

/**
 * Blocks rising or sinking ([48]), each drawn on its own: a block top at `top` over Cell (i, j), and a side face
 * toward every neighbour, from `top − BLOCK_HEIGHT` up. Below Y = 0 the terrain shader discards them. Where a
 * neighbour has a block, its own face toward the moving cell lies on the same plane, facing the other way.
 */
export function movingBlockGeometry(blocks: Iterable<{ readonly i: number; readonly j: number; readonly top: number }>): QuadGeometry {
  const block = createQuadBuilder();
  for (const { i, j, top: h } of blocks) {
    const b = h - BLOCK_HEIGHT;
    block.add([i, h, j], [i + 1, h, j], [i + 1, h, j + 1], [i, h, j + 1], [0, 1, 0]);
    block.add([i, b, j], [i, b, j + 1], [i, h, j + 1], [i, h, j], [-1, 0, 0]);
    block.add([i + 1, b, j], [i + 1, b, j + 1], [i + 1, h, j + 1], [i + 1, h, j], [1, 0, 0]);
    block.add([i, b, j], [i + 1, b, j], [i + 1, h, j], [i, h, j], [0, 0, -1]);
    block.add([i, b, j + 1], [i + 1, b, j + 1], [i + 1, h, j + 1], [i, h, j + 1], [0, 0, 1]);
  }
  return block.build();
}

/** The void around the map: a flat ring at BLOCK_HEIGHT, VOID_FRAME cells wide. */
export function voidFrameGeometry(width: number, depth: number): QuadGeometry {
  const frame = createQuadBuilder();
  const h = BLOCK_HEIGHT;
  const flat = (x0: number, z0: number, x1: number, z1: number) =>
    frame.add([x0, h, z0], [x1, h, z0], [x1, h, z1], [x0, h, z1], [0, 1, 0]);
  flat(-VOID_FRAME, -VOID_FRAME, width + VOID_FRAME, 0); // −Z side, corners included
  flat(-VOID_FRAME, depth, width + VOID_FRAME, depth + VOID_FRAME); // +Z side, corners included
  flat(-VOID_FRAME, 0, 0, depth); // −X side
  flat(width, 0, width + VOID_FRAME, depth); // +X side
  return frame.build();
}
