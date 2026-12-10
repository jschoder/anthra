import { expect, test } from 'vitest';
import { commands } from 'vitest/browser';
import demoLevel from '../../levels/demo.json';
import demoMatch from '../../levels/demo.match.json';
import { startBrowserMatch } from '../../src/browser/browserMatch';
import type { FromSimWorker, MatchRecord, ViewMessage } from '../../src/browser/protocol';
import { gameRegistries } from '../../src/game/registries';
import { gameVisuals } from '../../src/game/visuals';
import { REPLAY_FORMAT_VERSION, type Replay } from '../../src/harness/replay';
import { type Renderer, startRenderer } from '../../src/renderer/renderer';
import type { MatchConfig } from '../../src/sim/config';
import { TICK_MS } from '../../src/sim/match';

const SEED = 1;
const MAX_TICKS = 400;

test('the demo Match runs in the browser on the shipped Workers, the Renderer draws it with the game visuals, and Node replays it to the same checkpoints', async () => {
  const config: MatchConfig = { factions: demoMatch.factions };
  const { sim, ais } = await startBrowserMatch({
    level: demoLevel,
    config,
    seed: SEED,
    viewer: 'observer',
    maxTicks: MAX_TICKS,
    simWorker: () => new Worker(new URL('../../src/browser/simWorker.ts', import.meta.url), { type: 'module' }),
    aiWorker: () => new Worker(new URL('../../src/browser/aiWorker.ts', import.meta.url), { type: 'module' }),
  });
  const errors: string[] = [];
  for (const worker of [sim, ...ais]) {
    worker.addEventListener('error', (e) => {
      e.preventDefault();
      errors.push(e.message);
    });
  }
  sim.postMessage({ type: 'speed', speed: 20 });
  const canvas = document.body.appendChild(document.createElement('canvas'));
  let renderer: Renderer | undefined;
  const views: ViewMessage['view'][] = [];
  try {
    const record = await new Promise<MatchRecord>((resolve) => {
      sim.addEventListener('message', ({ data }: MessageEvent<FromSimWorker>) => {
        if (data.type === 'end') return resolve(data.record);
        views.push(data.view);
        if (renderer) renderer.show(data.view);
        else renderer = startRenderer(canvas, data.view, { config, unitTypes: gameRegistries.unitTypes, visuals: gameVisuals });
      });
    });
    expect(errors).toEqual([]);
    expect(views.map((v) => v.tick)).toEqual([...Array(MAX_TICKS + 1).keys()]);
    expect(new Set(record.inputs.map((i) => i.factionId))).toEqual(new Set([1, 2]));
    // Let the Renderer draw a few frames of the last views.
    await new Promise((resolve) => setTimeout(resolve, 3 * TICK_MS));

    const replay: Replay = {
      formatVersion: REPLAY_FORMAT_VERSION,
      buildId: 'browser',
      config: { level: 'demo.json', seed: SEED, maxTicks: MAX_TICKS, factions: demoMatch.factions },
      level: demoLevel,
      ...record,
      end: { reason: 'maxTicks' },
    };
    await commands.replayInNode(replay, 'game');
  } finally {
    for (const worker of [sim, ...ais]) worker.terminate();
  }
});
