import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Tick } from '../sim/match';
import type { BatchConfig } from './config';
import type { EndReason, Replay } from './replay';

export const BATCH_FORMAT_VERSION = 1;

/** The largest `--timeout`, in seconds: Node's timers can't wait longer. */
export const MAX_TIMEOUT_S = Math.floor(0x7fff_ffff / 1000);

/**
 * `ok`: exited 0. `error`: non-zero exit, Replay end reason `error`. `timeout`: killed by `--timeout`. `crash`: any
 * other death (signal, OOM, no Replay). `skipped`: never started, because fail-fast stopped scheduling ([32]).
 */
export type GameStatus = 'ok' | 'error' | 'timeout' | 'crash' | 'skipped';

export interface GameResult {
  readonly index: number;
  readonly seed: number;
  /** Absent until the game ends or is skipped. */
  readonly status?: GameStatus;
  /** From the game's Replay, when it wrote one. */
  readonly endReason?: EndReason;
  readonly finalTick?: Tick;
}

/** `<out>/batch.json`, rewritten atomically at the start and after each game ends ([32]). */
export interface BatchManifest {
  readonly formatVersion: number;
  readonly buildId: string;
  readonly baseSeed: number;
  readonly config: BatchConfig;
  /** N, the number of games. */
  readonly games: number;
  /** The per-game wall-clock limit in seconds, when set. */
  readonly timeout?: number;
  /** The `RecorderId` passed to each game, when set. */
  readonly recorder?: string;
  /** One per game, by index, so the manifest doesn't depend on the concurrency. */
  readonly results: readonly GameResult[];
}

export interface BatchOptions extends Omit<BatchManifest, 'formatVersion' | 'results'> {
  /** The Match config file, which each game's `run` reads. */
  readonly matchPath: string;
  /** At most this many games run at once. */
  readonly concurrency: number;
  /** The batch's directory: `batch.json` and one directory per game. */
  readonly out: string;
}

/**
 * Plays game i as `run --seed (baseSeed + i) mod 2^32 --out <out>/<i>` in its own child process, at most `concurrency`
 * at once. Fail fast: after the first game that isn't `ok`, no new game starts, in-flight ones finish and the rest are
 * `skipped`. Returns the manifest as last written.
 */
export async function runBatch(options: BatchOptions): Promise<BatchManifest> {
  const { matchPath: _, concurrency, out, ...fields } = options;
  const { games, baseSeed } = fields;
  const results: GameResult[] = Array.from({ length: games }, (_, index) => ({ index, seed: (baseSeed + index) >>> 0 }));
  const manifest: BatchManifest = { formatVersion: BATCH_FORMAT_VERSION, ...fields, results };
  const path = join(out, 'batch.json');
  const write = () => {
    writeFileSync(`${path}.tmp`, JSON.stringify(manifest));
    renameSync(`${path}.tmp`, path);
  };
  mkdirSync(out, { recursive: true });
  write();

  let next = 0;
  let failed = false;
  const worker = async () => {
    while (!failed && next < games) {
      const index = next++;
      const result = await play(results[index]!, options);
      results[index] = result;
      if (result.status !== 'ok') failed = true;
      write();
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, games) }, worker));
  for (let index = next; index < games; index++) results[index] = { ...results[index]!, status: 'skipped' };
  write();
  return manifest;
}

/** Runs one game in a child process of this same CLI (so with its registries) and returns its result. Never throws. */
async function play({ index, seed }: GameResult, { matchPath, timeout, recorder, out }: BatchOptions): Promise<GameResult> {
  const dir = join(out, String(index));
  const replayPath = join(dir, 'replay.json');
  rmSync(replayPath, { force: true }); // A stale one would make a crash look like an error.
  const args = ['run', matchPath, '--seed', String(seed), '--out', dir, ...(recorder === undefined ? [] : ['--recorder', recorder])];
  const child = spawn(process.execPath, [...process.execArgv, process.argv[1]!, ...args], { stdio: ['ignore', 'ignore', 'inherit'] });
  let timedOut = false;
  const timer = timeout === undefined ? undefined : setTimeout(() => (timedOut = child.kill('SIGKILL')), timeout * 1000);
  // A child that fails to spawn may never emit 'exit', only 'error': a crash.
  const [code, signal] = (await once(child, 'exit').catch(() => [null, null])) as [number | null, NodeJS.Signals | null];
  clearTimeout(timer);
  if (signal !== null) return { index, seed, status: timedOut ? 'timeout' : 'crash' };
  const replay = replayIn(replayPath);
  const status = code === 0 ? 'ok' : replay?.end.reason === 'error' ? 'error' : 'crash';
  return { index, seed, status, ...(replay && { endReason: replay.end, finalTick: replay.finalTick }) };
}

/** The Replay at `path`, unless there is none or it was cut short (say, by a full disk). */
function replayIn(path: string): Replay | undefined {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as Replay;
  } catch {
    return undefined;
  }
}
