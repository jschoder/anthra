import { type CellData, type Grid, height } from './grid';

/** Per-side Grid size bound ([13]): keeps every sub-unit product exact. */
export const MAX_GRID_SIDE = 4096;

export interface Level {
  readonly grid: Grid;
  /** Player factions are 1..playerFactions; faction 0 is Neutral. */
  readonly playerFactions: number;
}

/** Loads a parsed Level JSON value. Strict: throws on any malformation, never coerces. */
export function loadLevel(json: unknown): Level {
  const raw = object(json, 'level', ['width', 'depth', 'cells', 'playerFactions']);
  const width = integer(raw.width, 'level.width', 1, MAX_GRID_SIDE);
  const depth = integer(raw.depth, 'level.depth', 1, MAX_GRID_SIDE);
  const cells = array(raw.cells, 'level.cells', width).map((row, i) =>
    array(row, `level.cells[${i}]`, depth).map((c, j) => loadCell(c, `level.cells[${i}][${j}]`)),
  );
  const playerFactions = integer(raw.playerFactions, 'level.playerFactions', 0, Number.MAX_SAFE_INTEGER);
  return { grid: { width, depth, cells }, playerFactions };
}

function loadCell(json: unknown, path: string): CellData {
  const raw = object(json, path, ['height']);
  return { height: height(integer(raw.height, `${path}.height`, 0, Number.MAX_SAFE_INTEGER)) };
}

function fail(path: string, expected: string, value: unknown): never {
  throw new Error(`${path}: expected ${expected}, got ${JSON.stringify(value)}`);
}

/** A plain object holding exactly `keys`. */
function object(value: unknown, path: string, keys: string[]): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(path, 'an object', value);
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!keys.includes(key)) fail(`${path}.${key}`, 'no such field', record[key]);
  }
  for (const key of keys) {
    if (!(key in record)) fail(`${path}.${key}`, 'a value', undefined);
  }
  return record;
}

function array(value: unknown, path: string, length: number): unknown[] {
  if (!Array.isArray(value)) fail(path, 'an array', value);
  if (value.length !== length) fail(path, `an array of length ${length}`, `length ${value.length}`);
  return value;
}

function integer(value: unknown, path: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
    fail(path, `an integer in ${min}..${max}`, value);
  }
  return value;
}
