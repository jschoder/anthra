import { expect, test, vi } from 'vitest';
import { commands } from 'vitest/browser';
import { aiSeed } from '../../src/ai/player';
import { startBrowserMatch } from '../../src/browser/browserMatch';
import type { FromSimWorker, MatchRecord, ToSimWorker, ViewMessage, Viewer } from '../../src/browser/protocol';
import type { HeadlessConfig } from '../../src/harness/config';
import { REPLAY_FORMAT_VERSION, type Replay } from '../../src/harness/replay';
import { FlagKind, FlagVolume } from '../../src/sim/flags';
import { HASH_INTERVAL, type PlayerInput, TICK_MS } from '../../src/sim/match';
import type { FactionView } from '../../src/sim/view';
import { FixtureAiId } from '../fixtures/aiPlayers';
import { FixtureUnitTypeId } from '../fixtures/registry';
import { levelJson } from '../fixtures/world';

const SEED = 7;

const unit = (typeId: FixtureUnitTypeId, factionId: number, i: number, j: number) => ({
  typeId,
  factionId,
  position: { x: 1000 * i + 500, z: 1000 * j + 500 },
});

/**
 * Both player factions' Movers head for Cell (0, 0) past blocks and a Neutral Blocker, so they path, collide and
 * re-path; Rollers draw from the RNG every Tick; Counters count. UnitIds 1–3 are faction 1's, 4–6 faction 2's.
 */
const LEVEL = levelJson(['........', '........', '..#.....', '..#..#..', '.....#..', '........', '........', '........'], 2, [
  unit(FixtureUnitTypeId.Mover, 1, 5, 1),
  unit(FixtureUnitTypeId.Roller, 1, 6, 1),
  unit(FixtureUnitTypeId.Counter, 1, 7, 1),
  unit(FixtureUnitTypeId.Mover, 2, 1, 6),
  unit(FixtureUnitTypeId.Roller, 2, 1, 7),
  unit(FixtureUnitTypeId.Counter, 2, 2, 7),
  unit(FixtureUnitTypeId.Blocker, 0, 1, 1),
]);

const tech = (value: unknown): PlayerInput => ({ kind: 'tech', tech: value });
const guard = (anchor: number): PlayerInput => ({ kind: 'placeFlag', flagKind: FlagKind.Guard, volume: FlagVolume.Low, anchor });
/** The `Slow` fixture AI answering at once: `inputs` keyed by the Tick of the view they answer. */
const answers = (inputs: Record<number, PlayerInput[]>) => ({ ai: FixtureAiId.Slow, params: { ms: 0, inputs } });

/**
 * Two AI Players. Faction 1's second Tech is invalid (not plain data) and must be dropped. Every other input is valid
 * whenever it lands: at high game speed, FlagIds depend on when the AIs' answers arrive.
 */
const AI_VS_AI: Pick<HeadlessConfig, 'factions'> = {
  factions: [
    { id: 1, player: answers({ 2: [tech({ level: 1 }), tech(0.5), tech({ level: 2 })], 7: [guard(3)] }) },
    { id: 2, player: answers({ 3: [guard(6)], 11: [tech({ level: 3 })], 500: [guard(6)] }) },
  ],
};

const fixtureSimWorker = () => new Worker(new URL('../fixtures/simWorker.ts', import.meta.url), { type: 'module' });

interface Played {
  readonly views: ViewMessage['view'][];
  readonly record: MatchRecord;
  /** Every Worker's error events. */
  readonly errors: string[];
}

interface PlayOptions {
  readonly config?: Pick<HeadlessConfig, 'factions'>;
  readonly viewer?: Viewer;
  readonly maxTicks: number;
  readonly speed?: number;
  readonly pauseAfter?: number;
}

/**
 * Plays `config` (default AI_VS_AI) on LEVEL in a browser Match with the fixture Worker entries until `maxTicks`.
 * `speed` is posted right after the start; `pauseAfter` pauses on that view for 3 Ticks of wall-clock time.
 */
async function play({ config = AI_VS_AI, viewer = 'observer', maxTicks, speed, pauseAfter }: PlayOptions) {
  const { sim, ais } = await startBrowserMatch({
    level: LEVEL,
    config,
    seed: SEED,
    viewer,
    maxTicks,
    simWorker: fixtureSimWorker,
    aiWorker: () => new Worker(new URL('../fixtures/aiWorker.ts', import.meta.url), { type: 'module' }),
  });
  const send = (message: ToSimWorker) => sim.postMessage(message);
  const errors: string[] = [];
  for (const worker of [sim, ...ais]) {
    worker.addEventListener('error', (e) => {
      e.preventDefault(); // collected here, so not unhandled
      errors.push(e.message);
    });
  }
  if (speed !== undefined) send({ type: 'speed', speed });
  try {
    return await new Promise<Played>((resolve) => {
      const views: ViewMessage['view'][] = [];
      sim.addEventListener('message', ({ data }: MessageEvent<FromSimWorker>) => {
        if (data.type === 'end') return resolve({ views, record: data.record, errors });
        views.push(data.view);
        if (data.view.tick !== pauseAfter) return;
        send({ type: 'pause', paused: true });
        setTimeout(() => send({ type: 'pause', paused: false }), 3 * TICK_MS);
      });
    });
  } finally {
    for (const worker of [sim, ...ais]) worker.terminate();
  }
}

