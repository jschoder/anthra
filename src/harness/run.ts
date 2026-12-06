import { type AiPlayerRegistry, aiSeed } from '../ai/player';
import type { FactionId } from '../sim/config';
import { loadLevel } from '../sim/level';
import { HASH_INTERVAL, type ObserverView, type PlayerInput, createMatch } from '../sim/match';
import type { UnitTypeRegistry } from '../sim/unitType';
import type { HeadlessConfig } from './config';
import { type Checkpoint, type EndReason, REPLAY_FORMAT_VERSION, type Replay, type StampedInput } from './replay';

export interface Registries {
  readonly unitTypes: UnitTypeRegistry;
  readonly aiPlayers: AiPlayerRegistry;
}

export interface RunOptions {
  readonly config: HeadlessConfig;
  /** The Level JSON the config's `level` path holds. */
  readonly level: unknown;
  readonly buildId: string;
  /** Checked after every step; true ends the run. */
  readonly endPredicate?: (view: ObserverView) => boolean;
}

/** Plays a Match headless and returns its Replay. Throws only on load errors. */
export async function runMatch(
  registries: Registries,
  { config, level, buildId, endPredicate }: RunOptions,
): Promise<Replay> {
  const match = createMatch(registries.unitTypes, loadLevel(level), config, config.seed);
  const players = [...config.factions]
    .sort((a, b) => a.id - b.id)
    .map(({ id, player }) => {
      const factory = registries.aiPlayers[player.ai];
      if (!factory) throw new Error(`faction ${id}: unknown AiPlayerId ${JSON.stringify(player.ai)}`);
      return { id, ai: factory(aiSeed(config.seed, id), player.params), interval: player.decisionInterval ?? 1 };
    });
  let tick = 0;
  const checkpoints: Checkpoint[] = [{ tick, hash: match.stateHash() }];
  const inputs: StampedInput[] = [];

  /** Plays to the end. An AI error is returned as the end; any other error is thrown. */
  const play = async (): Promise<EndReason> => {
    for (;;) {
      if (tick >= config.maxTicks) return { reason: 'maxTicks' };
      const due = players.filter((p) => tick % p.interval === 0);
      const views = due.map((p) => match.factionView(p.id));
      // Every due AI is called (in faction order), then all are awaited together.
      const settled = await Promise.allSettled(
        due.map(async (p, k) => {
          const answer = await p.ai.act(views[k]!);
          if (!Array.isArray(answer)) throw new Error(`act must return an array of Player inputs, got ${String(answer)}`);
          return answer as readonly PlayerInput[];
        }),
      );
      const inputsByFaction = new Map<FactionId, readonly PlayerInput[]>();
      for (const [k, result] of settled.entries()) {
        const factionId = due[k]!.id;
        if (result.status === 'rejected') return { reason: 'error', tick, factionId, message: messageOf(result.reason) };
        inputsByFaction.set(factionId, result.value);
        for (const input of result.value) inputs.push({ tick: tick + 1, factionId, input });
      }
      tick = match.step(inputsByFaction);
      if (tick % HASH_INTERVAL === 0) checkpoints.push({ tick, hash: match.stateHash() });
      if (endPredicate?.(match.observerView())) return { reason: 'predicate' };
    }
  };

  let end: EndReason;
  try {
    end = await play();
    if (checkpoints.at(-1)!.tick !== tick) checkpoints.push({ tick, hash: match.stateHash() });
  } catch (error) {
    // A SimCore (or end predicate) error. The state may be half-changed, so it gets no final checkpoint.
    end = { reason: 'error', tick, message: messageOf(error) };
  }
  return { formatVersion: REPLAY_FORMAT_VERSION, buildId, config, level, inputs, checkpoints, finalTick: tick, end };
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
