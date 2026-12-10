import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { gameCli, readReplay } from './helpers';

const CONFIG_PATH = resolve(import.meta.dirname, '../../levels/demo.match.json');
/** The demo map is 96×80 with two AIs: a run takes seconds, more under the full suite's load. */
const LONG = 60_000;

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true });
});

describe('the demo Match through the shipped bin', () => {
  test('`run levels/demo.match.json` plays it headless, and `replay` replays its Replay', () => {
    const dir = mkdtempSync(join(tmpdir(), 'anthra-demo-'));
    dirs.push(dir);
    expect(gameCli(dir, 'run', CONFIG_PATH, '--seed', '1', '--max-ticks', '300', '--out', 'out')).toMatchObject({ status: 0, stderr: '' });
    expect(readReplay(join(dir, 'out/replay.json')).end).toEqual({ reason: 'maxTicks' });
    expect(gameCli(dir, 'replay', 'out/replay.json')).toMatchObject({ status: 0, stderr: '' });
  }, LONG);
});
