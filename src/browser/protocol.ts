import type { MatchConfig } from '../sim/config';

/** Main thread → sim Worker. The Worker answers each Tick with the Observer view itself, its grid buffer transferred. */
export type ToSimWorker =
  /** Loads `level` (Level JSON) and starts the Tick clock. Sent once, first. */
  | { readonly type: 'start'; readonly level: unknown; readonly config: MatchConfig; readonly seed: number }
  /** Game speed: scales wall-clock time between Ticks. Never reaches the sim. */
  | { readonly type: 'speed'; readonly speed: number }
  | { readonly type: 'pause'; readonly paused: boolean };