test("a browser Match runs AI-vs-AI from a Match config: each AI Player's Worker answers its Faction views, and only applied inputs are stamped", async () => {
  const { views, record, errors } = await play({ maxTicks: 12 });
  expect(record.inputs).toEqual([
    { tick: 3, factionId: 1, input: tech({ level: 1 }) },
    { tick: 3, factionId: 1, input: tech({ level: 2 }) },
    { tick: 4, factionId: 2, input: guard(6) },
    { tick: 8, factionId: 1, input: guard(3) },
    { tick: 12, factionId: 2, input: tech({ level: 3 }) },
  ]);
  expect(views.map((v) => v.tick)).toEqual([...Array(13).keys()]);
  expect(views.at(-1)!.flags).toMatchObject([
    { id: 2, factionId: 1, anchor: 3 },
    { id: 1, factionId: 2, anchor: 6 },
  ]);
  expect(errors).toEqual([]);
});

test("each AI Player is made from its own aiSeed, hash(matchSeed, factionId), and its errors are its Worker's", async () => {
  // Each Throw fixture throws at view 1 only if its own aiSeed is faction 2's.
  const throwing = { ai: FixtureAiId.Throw, params: { tick: 1, aiSeed: aiSeed(SEED, 2) } };
  const { errors } = await play({ config: { factions: [1, 2].map((id) => ({ id, player: throwing })) }, maxTicks: 3 });
  expect(errors).toEqual([expect.stringContaining('Throw fixture, faction 2')]);
});

test('a browser Match with maxTicks 0 ends at once with its Tick-0 record', async () => {
  const { views, record } = await play({ maxTicks: 0 });
  expect(views.map((v) => v.tick)).toEqual([0]);
  expect(record).toEqual({ finalTick: 0, inputs: [], checkpoints: [{ tick: 0, hash: expect.any(Number) }] });
});

test("T37.4 for the same faction and Tick, the AI observation and the Renderer's input are the same Faction view", async () => {
  const sim = fixtureSimWorker();
  const errors: string[] = [];
  sim.onerror = (e) => errors.push(e.message);
  // The test is faction 1's AI Player, and its Renderer.
  const { port1, port2 } = new MessageChannel();
  const observed: FactionView[] = [];
  const drawn: FactionView[] = [];
  port2.onmessage = ({ data }: MessageEvent<ViewMessage<FactionView>>) => observed.push(data.view);
  try {
    const ended = new Promise<void>((resolve) => {
      sim.onmessage = ({ data }: MessageEvent<FromSimWorker>) => {
        if (data.type === 'end') resolve();
        else drawn.push(data.view as FactionView);
      };
    });
    const start: ToSimWorker = {
      type: 'start',
      level: LEVEL,
      config: AI_VS_AI,
      seed: SEED,
      viewer: 1,
      ais: [{ factionId: 1, port: port1 }],
      maxTicks: 5,
    };
    sim.postMessage(start, [port1]);
    await ended;
    await vi.waitFor(() => expect(observed).toHaveLength(drawn.length));
    expect(drawn.map((v) => [v.tick, v.factionId, v.ownUnits.length])).toEqual([0, 1, 2, 3, 4, 5].map((tick) => [tick, 1, 3]));
    expect(observed).toEqual(drawn);
    expect(errors).toEqual([]);
  } finally {
    sim.terminate();
  }
});

test('T45.1 game speed and pause never reach the sim: at 1×, at 2× and with a pause mid-run, the same checkpoints and stamped inputs', async () => {
  const [normal, fast, paused] = await Promise.all([
    play({ maxTicks: 20 }),
    play({ maxTicks: 20, speed: 2 }),
    play({ maxTicks: 20, pauseAfter: 7 }),
  ]);
  expect(new Set(normal.record.inputs.map((i) => i.factionId))).toEqual(new Set([1, 2]));
  expect(fast.record).toEqual(normal.record);
  expect(paused.record).toEqual(normal.record);
  expect([...normal.errors, ...fast.errors, ...paused.errors]).toEqual([]);
});

test('T33.1 a fixed Match config and seed run for 1000 Ticks in a Chromium Worker give the same checkpoint hashes as a Node run', async () => {
  const maxTicks = 1000;
  const { record, errors } = await play({ maxTicks, speed: 50 });
  expect(record.finalTick).toBe(maxTicks);
  // Tick 0, every HASH_INTERVAL Ticks and the final Tick.
  const hashed = Array.from({ length: Math.floor(maxTicks / HASH_INTERVAL) + 1 }, (_, k) => k * HASH_INTERVAL);
  expect(record.checkpoints.map((c) => c.tick)).toEqual(hashed.at(-1) === maxTicks ? hashed : [...hashed, maxTicks]);
  expect(record.inputs.some((i) => i.tick > 500)).toBe(true);
  expect(errors).toEqual([]);
  // Browser inputs land when they arrive, so Node re-runs the seed and config with the browser's stamped inputs.
  const replay: Replay = {
    formatVersion: REPLAY_FORMAT_VERSION,
    buildId: 'chromium',
    config: { level: 'inline', seed: SEED, maxTicks, ...AI_VS_AI },
    level: LEVEL,
    ...record,
    end: { reason: 'maxTicks' },
  };
  await commands.replayInNode(replay);
});
