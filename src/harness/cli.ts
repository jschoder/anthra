import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { loadMatchConfig } from './config';
import { type Replay, replayMatch } from './replay';
import { type Registries, messageOf, runMatch } from './run';

/** The git commit this bundle was built from, baked in by `cliBundle`. */
declare const __BUILD_ID__: string;

const USAGE = `usage:
  run <match.json> [--seed <uint32>] [--max-ticks <n>] [--out <dir>]
  replay <replay.json>`;

/**
 * The headless CLI's main. The shipped bin passes the game registries; the test entry passes
 * fixture registries. Returns the exit code: non-zero on any error.
 */
export async function runCli(argv: readonly string[], registries: Registries): Promise<number> {
  const [command, ...args] = argv;
  try {
    if (command === 'run') return await run(args, registries);
    if (command === 'replay') return replay(args, registries);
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
    options: { seed: { type: 'string' }, 'max-ticks': { type: 'string' }, out: { type: 'string', default: '.' } },
  });
  const matchPath = onePath(positionals);
  const config = loadMatchConfig(readJson(matchPath), {
    seed: values.seed === undefined ? undefined : flagInteger(values.seed, '--seed', 0xffff_ffff),
    maxTicks: values['max-ticks'] === undefined ? undefined : flagInteger(values['max-ticks'], '--max-ticks'),
  });
  const level = readJson(resolve(dirname(matchPath), config.level));
  const result = await runMatch(registries, { config, level, buildId: __BUILD_ID__ });
  const out = join(values.out, 'replay.json');
  mkdirSync(values.out, { recursive: true });
  writeFileSync(out, JSON.stringify(result));
  if (result.end.reason !== 'error') return 0;
  const { tick, factionId, message } = result.end;
  const who = factionId === undefined ? 'SimCore' : `faction ${factionId}'s AI`;
  console.error(`run: ${who} failed at tick ${tick}: ${message}. Partial Replay written to ${out}`);
  return 1;
}

function replay(args: string[], registries: Registries): number {
  const { positionals } = parseArgs({ args, allowPositionals: true, options: {} });
  replayMatch(readJson(onePath(positionals)) as Replay, registries.unitTypes, __BUILD_ID__);
  return 0;
}

function onePath(positionals: string[]): string {
  if (positionals.length !== 1) throw new Error(`expected one file\n${USAGE}`);
  return positionals[0]!;
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function flagInteger(text: string, flag: string, max = Number.MAX_SAFE_INTEGER): number {
  const value = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(value) || value > max) {
    throw new Error(`${flag}: expected an integer in 0..${max}, got ${JSON.stringify(text)}`);
  }
  return value;
}
