import type { FactionId } from '../sim/config';
import type { PlayerInput, Tick } from '../sim/match';
import type { FactionView } from '../sim/view';
import type { EndReason } from './replay';

/**
 * Writes training logs in its own format, during `run` and during `replay` alike ([32]). It is read-only: it must
 * not change the views or inputs it is given (documented, not enforced). If it throws or rejects, the game fails.
 */
export interface Recorder {
  /** One applied AI decision: the Faction view the AI got at `tick` and the inputs it returned, applied at `tick + 1`. */
  record(tick: Tick, factionId: FactionId, view: FactionView, inputs: readonly PlayerInput[]): void | Promise<void>;
  /** The run stopped. */
  end(end: EndReason, finalTick: Tick): void | Promise<void>;
}

/** Makes a Recorder that writes its files, under names of its own, into `outDir`. */
export type RecorderFactory = (outDir: string) => Recorder;

/** Recorders keyed by `RecorderId`, a string enum per registry (game, fixture). */
export type RecorderRegistry = Readonly<Record<string, RecorderFactory>>;
