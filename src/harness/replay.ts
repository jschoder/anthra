import type { FactionId } from '../sim/config';
import { loadLevel } from '../sim/level';
import { type PlayerInput, type Tick, createMatch } from '../sim/match';
import type { UnitTypeRegistry } from '../sim/unitType';
import type { HeadlessConfig } from './config';

export const REPLAY_FORMAT_VERSION = 1;

/** A Player input as applied: in the Inputs phase of `tick`. */
export interface StampedInput {
  readonly tick: Tick;
  readonly factionId: FactionId;
  readonly input: PlayerInput;
}

/** The full SimCore state hash at `tick`. */
export interface Checkpoint {
  readonly tick: Tick;
  readonly hash: number;
}

export type EndReason =
  | { readonly reason: 'maxTicks' }
  | { readonly reason: 'predicate' }
  /** `tick` is the last Tick the Match completed; `factionId` is set when an AI Player failed (on that Tick's view). */
  | { readonly reason: 'error'; readonly tick: Tick; readonly factionId?: FactionId; readonly message: string };

/** Everything needed to re-run a Match on the build that made it. Pure JSON. */
export interface Replay {
  readonly formatVersion: number;
  /** The git commit of the build that made it. */
  readonly buildId: string;
  /** The Match config as run, `seed` and `maxTicks` included. */
  readonly config: HeadlessConfig;
  /** The Level JSON, embedded so the Replay survives level edits. */
  readonly level: unknown;
  /** In application order: (tick, factionId, index). */
  readonly inputs: readonly StampedInput[];
  /** Every `HASH_INTERVAL` Ticks and at the final Tick, ascending. */
  readonly checkpoints: readonly Checkpoint[];
  readonly finalTick: Tick;
  readonly end: EndReason;
}

/**
 * Re-runs a Replay from its seed, Level and stamped inputs. Throws if it is from another build, or
 * at the first checkpoint whose state hash differs, naming its Tick.
 */
export function replayMatch(replay: Replay, unitTypes: UnitTypeRegistry, buildId: string): void {
  if (replay.formatVersion !== REPLAY_FORMAT_VERSION) {
    throw new Error(`Replay format ${replay.formatVersion} is not this build's format ${REPLAY_FORMAT_VERSION}`);
  }
  if (replay.buildId !== buildId) throw new Error(`Replay is from build ${replay.buildId}, not this build ${buildId}`);
  const { config } = replay;
  const match = createMatch(unitTypes, loadLevel(replay.level), config, config.seed);
  let tick = 0;
  let next = 0;
  for (const checkpoint of replay.checkpoints) {
    while (tick < checkpoint.tick) {
      const inputsByFaction = new Map<FactionId, PlayerInput[]>();
      for (; replay.inputs[next]?.tick === tick + 1; next++) {
        const { factionId, input } = replay.inputs[next]!;
        inputsByFaction.set(factionId, [...(inputsByFaction.get(factionId) ?? []), input]);
      }
      tick = match.step(inputsByFaction);
    }
    const hash = match.stateHash();
    if (hash !== checkpoint.hash) {
      throw new Error(`Replay diverged at tick ${tick}: state hash ${hash}, Replay has ${checkpoint.hash}`);
    }
  }
}
