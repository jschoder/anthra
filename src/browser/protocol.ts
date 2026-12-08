import type { FactionId, MatchConfig } from '../sim/config';
import type { ObserverView, PlayerInput } from '../sim/match';
import type { FactionView } from '../sim/view';

/** Whose view the Worker posts: a faction's, or the Observer view for spectating ([37]). */
export type Viewer = FactionId | 'observer';

/** Main thread → sim Worker. The Worker answers each Tick with `viewer`'s view itself, its grid buffers transferred. */
export type ToSimWorker =
  /** Loads `level` (Level JSON) and starts the Tick clock. Sent once, first. */
  | { readonly type: 'start'; readonly level: unknown; readonly config: MatchConfig; readonly seed: number; readonly viewer: Viewer }
  /** Game speed: scales wall-clock time between Ticks. Never reaches the sim. */
  | { readonly type: 'speed'; readonly speed: number }
  | { readonly type: 'pause'; readonly paused: boolean }
  /**
   * A Player's inputs. Those arriving during Tick N are applied in Tick N+1's Inputs phase, in (factionId, arrival
   * order); an invalid one is dropped there ([30]).
   */
  | { readonly type: 'inputs'; readonly factionId: FactionId; readonly inputs: readonly PlayerInput[] };

/** Sim Worker → main thread, every Tick: the view of the `start` message's viewer. */
export type FromSimWorker = FactionView | ObserverView;
