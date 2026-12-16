import type { FactionId } from '../sim/config';
import { loadLevel } from '../sim/level';
import { type PlayerInput, type Tick, createMatch } from '../sim/match';
import { type UnitTypeRegistry, fallen } from '../sim/unitType';
import type { HeadlessConfig } from './config';
import type { Recorder } from './recorder';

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
  /** The Match ended: `winner` is the last faction with a living crown, or null for a draw ([59]). */
  | { readonly reason: 'outcome'; readonly winner: FactionId | null }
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
 * Re-runs a Replay from its seed, Level and stamped inputs to its final Tick. Throws if it is from another build, or
 * at the first checkpoint whose state hash differs, naming its Tick. A `recorder` gets the calls the run made: each
 * Player's decision Ticks come from its `decisionInterval`, until its faction falls ([59]), its views are re-derived,
 * and its inputs are the ones stamped at the next Tick ([32]).
 */
export async function replayMatch(replay: Replay, unitTypes: UnitTypeRegistry, buildId: string, recorder?: Recorder): Promise<void> {
  if (replay.formatVersion !== REPLAY_FORMAT_VERSION) {
    throw new Error(`Replay format ${replay.formatVersion} is not this build's format ${REPLAY_FORMAT_VERSION}`);
  }
  if (replay.buildId !== buildId) throw new Error(`Replay is from build ${replay.buildId}, not this build ${buildId}`);
  const { config } = replay;
  const match = createMatch(unitTypes, loadLevel(replay.level), config, config.seed);
  const players = [...config.factions].sort((a, b) => a.id - b.id);
  let tick = 0;
  let next = 0;
  let checked = 0;
  const verify = () => {
    for (; replay.checkpoints[checked]?.tick === tick; checked++) {
      const hash = match.stateHash();
      if (hash !== replay.checkpoints[checked]!.hash) {
        throw new Error(`Replay diverged at tick ${tick}: state hash ${hash}, Replay has ${replay.checkpoints[checked]!.hash}`);
      }
    }
  };
  verify();
  while (tick < replay.finalTick) {
    const inputsByFaction = new Map<FactionId, PlayerInput[]>();
    for (; replay.inputs[next]?.tick === tick + 1; next++) {
      const { factionId, input } = replay.inputs[next]!;
      inputsByFaction.set(factionId, [...(inputsByFaction.get(factionId) ?? []), input]);
    }
    const views = (recorder ? players.filter((p) => tick % (p.player.decisionInterval ?? 1) === 0) : [])
      .map((p) => match.factionView(p.id))
      .filter((view) => !fallen(unitTypes, view.ownUnits, view.factionId));
    tick = match.step(inputsByFaction);
    verify();
    for (const view of views) await recorder!.record(tick - 1, view.factionId, view, inputsByFaction.get(view.factionId) ?? []);
  }
  await recorder?.end(replay.end, replay.finalTick);
}
