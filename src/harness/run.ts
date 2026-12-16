import { type AiPlayerRegistry, aiSeed } from '../ai/player';
import type { FactionId } from '../sim/config';
import { loadLevel } from '../sim/level';
import { InvalidInputError } from '../sim/inputs';
import { HASH_INTERVAL, type ObserverView, type PlayerInput, createMatch } from '../sim/match';
import { type UnitTypeRegistry, fallen } from '../sim/unitType';
import type { HeadlessConfig } from './config';
import type { Recorder, RecorderRegistry } from './recorder';
import { type Checkpoint, type EndReason, REPLAY_FORMAT_VERSION, type Replay, type StampedInput } from './replay';

export interface Registries {
  readonly unitTypes: UnitTypeRegistry;
  readonly aiPlayers: AiPlayerRegistry;
  readonly recorders: RecorderRegistry;
}

export interface RunOptions {
  readonly config: HeadlessConfig;
  /** The Level JSON the config's `level` path holds. */
  readonly level: unknown;
  readonly buildId: string;
  /** Checked after every step that leaves the Match without an `outcome`; true ends the run. */
  readonly endPredicate?: (view: ObserverView) => boolean;
  /** Called with each AI decision once its inputs are applied, and at the end ([32]). */
  readonly recorder?: Recorder;
}

/** Plays a Match headless and returns its Replay. Throws only on load errors. */
export async function runMatch(
  registries: Registries,
  { config, level, buildId, endPredicate, recorder }: RunOptions,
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
      // A fallen faction has no inputs any more, so its AI is no longer asked ([59]).
      const due = players
        .filter((p) => tick % p.interval === 0)
        .map((p) => ({ ...p, view: match.factionView(p.id) }))
        .filter(({ view }) => !fallen(registries.unitTypes, view.ownUnits, view.factionId));
      // Every due AI is called (in faction order), then all are awaited together.
      const settled = await Promise.allSettled(
        due.map(async (p) => {
          const answer = await p.ai.act(p.view);
          if (!Array.isArray(answer)) throw new Error(`act must return an array of Player inputs, got ${String(answer)}`);
          return answer as readonly PlayerInput[];
        }),
      );
      const inputsByFaction = new Map<FactionId, readonly PlayerInput[]>();
      for (const [k, result] of settled.entries()) {
        const factionId = due[k]!.id;
        if (result.status === 'rejected') return { reason: 'error', tick, factionId, message: messageOf(result.reason) };
        inputsByFaction.set(factionId, result.value);
      }
      // An invalid input makes `step` throw: a headless run aborts on it ([31]). Inputs are stamped once their Tick
      // completes, as copies, so an AI that later changes what it returned can't change the Replay.
      tick = match.step(inputsByFaction);
      for (const [factionId, list] of inputsByFaction) {
        for (const input of list) inputs.push({ tick, factionId, input: structuredClone(input) });
      }
      if (tick % HASH_INTERVAL === 0) checkpoints.push({ tick, hash: match.stateHash() });
      // Recorded once applied, so a replay, which re-derives only applied decisions, makes the same calls ([32]).
      try {
        for (const p of due) await recorder?.record(tick - 1, p.id, p.view, inputsByFaction.get(p.id)!);
      } catch (error) {
        return recorderError(tick, error);
      }
      const outcome = match.outcome();
      if (outcome) return { reason: 'outcome', winner: outcome.winner };
      if (endPredicate?.(match.observerView())) return { reason: 'predicate' };
    }
  };

  let end: EndReason;
  try {
    end = await play();
    if (checkpoints.at(-1)!.tick !== tick) checkpoints.push({ tick, hash: match.stateHash() });
  } catch (error) {
    // A SimCore (or end predicate) error, or an AI's invalid input, which names its faction ([31]). The state may be
    // half-changed, so it gets no final checkpoint.
    const message = messageOf(error);
    end = error instanceof InvalidInputError ? { reason: 'error', tick, factionId: error.factionId, message } : { reason: 'error', tick, message };
  }
  try {
    await recorder?.end(end, tick);
  } catch (error) {
    if (end.reason !== 'error') end = recorderError(tick, error); // else the first failure stands
  }
  return { formatVersion: REPLAY_FORMAT_VERSION, buildId, config, level, inputs, checkpoints, finalTick: tick, end };
}

/** A Recorder's error fails the game like an AI error, naming no faction ([32]). */
function recorderError(tick: number, error: unknown): EndReason {
  return { reason: 'error', tick, message: `Recorder: ${messageOf(error)}` };
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
