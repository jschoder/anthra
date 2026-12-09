import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { MAX_TIMEOUT_S, runBatch } from './batch';
import { drawSeed, loadBatchConfig, loadMatchConfig } from './config';
import type { RecorderFactory } from './recorder';
import { type Replay, replayMatch } from './replay';
import { type Registries, messageOf, runMatch } from './run';

/** The git commit this bundle was built from, baked in by `cliBundle`. */
declare const __BUILD_ID__: string;

const USAGE = `usage:
  run <match.json> [--seed <uint32>] [--max-ticks <n>] [--out <dir>] [--recorder <RecorderId>]
  replay <replay.json> [--recorder <RecorderId>]
  batch <match.json> --games <n> [--seed <uint32 base>] [--concurrency <k>] [--timeout <s>] [--recorder <RecorderId>] [--out <dir>]`;

/**
 * The headless CLI's main. The shipped bin passes the game registries; the test entry passes
 * fixture registries. Returns the exit code: non-zero on any error.
 */
export async function runCli(argv: readonly string[], registries: Registries): Promise<number> {
  const [command, ...args] = argv;
  try {
    if (command === 'run') return await run(args, registries);
    if (command === 'replay') return await replay(args, registries);
    if (command === 'batch') return await batch(args, registries);
    console.error(USAGE);
  } catch (error) {
    console.error(`${command}: ${messageOf(error)}`);
  }
  return 1;
}

async function run(args: string[], registries: Registries): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      seed: { type: 'string' },
      'max-ticks': { type: 'string' },
      out: { type: 'string', default: '.' },
      recorder: { type: 'string' },
    },
  });
  const matchPath = onePath(positionals);
  const recorder = recorderFactory(registries, values.recorder);
  const config = loadMatchConfig(readJson(matchPath), {
    seed: values.seed === undefined ? undefined : flagInteger(values.seed, '--seed', 0xffff_ffff),
    maxTicks: values['max-ticks'] === undefined ? undefined : flagInteger(values['max-ticks'], '--max-ticks'),
  });
  const level = readJson(resolve(dirname(matchPath), config.level));
  mkdirSync(values.out, { recursive: true });
  const result = await runMatch(registries, { config, level, buildId: __BUILD_ID__, recorder: recorder?.(values.out) });
  const out = join(values.out, 'replay.json');
  writeFileSync(out, JSON.stringify(result));
  if (result.end.reason !== 'error') return 0;
  const { tick, factionId, message } = result.end;
  // No faction: a SimCore, end predicate or Recorder error, whose message says which.
  const who = factionId === undefined ? '' : `faction ${factionId}'s AI `;
  console.error(`run: ${who}failed at tick ${tick}: ${message}. Partial Replay written to ${out}`);
  return 1;
}

/** A Recorder, given one, writes into the Replay's directory. */
async function replay(args: string[], registries: Registries): Promise<number> {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { recorder: { type: 'string' } } });
  const path = onePath(positionals);
  const recorder = recorderFactory(registries, values.recorder);
  await replayMatch(readJson(path) as Replay, registries.unitTypes, __BUILD_ID__, recorder?.(dirname(path)));
  return 0;
}

/** Exits non-zero unless every game is `ok`. */
async function batch(args: string[], registries: Registries): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      games: { type: 'string' },
      seed: { type: 'string' },
      concurrency: { type: 'string' },
      timeout: { type: 'string' },
      recorder: { type: 'string' },
      out: { type: 'string', default: '.' },
    },
  });
  const matchPath = onePath(positionals);
  if (values.games === undefined) throw new Error(`--games: required\n${USAGE}`);
  const config = loadBatchConfig(readJson(matchPath));
  recorderFactory(registries, values.recorder); // only to check the id: each game makes its own Recorder
  const { results } = await runBatch({
    matchPath,
    config,
    games: flagInteger(values.games, '--games'),
    baseSeed: values.seed === undefined ? drawSeed() : flagInteger(values.seed, '--seed', 0xffff_ffff),
    concurrency:
      values.concurrency === undefined ? availableParallelism() : flagInteger(values.concurrency, '--concurrency', Number.MAX_SAFE_INTEGER, 1),
    timeout: values.timeout === undefined ? undefined : flagInteger(values.timeout, '--timeout', MAX_TIMEOUT_S, 1),
    recorder: values.recorder,
    out: values.out,
    buildId: __BUILD_ID__,
  });
  for (const { index, seed, status } of results) {
    if (status !== 'ok' && status !== 'skipped') console.error(`batch: game ${index} (seed ${seed}): ${status}`);
  }
  return results.every((r) => r.status === 'ok') ? 0 : 1;
}

/** The factory for `--recorder <id>`, if given. An unknown id is a load error. */
function recorderFactory(registries: Registries, id: string | undefined): RecorderFactory | undefined {
  if (id === undefined) return undefined;
  const factory = Object.hasOwn(registries.recorders, id) ? registries.recorders[id] : undefined;
  if (!factory) throw new Error(`--recorder: unknown RecorderId ${JSON.stringify(id)}`);
  return factory;
}

function onePath(positionals: string[]): string {
  if (positionals.length !== 1) throw new Error(`expected one file\n${USAGE}`);
  return positionals[0]!;
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function flagInteger(text: string, flag: string, max = Number.MAX_SAFE_INTEGER, min = 0): number {
  const value = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(value) || value > max || value < min) {
    throw new Error(`${flag}: expected an integer in ${min}..${max}, got ${JSON.stringify(text)}`);
  }
  return value;
}
