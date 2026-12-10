import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Replay } from '../../src/harness/replay';
import { levelJson } from '../fixtures/world';

/** Where the harness global setup builds the test CLI entry (`test/fixtures/cli.ts`). */
export const TEST_CLI = resolve(import.meta.dirname, '../../node_modules/.cache/anthra/test-cli.mjs');
/** Where the harness global setup builds the shipped bin's entry (`src/harness/bin.ts`), with the game registries. */
export const GAME_CLI = resolve(import.meta.dirname, '../../node_modules/.cache/anthra/game-cli.mjs');

/** Runs the built test CLI in `cwd` as a real process. */
export const cli = (cwd: string, ...args: string[]) => spawnCli(TEST_CLI, cwd, args);

/** Runs the built shipped bin in `cwd` as a real process. */
export const gameCli = (cwd: string, ...args: string[]) => spawnCli(GAME_CLI, cwd, args);

function spawnCli(bin: string, cwd: string, args: string[]) {
  const { status, signal, stdout, stderr } = spawnSync(process.execPath, [bin, ...args], { cwd, encoding: 'utf8' });
  return { status, signal, stdout, stderr };
}

/** A fresh directory holding `match.json` (= `config`) and a two-faction `level.json`. */
export function matchDir(config: unknown): string {
  const dir = mkdtempSync(join(tmpdir(), 'anthra-harness-'));
  writeFileSync(join(dir, 'match.json'), JSON.stringify(config));
  writeFileSync(join(dir, 'level.json'), JSON.stringify(levelJson(['..', '.#'], 2)));
  return dir;
}

export const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
export const readReplay = (path: string) => readJson(path) as Replay;
export const writeJson = (path: string, value: unknown) => writeFileSync(path, JSON.stringify(value));
