import { describe, expect, test } from 'vitest';
import type { AiPlayerFactory } from '../../src/ai/player';
import type { Registries, RunOptions } from '../../src/harness/run';
import { runMatch } from '../../src/harness/run';
import type { Replay } from '../../src/harness/replay';
import type { AiBinding, FactionId } from '../../src/sim/config';
import { loadLevel } from '../../src/sim/level';
import {
  HASH_INTERVAL,
  type ObserverView,
  type PlayerInput,
  createMatch,
} from '../../src/sim/match';
import type { FactionView } from '../../src/sim/view';
import { FixtureAiId, fixtureAiPlayers } from '../fixtures/aiPlayers';
import { fixtureRegistries, fixtureRegistry } from '../fixtures/registry';
import { levelJson } from '../fixtures/world';

/** A two-faction headless run of `maxTicks`, both factions Idle unless given. */
function options(maxTicks: number, players: AiBinding[] = [{ ai: 'Idle' }, { ai: 'Idle' }], seed = 7): RunOptions {
  return {
    config: { level: 'level.json', seed, maxTicks, factions: players.map((player, k) => ({ id: k + 1, player })) },
    level: levelJson(['..', '.#'], players.length),
    buildId: 'test-build',
  };
}

/** The fixture registries plus `Spy`, an Idle AI that logs every view it is given into `views`. */
function spying() {
  const views: FactionView[] = [];
  const spy: AiPlayerFactory = () => ({
    act(view) {
      views.push(view);
      return [];
    },
  });
  const registries: Registries = { ...fixtureRegistries, aiPlayers: { ...fixtureRegistries.aiPlayers, Spy: spy } };
  return { registries, views };
}

