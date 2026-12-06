import { type Level, loadLevel } from '../../src/sim/level';

const HEIGHTS: Record<string, number> = { '.': 0, '#': 1 };

/**
 * A Level from grid strings, loaded through the real loader. String k is X = k and
 * character m is Z = m (same nesting as the JSON `cells` array). `.` = height 0, `#` = height 1.
 */
export function level(rows: string[], playerFactions = 0): Level {
  return loadLevel({
    width: rows.length,
    depth: rows[0]?.length ?? 0,
    cells: rows.map((row) =>
      [...row].map((ch) => {
        const height = HEIGHTS[ch];
        if (height === undefined) throw new Error(`world builder: unknown cell character ${JSON.stringify(ch)}`);
        return { height };
      }),
    ),
    playerFactions,
  });
}
