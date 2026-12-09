import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, describe, expect, test } from 'vitest';
import { aiSeed } from '../../src/ai/player';
import type { BatchManifest } from '../../src/harness/batch';
import { HASH_INTERVAL } from '../../src/sim/match';
import { FixtureAiId } from '../fixtures/aiPlayers';
import { FixtureRecorderId } from '../fixtures/recorders';
import { TEST_CLI, cli, matchDir, readJson, readReplay } from './helpers';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true });
});

const idle = (id: number) => ({ id, player: { ai: FixtureAiId.Idle } });

/** A directory with a two-faction Idle `match.json` that sets no seed, plus `overrides`. */
function batchDir(overrides: object = {}): string {
  const dir = matchDir({ level: 'level.json', maxTicks: 5, factions: [idle(1), idle(2)], ...overrides });
  dirs.push(dir);
  return dir;
}

const manifestOf = (dir: string, out = 'out') => readJson(join(dir, out, 'batch.json')) as BatchManifest;
const replayOf = (dir: string, i: number, out = 'out') => readReplay(join(dir, out, String(i), 'replay.json'));
const statuses = (manifest: BatchManifest) => manifest.results.map((r) => r.status);

describe('batch', () => {
  test('T32.1 the same base seed and config give identical per-game checkpoint hashes for any K', () => {
    const dir = batchDir({ maxTicks: HASH_INTERVAL + 5 });
    for (const k of ['1', '3']) {
      const args = ['--games', '3', '--seed', '7', '--concurrency', k, '--out', `k${k}`];
      expect(cli(dir, 'batch', 'match.json', ...args)).toMatchObject({ status: 0, stderr: '' });
    }
    expect(manifestOf(dir, 'k3').results).toEqual(manifestOf(dir, 'k1').results);
    const replays = (out: string) => [0, 1, 2].map((i) => replayOf(dir, i, out));
    expect(replays('k3')).toEqual(replays('k1'));
    // Each game has its own seed, so its own hashes.
    expect(new Set(replays('k1').map((r) => r.checkpoints.at(-1)!.hash)).size).toBe(3);
  });

  test('T32.2 game i has seed base + i (mod 2^32), and the manifest lists the seeds', () => {
    const dir = batchDir();
    expect(cli(dir, 'batch', 'match.json', '--games', '3', '--seed', '4294967294', '--out', 'out').status).toBe(0);
    const manifest = manifestOf(dir);
    const seeds = [4294967294, 4294967295, 0];
    expect(manifest).toMatchObject({ baseSeed: 4294967294, games: 3, config: { level: 'level.json', maxTicks: 5, factions: [idle(1), idle(2)] } });
    expect(manifest.config).not.toHaveProperty('seed');
    expect(manifest.results.map((r) => [r.index, r.seed])).toEqual(seeds.map((seed, i) => [i, seed]));
    expect(manifest.results[0]).toEqual({ index: 0, seed: seeds[0], status: 'ok', endReason: { reason: 'maxTicks' }, finalTick: 5 });
    expect([0, 1, 2].map((i) => replayOf(dir, i).config.seed)).toEqual(seeds);
  });

  test('T32.2 a batch without --seed draws its base and records it', () => {
    const dir = batchDir();
    for (const out of ['a', 'b']) expect(cli(dir, 'batch', 'match.json', '--games', '2', '--out', out).status).toBe(0);
    const [a, b] = ['a', 'b'].map((out) => manifestOf(dir, out));
    expect(a!.baseSeed >>> 0).toBe(a!.baseSeed);
    expect(b!.baseSeed).not.toBe(a!.baseSeed);
    expect(a!.results.map((r) => r.seed)).toEqual([a!.baseSeed, (a!.baseSeed + 1) >>> 0]);
  });

  test('T32.3 a config that sets seed is a batch load error, and so is an unknown RecorderId', () => {
    const cases: [object, string[], RegExp][] = [
      [{ seed: 1 }, [], /config\.seed/],
      [{}, ['--recorder', 'Nope'], /unknown RecorderId "Nope"/],
      [{}, ['--recorder', 'toString'], /unknown RecorderId "toString"/],
    ];
    for (const [overrides, args, message] of cases) {
      const dir = batchDir(overrides);
      const result = cli(dir, 'batch', 'match.json', '--games', '2', ...args, '--out', 'out');
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(message);
      expect(existsSync(join(dir, 'out'))).toBe(false);
    }
  });

  test("flags outside their range are load errors: no concurrency, a timeout beyond the timer's range", () => {
    const dir = batchDir();
    for (const [flag, value] of [['--concurrency', '0'], ['--timeout', '0'], ['--timeout', '2147484']]) {
      const result = cli(dir, 'batch', 'match.json', '--games', '1', flag!, value!, '--out', 'out');
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(new RegExp(`${flag}: expected an integer in 1\\.\\.`));
      expect(existsSync(join(dir, 'out'))).toBe(false);
    }
  });

  test('T32.4 when one game fails, no new games start, in-flight games finish, the rest are skipped and the exit is non-zero', () => {
    const base = 10;
    // In every game faction 1 takes ~1 s; in game 1 only, faction 2 throws at once.
    const dir = batchDir({
      maxTicks: 20,
      factions: [
        { id: 1, player: { ai: FixtureAiId.Slow, params: { ms: 50 } } },
        { id: 2, player: { ai: FixtureAiId.Throw, params: { aiSeed: aiSeed(base + 1, 2) } } },
      ],
    });
    const result = cli(dir, 'batch', 'match.json', '--games', '6', '--seed', String(base), '--concurrency', '2', '--out', 'out');
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/batch: game 1 \(seed 11\): error/);
    const manifest = manifestOf(dir);
    expect(statuses(manifest)).toEqual(['ok', 'error', 'skipped', 'skipped', 'skipped', 'skipped']);
    expect(manifest.results[0]).toMatchObject({ endReason: { reason: 'maxTicks' }, finalTick: 20 });
    expect(manifest.results[1]).toMatchObject({ endReason: { reason: 'error', tick: 0, factionId: 2 }, finalTick: 0 });
    for (const i of [2, 3, 4, 5]) expect(existsSync(join(dir, 'out', String(i)))).toBe(false);
  });

  test('T32.5 a --timeout expiry gives timeout, and a child killed by a signal gives crash', () => {
    const cases: [FixtureAiId, string[], string][] = [
      [FixtureAiId.Hang, ['--timeout', '1'], 'timeout'],
      [FixtureAiId.Crash, [], 'crash'],
    ];
    for (const [ai, args, status] of cases) {
      const dir = batchDir({ factions: [idle(1), { id: 2, player: { ai } }] });
      const result = cli(dir, 'batch', 'match.json', '--games', '1', '--seed', '0', ...args, '--out', 'out');
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(new RegExp(`batch: game 0 \\(seed 0\\): ${status}`));
      expect(manifestOf(dir).results).toEqual([{ index: 0, seed: 0, status }]);
    }
  });

  test('T32.6 a batch killed mid-run leaves a parseable manifest', async () => {
    const dir = batchDir({ maxTicks: 10, factions: [{ id: 1, player: { ai: FixtureAiId.Slow, params: { ms: 20 } } }, idle(2)] });
    const args = [TEST_CLI, 'batch', 'match.json', '--games', '20', '--concurrency', '1', '--out', 'out'];
    // Its own process group, so one kill takes the batch and its running game.
    const batch = spawn(process.execPath, args, { cwd: dir, detached: true, stdio: 'ignore' });
    const exited = once(batch, 'exit');
    const path = join(dir, 'out/batch.json');
    // Every read parses: the batch never leaves a half-written manifest.
    while (!existsSync(path) || !(readJson(path) as BatchManifest).results.some((r) => r.status)) await sleep(5);
    process.kill(-batch.pid!, 'SIGKILL');
    await exited;
    const ended = statuses(manifestOf(dir)).filter((s) => s !== undefined);
    expect(ended.length).toBeGreaterThan(0);
    expect(ended.length).toBeLessThan(20);
    expect(ended.every((s) => s === 'ok')).toBe(true);
  });

  test('--recorder reaches every game: each game directory holds its Replay and Recorder files', () => {
    const dir = batchDir();
    const { Log } = FixtureRecorderId;
    expect(cli(dir, 'batch', 'match.json', '--games', '2', '--recorder', Log, '--out', 'out')).toMatchObject({ status: 0, stderr: '' });
    expect(manifestOf(dir).recorder).toBe(Log);
    for (const i of [0, 1]) expect(readdirSync(join(dir, 'out', String(i))).sort()).toEqual(['recorder.jsonl', 'replay.json']);
  });
});