describe('headless run', () => {
  test('T31.6 maxTicks stops the run at exactly that tick', async () => {
    const maxTicks = HASH_INTERVAL + 3;
    const replay = await runMatch(fixtureRegistries, options(maxTicks));
    expect(replay.finalTick).toBe(maxTicks);
    expect(replay.end).toEqual({ reason: 'maxTicks' });
  });

  test('T31.6 the end predicate sees the Observer view after every step, and its stop is recorded as such', async () => {
    const stop = HASH_INTERVAL + 5;
    const seen: number[] = [];
    const endPredicate = (view: ObserverView) => {
      seen.push(view.tick);
      return view.tick === stop;
    };
    const replay = await runMatch(fixtureRegistries, { ...options(2 * HASH_INTERVAL), endPredicate });
    expect(seen).toEqual(Array.from({ length: stop }, (_, k) => k + 1));
    expect(replay.finalTick).toBe(stop);
    expect(replay.end).toEqual({ reason: 'predicate' });
    expect(replay.checkpoints.map((c) => c.tick)).toEqual([0, HASH_INTERVAL, stop]);
  });

  test('T31.6 a predicate that holds at maxTicks is recorded as the stop', async () => {
    const replay = await runMatch(fixtureRegistries, { ...options(3), endPredicate: (view) => view.tick === 3 });
    expect(replay.end).toEqual({ reason: 'predicate' });
  });

  test('the Replay checkpoints every HASH_INTERVAL Ticks and the final Tick, once each', async () => {
    const ticks = async (maxTicks: number) =>
      (await runMatch(fixtureRegistries, options(maxTicks))).checkpoints.map((c) => c.tick);
    expect(await ticks(HASH_INTERVAL + 3)).toEqual([0, HASH_INTERVAL, HASH_INTERVAL + 3]);
    expect(await ticks(2 * HASH_INTERVAL)).toEqual([0, HASH_INTERVAL, 2 * HASH_INTERVAL]);
  });

  test('T31.1 the same seed, Match config and AI code run twice give identical checkpoint hashes', async () => {
    const hashes = async (seed: number) =>
      (await runMatch(fixtureRegistries, options(2 * HASH_INTERVAL + 1, undefined, seed))).checkpoints;
    const first = await hashes(7);
    expect(first).toHaveLength(4);
    expect(await hashes(7)).toEqual(first);
    const other = await hashes(8);
    expect(other.map((c) => c.tick)).toEqual(first.map((c) => c.tick));
    for (const [k, c] of other.entries()) expect(c.hash).not.toBe(first[k]!.hash);
  });

  test('T31.10 an AI with decisionInterval k is called only on multiples of k, and by default every Tick', async () => {
    const { registries, views } = spying();
    await runMatch(registries, options(10, [{ ai: 'Spy', decisionInterval: 3 }, { ai: 'Spy' }]));
    const ticksOf = (factionId: number) => views.filter((v) => v.factionId === factionId).map((v) => v.tick);
    expect(ticksOf(1)).toEqual([0, 3, 6, 9]);
    expect(ticksOf(2)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  test('each AI is made with a uint32 aiSeed derived from the match seed and its faction', async () => {
    const seedsOf = async (matchSeed: number) => {
      const seeds: number[] = [];
      const registries: Registries = {
        ...fixtureRegistries,
        aiPlayers: { Seeded: (aiSeed) => (seeds.push(aiSeed), { act: () => [] }) },
      };
      await runMatch(registries, options(1, [{ ai: 'Seeded' }, { ai: 'Seeded' }], matchSeed));
      return seeds;
    };
    const seeds = await seedsOf(7);
    for (const s of seeds) expect(s >>> 0).toBe(s);
    expect(seeds[0]).not.toBe(seeds[1]);
    expect(await seedsOf(7)).toEqual(seeds);
    const other = await seedsOf(8);
    expect(other[0]).not.toBe(seeds[0]);
    expect(other[1]).not.toBe(seeds[1]);
  });

  test('act may return a Promise, and every due AI is awaited before the next step, whatever order they resolve in', async () => {
    const log: string[] = [];
    const later: AiPlayerFactory = () => ({
      async act(view) {
        await new Promise((resolve) => setTimeout(resolve, 3 - view.factionId)); // faction 2 resolves first
        log.push(`faction ${view.factionId} acted on ${view.tick}`);
        return [];
      },
    });
    const registries: Registries = { ...fixtureRegistries, aiPlayers: { Later: later } };
    const endPredicate = (view: ObserverView) => (log.push(`tick ${view.tick}`), false);
    await runMatch(registries, { ...options(2, [{ ai: 'Later' }, { ai: 'Later' }]), endPredicate });
    expect(log).toEqual([
      'faction 2 acted on 0',
      'faction 1 acted on 0',
      'tick 1',
      'faction 2 acted on 1',
      'faction 1 acted on 1',
      'tick 2',
    ]);
  });

  describe('an AI error ends the run at once with a partial Replay', () => {
    const tick = HASH_INTERVAL + 2;

    for (const ai of [FixtureAiId.Throw, FixtureAiId.Reject]) {
      test(`${ai}: end reason error naming the faction, the Tick and the message`, async () => {
        const replay = await runMatch(
          fixtureRegistries,
          options(2 * HASH_INTERVAL, [{ ai: FixtureAiId.Idle }, { ai, params: { tick } }]),
        );
        expect(replay.end).toEqual({ reason: 'error', tick, factionId: 2, message: `${ai} fixture, faction 2` });
        expect(replay.finalTick).toBe(tick);
        expect(replay.checkpoints.map((c) => c.tick)).toEqual([0, HASH_INTERVAL, tick]);
      });
    }

    test('when several AIs fail on one Tick, the lowest faction is named, whichever failed first', async () => {
      const rejectLater: AiPlayerFactory = () => ({
        act: () => new Promise((_, reject) => setTimeout(() => reject(new Error('later')), 5)),
      });
      const registries: Registries = { ...fixtureRegistries, aiPlayers: { ...fixtureAiPlayers, RejectLater: rejectLater } };
      const replay = await runMatch(registries, options(5, [{ ai: 'RejectLater' }, { ai: FixtureAiId.Reject }]));
      expect(replay.end).toEqual({ reason: 'error', tick: 0, factionId: 1, message: 'later' });
    });

    test('any other error (SimCore, end predicate) names no faction and adds no checkpoint after the last good one', async () => {
      const tick = HASH_INTERVAL + 2;
      const endPredicate = (view: ObserverView) => {
        if (view.tick === tick) throw new Error('predicate failed');
        return false;
      };
      const replay = await runMatch(fixtureRegistries, { ...options(2 * HASH_INTERVAL), endPredicate });
      expect(replay.end).toEqual({ reason: 'error', tick, message: 'predicate failed' });
      expect(replay.finalTick).toBe(tick);
      expect(replay.checkpoints.map((c) => c.tick)).toEqual([0, HASH_INTERVAL]);
    });

    test('an AI that returns something other than an array of inputs fails', async () => {
      const registries: Registries = { ...fixtureRegistries, aiPlayers: { Bad: () => ({ act: () => undefined as never }) } };
      const replay = await runMatch(registries, options(5, [{ ai: 'Bad' }]));
      expect(replay.end).toMatchObject({ reason: 'error', tick: 0, factionId: 1 });
    });
  });

  test('T30.8 replaying the seed, the Level and the stamped inputs reproduces the Observer view of every tick', async () => {
    const views: ObserverView[] = [];
    const endPredicate = (view: ObserverView) => (views.push(view), false);
    const run = await runMatch(fixtureRegistries, { ...options(HASH_INTERVAL + 3), endPredicate });
    const replay = JSON.parse(JSON.stringify(run)) as Replay;

    const match = createMatch(fixtureRegistry, loadLevel(replay.level), replay.config, replay.config.seed);
    const replayed: ObserverView[] = [];
    while (replayed.length < replay.finalTick) {
      const tick = replayed.length + 1;
      const inputs = new Map<FactionId, PlayerInput[]>();
      for (const s of replay.inputs.filter((s) => s.tick === tick)) {
        inputs.set(s.factionId, [...(inputs.get(s.factionId) ?? []), s.input]);
      }
      match.step(inputs);
      replayed.push(match.observerView());
    }
    expect(replayed).toEqual(views);
  });
});
