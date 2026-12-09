import type { RendererView } from '../../src/renderer/rendererView';
import type { Flag } from '../../src/sim/flags';
import type { ObservableUnit } from '../../src/sim/view';

/** Per character: [explored, visible, height]. */
const CELLS: Record<string, readonly [number, number, number]> = {
  '.': [1, 1, 0], // visible floor
  '#': [1, 1, 1], // visible block
  ':': [1, 0, 0], // remembered floor
  '=': [1, 0, 1], // remembered block
  '?': [0, 0, 0], // unexplored
};

/**
 * A Renderer view from grid strings (string k is X = k, character m is Z = m): `.` visible floor,
 * `#` visible block, `:` remembered floor, `=` remembered block, `?` unexplored. It shows `units` and `flags`.
 */
export function rendererViewOf(rows: readonly string[], units: readonly ObservableUnit[] = [], flags: readonly Flag[] = []): RendererView {
  const width = rows.length;
  const depth = rows[0]?.length ?? 0;
  const heights = new Uint8Array(width * depth);
  const explored = new Uint8Array(width * depth);
  const visible = new Uint8Array(width * depth);
  rows.forEach((row, i) => {
    if (row.length !== depth) throw new Error(`rendererViewOf: row ${i} is ${row.length} long, expected ${depth}`);
    [...row].forEach((ch, j) => {
      const cell = CELLS[ch];
      if (!cell) throw new Error(`rendererViewOf: unknown cell character ${JSON.stringify(ch)}`);
      [explored[i * depth + j], visible[i * depth + j], heights[i * depth + j]] = cell;
    });
  });
  return { bounds: { width, depth }, memory: { heights, explored }, visible, units, deaths: [], flags };
}

/** `rows` (see `rendererViewOf`) with every cell the same character. */
export const uniformRows = (width: number, depth: number, ch: string): string[] => Array.from({ length: width }, () => ch.repeat(depth));
