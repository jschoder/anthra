import type { Replay } from '../harness/replay';
import type { AiBinding, FactionId, MatchConfig } from '../sim/config';
import type { ObserverView, PlayerInput, Tick } from '../sim/match';
import type { FactionView } from '../sim/view';

/** Whose view the Worker posts: a faction's, or the Observer view for spectating ([37]). */
export type Viewer = FactionId | 'observer';

/**
 * An AI Player's end of the sim Worker: the sim posts `factionId`'s view on `port` every Tick, and takes back `inputs`
 * messages, which count as that faction's whatever they name ([23]: a Player drives exactly one faction).
 */
export interface AiPort {
  readonly factionId: FactionId;
  readonly port: MessagePort;
}

/** Loads `level` (Level JSON) and starts the Tick clock. Sent once, first, with `ais`' ports transferred. */
export interface StartMessage {
  readonly type: 'start';
  readonly level: unknown;
  readonly config: MatchConfig;
  readonly seed: number;
  readonly viewer: Viewer;
  readonly ais: readonly AiPort[];
  /** The Match stops after this Tick and posts its record. Unset, it runs on. */
  readonly maxTicks?: Tick;
}

/** Main thread → sim Worker. The Worker answers each Tick with `viewer`'s view itself, its grid buffers transferred. */
export type ToSimWorker =
  | StartMessage
  /** Game speed: scales wall-clock time between Ticks. Never reaches the sim. */
  | { readonly type: 'speed'; readonly speed: number }
  | { readonly type: 'pause'; readonly paused: boolean }
  /**
   * A Player's inputs, from the human client or an AI Player's port alike. Those arriving during Tick N are applied in
   * Tick N+1's Inputs phase, in (factionId, arrival order); an invalid one is dropped there ([30]).
   */
  | { readonly type: 'inputs'; readonly factionId: FactionId; readonly inputs: readonly PlayerInput[] };

/** What a browser Match records: a Replay's sim part ([31]). Only applied inputs are stamped. */
export type MatchRecord = Pick<Replay, 'finalTick' | 'inputs' | 'checkpoints'>;

/** Sim Worker → a client, every Tick: its view. An AI Player's port always gets its faction's. */
export interface ViewMessage<View = FactionView | ObserverView> {
  readonly type: 'view';
  readonly view: View;
}

/** Sim Worker → a client: every Tick, its view; to the main thread, once the Match reaches `maxTicks`, its record. */
export type FromSimWorker = ViewMessage | { readonly type: 'end'; readonly record: MatchRecord };

/** Main thread → an AI Worker, once: which AI Player to make, and the port to its faction's views. */
export interface ToAiWorker extends Pick<AiBinding, 'ai' | 'params'> {
  readonly factionId: FactionId;
  readonly aiSeed: number;
  readonly port: MessagePort;
}

/** AI Worker → main thread, once its AI Player is made and listening. */
export interface FromAiWorker {
  readonly type: 'ready';
}
