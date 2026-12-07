import { type Level, loadLevel } from '../../src/sim/level';

const HEIGHTS: Record<string, number> = { '.': 0, '#': 1 };

/**
 * Level JSON from grid strings. String k is X = k and character m is Z = m (same nesting as the
 * JSON `cells` array). `.` = height 0, `#` = height 1. `units` are Level `units` entries.
 */
export function levelJson(rows: string[], playerFactions = 0, units: unknown[] = []) {
  return {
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
    units,
  };
}

/** A Level from grid strings (see `levelJson`), loaded through the real loader. */
export function level(rows: string[], playerFactions = 0, units: unknown[] = []): Level {
  return loadLevel(levelJson(rows, playerFactions, units));
}
