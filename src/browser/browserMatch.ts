import { aiSeed } from '../ai/player';
import type { AiPort, StartMessage, ToAiWorker } from './protocol';

/** The sim Worker's `start`, less what `startBrowserMatch` fills in, plus how to make the Workers. */
export interface BrowserMatchOptions extends Omit<StartMessage, 'type' | 'ais'> {
  /** Makes the sim Worker: the shipped entry, or a test entry with fixture registries. */
  readonly simWorker: () => Worker;
  /** Makes one AI Player's Worker, likewise. */
  readonly aiWorker: () => Worker;
}

export interface BrowserMatch {
  /** Posts the viewer's view every Tick, and takes `speed`, `pause` and the human client's `inputs`. */
  readonly sim: Worker;
  /** One per AI-bound faction, in config order. */
  readonly ais: readonly Worker[];
}

/**
 * Starts a browser Match ([30], ADR 0012): the sim Worker, and one Worker per AI Player, each talking to the sim over its
 * own port. The Tick clock starts once every AI Player is ready, so none misses its first views while it loads.
 * Rejects if an AI Worker fails first.
 */
export async function startBrowserMatch(options: BrowserMatchOptions): Promise<BrowserMatch> {
  const { level, config, seed, viewer, maxTicks } = options;
  const sim = options.simWorker();
  const players = config.factions.flatMap(({ id: factionId, player }) => {
    if (player === 'human') return [];
    const { port1, port2 } = new MessageChannel();
    const worker = options.aiWorker();
    const ready = new Promise((resolve, reject) => {
      worker.addEventListener('message', resolve, { once: true });
      worker.addEventListener('error', reject, { once: true });
    });
    const start: ToAiWorker = { factionId, ai: player.ai, params: player.params, aiSeed: aiSeed(seed, factionId), port: port2 };
    worker.postMessage(start, [port2]);
    return [{ worker, ready, ai: { factionId, port: port1 } satisfies AiPort }];
  });
  await Promise.all(players.map((p) => p.ready));
  const ais = players.map((p) => p.ai);
  const start: StartMessage = { type: 'start', level, config, seed, viewer, ais, maxTicks };
  sim.postMessage(start, ais.map((a) => a.port));
  return { sim, ais: players.map((p) => p.worker) };
}
