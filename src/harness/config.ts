import type { AiBinding, FactionConfig } from '../sim/config';

/** A Match config for a headless run: every player faction bound to an AI, `seed` and `maxTicks` set. */
export interface HeadlessConfig {
  /** The Level file path, as written in the config. */
  readonly level: string;
  readonly seed: number;
  readonly maxTicks: number;
  readonly factions: readonly (FactionConfig & { readonly player: AiBinding })[];
}

/** Command-line values, which override the config file's. */
export interface ConfigFlags {
  readonly seed?: number;
  readonly maxTicks?: number;
}

/**
 * Loads a parsed Match config JSON for a headless run. Strict: throws on any malformation, on a
 * `human` Player and on a missing `maxTicks`. A missing seed is drawn, so the Replay can record it.
 */
export function loadMatchConfig(json: unknown, flags: ConfigFlags): HeadlessConfig {
  const raw = object(json, 'config', ['level', 'factions'], ['seed', 'maxTicks']);
  if (typeof raw.level !== 'string') fail('config.level', 'a Level file path', raw.level);
  const seed = raw.seed === undefined ? undefined : integer(raw.seed, 'config.seed', 0xffff_ffff);
  const maxTicks = raw.maxTicks === undefined ? undefined : integer(raw.maxTicks, 'config.maxTicks');
  if (!Array.isArray(raw.factions)) fail('config.factions', 'an array', raw.factions);
  return {
    level: raw.level,
    seed: flags.seed ?? seed ?? drawSeed(),
    maxTicks: flags.maxTicks ?? maxTicks ?? fail('config.maxTicks', 'a Tick count (or --max-ticks) in a headless run', undefined),
    factions: raw.factions.map((f: unknown, k) => {
      const path = `config.factions[${k}]`;
      const faction = object(f, path, ['id', 'player'], ['colour']);
      const loaded = { id: integer(faction.id, `${path}.id`), player: aiBinding(faction.player, `${path}.player`) };
      if (faction.colour === undefined) return loaded;
      // Renderer-only: kept for the Replay, never read headless.
      if (typeof faction.colour !== 'string') fail(`${path}.colour`, 'a colour string', faction.colour);
      return { ...loaded, colour: faction.colour };
    }),
  };
}

/** A Match config for a Batch, which sets each game's seed itself. */
export type BatchConfig = Omit<HeadlessConfig, 'seed'>;

/** Loads a Match config as `loadMatchConfig` does, for a Batch: a config that sets `seed` is a load error ([32]). */
export function loadBatchConfig(json: unknown): BatchConfig {
  const { seed: _, ...config } = loadMatchConfig(json, { seed: 0 }); // the flag only spares a draw
  const { seed } = json as { seed?: unknown };
  if (seed !== undefined) fail('config.seed', "no seed (a batch sets each game's seed from --seed)", seed);
  return config;
}

/** A uint32 seed from crypto, for a run or batch that is given none. */
export function drawSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}

function aiBinding(json: unknown, path: string): AiBinding {
  if (json === 'human') fail(path, "an AI Player binding (a headless run has no 'human' Player)", json);
  const raw = object(json, path, ['ai'], ['params', 'decisionInterval']);
  if (typeof raw.ai !== 'string') fail(`${path}.ai`, 'an AiPlayerId', raw.ai);
  const binding: AiBinding = { ai: raw.ai, params: raw.params };
  if (raw.decisionInterval === undefined) return binding;
  const decisionInterval = integer(raw.decisionInterval, `${path}.decisionInterval`);
  if (decisionInterval < 1) fail(`${path}.decisionInterval`, 'at least 1', decisionInterval);
  return { ...binding, decisionInterval };
}

function fail(path: string, expected: string, value: unknown): never {
  throw new Error(`${path}: expected ${expected}, got ${JSON.stringify(value)}`);
}

/** A plain object holding every `required` key and no keys but those and `optional`. */
function object(value: unknown, path: string, required: string[], optional: string[]): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(path, 'an object', value);
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!required.includes(key) && !optional.includes(key)) fail(`${path}.${key}`, 'no such field', record[key]);
  }
  for (const key of required) if (!(key in record)) fail(`${path}.${key}`, 'a value', undefined);
  return record;
}

function integer(value: unknown, path: string, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > max) {
    fail(path, `an integer in 0..${max}`, value);
  }
  return value;
}
