import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { HASH_INTERVAL } from '../../src/sim/match';
import { FixtureAiId } from '../fixtures/aiPlayers';
import { FixtureRecorderId } from '../fixtures/recorders';
import { levelJson } from '../fixtures/world';
import { cli, matchDir, readJson, readReplay, writeJson } from './helpers';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true });
});

const idle = (id: number) => ({ id, player: { ai: FixtureAiId.Idle } });

/** A directory with a two-faction Idle `match.json`, plus `overrides`. */
function idleMatchDir(overrides: object = {}): string {
  const config = {
    level: 'level.json',
    seed: 3,
    maxTicks: 2 * HASH_INTERVAL + 5,
    factions: [idle(1), idle(2)],
    ...overrides,
  };
  const dir = matchDir(config);
  dirs.push(dir);
  return dir;
}

describe('run and replay', () => {
  test('T31.2 replaying a Replay reproduces every checkpoint', () => {
    const dir = idleMatchDir();
    expect(cli(dir, 'run', 'match.json', '--out', 'out')).toMatchObject({ status: 0, stderr: '' });
    expect(readReplay(join(dir, 'out/replay.json')).checkpoints).toHaveLength(4);
    expect(cli(dir, 'replay', 'out/replay.json')).toMatchObject({ status: 0, stderr: '' });
  });

  test('T31.3 a Replay from a different build id is refused', () => {
    const dir = idleMatchDir();
    cli(dir, 'run', 'match.json');
    const replay = readReplay(join(dir, 'replay.json'));
    writeJson(join(dir, 'other.json'), { ...replay, buildId: 'other-build' });
    const result = cli(dir, 'replay', 'other.json');
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/from build other-build/);
  });

  test('T31.4 altered state makes a replay throw at the first divergent checkpoint, naming its tick', () => {
    const dir = idleMatchDir({ maxTicks: 3 * HASH_INTERVAL + 5 });
    cli(dir, 'run', 'match.json');
    const replay = readReplay(join(dir, 'replay.json'));
    const checkpoints = replay.checkpoints.map((c, k) => (k < 2 ? c : { ...c, hash: c.hash ^ 1 }));
    expect(checkpoints[2]!.tick).toBe(2 * HASH_INTERVAL);
    writeJson(join(dir, 'altered.json'), { ...replay, checkpoints });
    const result = cli(dir, 'replay', 'altered.json');
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(new RegExp(`diverged at tick ${2 * HASH_INTERVAL}:`));

    writeJson(join(dir, 'other-level.json'), { ...replay, level: levelJson(['..', '..'], 2) });
    expect(cli(dir, 'replay', 'other-level.json').stderr).toMatch(/diverged at tick 0:/);
  });

  test('T31.5 a run without --seed records the drawn seed, and re-running with it reproduces the run', () => {
    const dir = idleMatchDir({ seed: undefined });
    cli(dir, 'run', 'match.json', '--out', 'a');
    cli(dir, 'run', 'match.json', '--out', 'b');
    const [a, b] = ['a', 'b'].map((out) => readReplay(join(dir, out, 'replay.json')));
    expect(a!.config.seed >>> 0).toBe(a!.config.seed);
    expect(b!.config.seed).not.toBe(a!.config.seed);
    expect(cli(dir, 'run', 'match.json', '--seed', String(a!.config.seed), '--out', 'c').status).toBe(0);
    expect(readReplay(join(dir, 'c/replay.json'))).toEqual(a);
  });

  test('--seed and --max-ticks override the config file', () => {
    const dir = idleMatchDir({ seed: 1, maxTicks: 5 });
    expect(cli(dir, 'run', 'match.json', '--seed', '9', '--max-ticks', '7').status).toBe(0);
    const replay = readReplay(join(dir, 'replay.json'));
    expect([replay.config.seed, replay.config.maxTicks, replay.finalTick]).toEqual([9, 7, 7]);
  });

  test('the Replay keeps the Match config as run, Renderer-only colours included, and embeds the Level', () => {
    const factions = [{ ...idle(1), colour: '#ff0000' }, { id: 2, player: { ai: FixtureAiId.Idle, decisionInterval: 2 } }];
    const dir = idleMatchDir({ factions, maxTicks: 4 });
    expect(cli(dir, 'run', 'match.json').status).toBe(0);
    const replay = readReplay(join(dir, 'replay.json'));
    expect(replay.config).toEqual({ level: 'level.json', seed: 3, maxTicks: 4, factions });
    expect(replay.level).toEqual(readJson(join(dir, 'level.json')));
  });

  for (const ai of [FixtureAiId.Throw, FixtureAiId.Reject]) {
    test(`T31.7 an AI that fails (${ai}) gives a partial Replay with end reason error and a non-zero exit`, () => {
      const tick = HASH_INTERVAL + 2;
      const dir = idleMatchDir({ factions: [idle(1), { id: 2, player: { ai, params: { tick } } }] });
      const result = cli(dir, 'run', 'match.json');
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(new RegExp(`faction 2's AI failed at tick ${tick}`));
      const replay = readReplay(join(dir, 'replay.json'));
      expect(replay.end).toEqual({ reason: 'error', tick, factionId: 2, message: `${ai} fixture, faction 2` });
      expect(replay.finalTick).toBe(tick);
      expect(cli(dir, 'replay', 'replay.json')).toMatchObject({ status: 0, stderr: '' });
    });
  }

  test('T31.8 an invalid input in a headless run aborts it: a partial Replay holding only the applied inputs, and a non-zero exit', () => {
    const tech = { kind: 'tech', tech: { level: 1 } };
    const inputs = { 1: [tech], 3: [tech, { kind: 'tech', tech: 0.5 }] };
    const dir = idleMatchDir({ factions: [idle(1), { id: 2, player: { ai: FixtureAiId.Slow, params: { inputs } } }] });
    const result = cli(dir, 'run', 'match.json');
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/faction 2's AI failed at tick 3: faction 2's inputs\[1\]\.tech: expected plain data/);
    const replay = readReplay(join(dir, 'replay.json'));
    expect(replay.end).toMatchObject({ reason: 'error', tick: 3, factionId: 2 });
    expect(replay.finalTick).toBe(3);
    expect(replay.inputs).toEqual([{ tick: 2, factionId: 2, input: tech }]);
  });

  test('T31.11 inputs reach step in (factionId, index) order, whatever order the AI Promises resolve in', () => {
    const input = (factionId: number, k: number) => ({ kind: 'tech', tech: { factionId, k } });
    const inputs = (factionId: number) => ({ 0: [input(factionId, 0), input(factionId, 1)], 2: [input(factionId, 2)] });
    const slow = (id: number, ms: number) => ({ id, player: { ai: FixtureAiId.Slow, params: { ms, inputs: inputs(id) } } });
    const runWith = (msOf1: number, msOf2: number) => {
      const dir = idleMatchDir({ factions: [slow(1, msOf1), slow(2, msOf2)], maxTicks: 4 });
      expect(cli(dir, 'run', 'match.json')).toMatchObject({ status: 0, stderr: '' });
      expect(cli(dir, 'replay', 'replay.json')).toMatchObject({ status: 0, stderr: '' });
      return readReplay(join(dir, 'replay.json'));
    };
    const firstResolvesLast = runWith(40, 0);
    expect(firstResolvesLast.inputs.map(({ tick, factionId, input }) => [tick, factionId, input])).toEqual([
      [1, 1, input(1, 0)],
      [1, 1, input(1, 1)],
      [1, 2, input(2, 0)],
      [1, 2, input(2, 1)],
      [3, 1, input(1, 2)],
      [3, 2, input(2, 2)],
    ]);
    const { config: _, ...rest } = firstResolvesLast;
    const { config: __, ...other } = runWith(0, 40);
    expect(other).toEqual(rest);
  });

  test("run --recorder and replay --recorder make the same Recorder calls, each into its Replay's directory", () => {
    const inputs = { 1: [{ kind: 'tech', tech: { level: 1 } }] };
    const dir = idleMatchDir({ factions: [idle(1), { id: 2, player: { ai: FixtureAiId.Slow, params: { inputs }, decisionInterval: 2 } }] });
    const { Log } = FixtureRecorderId;
    expect(cli(dir, 'run', 'match.json', '--recorder', Log, '--out', 'a')).toMatchObject({ status: 0, stderr: '' });
    mkdirSync(join(dir, 'b'));
    copyFileSync(join(dir, 'a/replay.json'), join(dir, 'b/replay.json'));
    expect(cli(dir, 'replay', 'b/replay.json', '--recorder', Log)).toMatchObject({ status: 0, stderr: '' });
    const lines = readFileSync(join(dir, 'a/recorder.jsonl'), 'utf8').trimEnd().split('\n');
    // Faction 1 decides on every Tick, faction 2 on the even ones; then the end.
    const { maxTicks } = readReplay(join(dir, 'a/replay.json')).config;
    expect(lines).toHaveLength(maxTicks + Math.ceil(maxTicks / 2) + 1);
    expect(JSON.parse(lines.at(-1)!)).toEqual(['end', { reason: 'maxTicks' }, maxTicks]);
    expect(readFileSync(join(dir, 'b/recorder.jsonl'), 'utf8')).toBe(`${lines.join('\n')}\n`);
  });

  test('T32.3 an unknown RecorderId is a load error: run writes no Replay, and replay exits non-zero', () => {
    const dir = idleMatchDir();
    const result = cli(dir, 'run', 'match.json', '--recorder', 'Nope');
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/unknown RecorderId "Nope"/);
    expect(existsSync(join(dir, 'replay.json'))).toBe(false);
    cli(dir, 'run', 'match.json');
    expect(cli(dir, 'replay', 'replay.json', '--recorder', 'Nope')).toMatchObject({ status: 1, stderr: expect.stringMatching(/unknown RecorderId "Nope"/) });
  });

  describe('T31.9 headless load errors write no Replay and exit non-zero', () => {
    const cases: [string, object, RegExp][] = [
      ['a missing faction binding', { factions: [idle(1)] }, /config\.factions: must bind factions 1\.\.2/],
      ['an unknown AiPlayerId', { factions: [idle(1), { id: 2, player: { ai: 'Nope' } }] }, /unknown AiPlayerId "Nope"/],
      ["a 'human' Player", { factions: [idle(1), { id: 2, player: 'human' }] }, /factions\[1\]\.player: .*'human'/],
      ['a missing maxTicks', { maxTicks: undefined }, /config\.maxTicks/],
    ];
    for (const [name, overrides, message] of cases) {
      test(name, () => {
        const dir = idleMatchDir(overrides);
        const result = cli(dir, 'run', 'match.json');
        expect(result.status).toBe(1);
        expect(result.stderr).toMatch(message);
        expect(existsSync(join(dir, 'replay.json'))).toBe(false);
      });
    }
  });
});
