import { type Cell, cell } from '../sim/coords';
import { type CellData, type PackedGrid, onMap, packedCellAt } from '../sim/grid';

/** Drawn height of a block (every Blocking cell), and of the void plane around the map. */
export const BLOCK_HEIGHT = 1;
/** Side of a terrain chunk mesh, in Cells. */
export const TERRAIN_CHUNK = 64;
/** Width of the void plane drawn around the map, in Cells: enough to hide what a block-high edge would. */
export const VOID_FRAME = 2;

/** Terrain as the Renderer may read it. `null` (unexplored or off-map) draws nothing. */
export type TerrainAccessor = (c: Cell) => CellData | null;

/** A view's grid as terrain: every cell on the map is explored (fog arrives with ticket 12), off-map is null. */
export function terrainAccessor(grid: PackedGrid): TerrainAccessor {
  return (c) => (onMap(grid, c) ? packedCellAt(grid, c) : null);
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
