import type { FactionId } from './config';
import { type Position, position } from './coords';
import { BASELINE_TECH } from './faction';
import { type CellData, type Grid, MAX_HEIGHT, height } from './grid';
import { HEADING_STEPS, type Heading } from './unit';

/** Per-side Grid size bound ([13]): keeps every sub-unit product exact. */
export const MAX_GRID_SIDE = 4096;

/** A starting unit ([46]). Whether its type exists and it fits is checked by `createMatch`, which holds the registry. */
export interface UnitPlacement {
  readonly typeId: string;
  readonly factionId: FactionId;
  readonly position: Position;
  readonly heading: Heading;
}

/**
 * A faction's Tech state and Doctrine at Tick 0, applied before units are placed ([46]). `doctrine` maps UnitTypeIds
 * to their Doctrine; types it leaves out start at their default. `createMatch` checks the Doctrine against the
 * registry's shapes, and that the Tech state is plain data.
 */
export interface StartingState {
  readonly tech: unknown;
  readonly doctrine: unknown;
}

/** The Doctrine a Level gives a faction that sets none: no type's, so every type starts at its default. */
const NO_DOCTRINE = Object.freeze({});

export interface Level {
  readonly grid: Grid;
  /** Player factions are 1..playerFactions; faction 0 is Neutral. */
  readonly playerFactions: number;
  /** Entry k is faction k, 0..playerFactions; a faction or field the JSON leaves out is baseline. */
  readonly startingState: readonly StartingState[];
  /** In file order: the k-th entry gets UnitId k. */
  readonly units: readonly UnitPlacement[];
}

/** Loads a parsed Level JSON value. Strict: throws on any malformation, never coerces. */
export function loadLevel(json: unknown): Level {
  const raw = object(json, 'level', ['width', 'depth', 'cells', 'playerFactions', 'units'], ['startingState']);
  const width = integer(raw.width, 'level.width', 1, MAX_GRID_SIDE);
  const depth = integer(raw.depth, 'level.depth', 1, MAX_GRID_SIDE);
  const cells = array(raw.cells, 'level.cells', width).map((row, i) =>
    array(row, `level.cells[${i}]`, depth).map((c, j) => loadCell(c, `level.cells[${i}][${j}]`)),
  );
  const playerFactions = integer(raw.playerFactions, 'level.playerFactions', 0, Number.MAX_SAFE_INTEGER);
  return {
    grid: { width, depth, cells },
    playerFactions,
    startingState: loadStartingState(raw.startingState, playerFactions),
    units: array(raw.units, 'level.units').map((u, k) => loadPlacement(u, `level.units[${k}]`, playerFactions)),
  };
}

function loadStartingState(json: unknown, playerFactions: number): StartingState[] {
  const entries: (StartingState | undefined)[] = [];
  (json === undefined ? [] : array(json, 'level.startingState')).forEach((entry, k) => {
    const path = `level.startingState[${k}]`;
    const raw = object(entry, path, ['factionId'], ['tech', 'doctrine']);
    const id = integer(raw.factionId, `${path}.factionId`, 0, playerFactions);
    if (entries[id]) fail(`${path}.factionId`, 'one entry per faction', id);
    entries[id] = {
      tech: 'tech' in raw ? raw.tech : BASELINE_TECH,
      doctrine: 'doctrine' in raw ? raw.doctrine : NO_DOCTRINE,
    };
  });
  return Array.from({ length: playerFactions + 1 }, (_, id) => entries[id] ?? { tech: BASELINE_TECH, doctrine: NO_DOCTRINE });
}

function loadPlacement(json: unknown, path: string, playerFactions: number): UnitPlacement {
  const raw = object(json, path, ['typeId', 'factionId', 'position'], ['heading']);
  if (typeof raw.typeId !== 'string') fail(`${path}.typeId`, 'a string', raw.typeId);
  const factionId = integer(raw.factionId, `${path}.factionId`, 0, playerFactions);
  const p = object(raw.position, `${path}.position`, ['x', 'z']);
  const coordinate = (v: unknown, axis: string) =>
    integer(v, `${path}.position.${axis}`, Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
  return {
    typeId: raw.typeId,
    factionId,
    position: position(coordinate(p.x, 'x'), coordinate(p.z, 'z')),
    heading: 'heading' in raw ? integer(raw.heading, `${path}.heading`, 0, HEADING_STEPS - 1) : 0,
  };
}

function loadCell(json: unknown, path: string): CellData {
  const raw = object(json, path, ['height']);
  return { height: height(integer(raw.height, `${path}.height`, 0, MAX_HEIGHT)) };
}

function fail(path: string, expected: string, value: unknown): never {
  throw new Error(`${path}: expected ${expected}, got ${JSON.stringify(value)}`);
}

/** A plain object holding every `required` key, and no keys beyond those and `optional`. */
function object(value: unknown, path: string, required: string[], optional: string[] = []): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(path, 'an object', value);
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!required.includes(key) && !optional.includes(key)) fail(`${path}.${key}`, 'no such field', record[key]);
  }
  for (const key of required) {
    if (!(key in record)) fail(`${path}.${key}`, 'a value', undefined);
  }
  return record;
}

/** An array, of exactly `length` entries when given. */
function array(value: unknown, path: string, length?: number): unknown[] {
  if (!Array.isArray(value)) fail(path, 'an array', value);
  if (length !== undefined && value.length !== length) fail(path, `an array of length ${length}`, `length ${value.length}`);
  return value;
}

function integer(value: unknown, path: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
    fail(path, `an integer in ${min}..${max}`, value);
  }
  return value;
}
