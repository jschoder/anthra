import type { FactionId } from '../sim/config';
import { createHasher } from '../sim/hash';
import type { PlayerInput } from '../sim/match';
import type { FactionView } from '../sim/view';

/**
 * An AI Player: answers its Faction view with Player inputs, optionally as a Promise.
 * It must not read `Math.random` or the clock; its only randomness is the `aiSeed` it was made with.
 */
export interface AiPlayer {
  act(view: FactionView): readonly PlayerInput[] | Promise<readonly PlayerInput[]>;
}

/** Makes one faction's AI Player from its `aiSeed` and the binding's `params`. */
export type AiPlayerFactory = (aiSeed: number, params: unknown) => AiPlayer;

/** AI Players keyed by `AiPlayerId`, a string enum per registry (game, fixture). */
export type AiPlayerRegistry = Readonly<Record<string, AiPlayerFactory>>;

/** A faction's AI seed, `hash(matchSeed, factionId)`: a uint32, so AI Players are reproducible. */
export function aiSeed(matchSeed: number, factionId: FactionId): number {
  const hasher = createHasher();
  hasher.int(matchSeed);
  hasher.int(factionId);
  return hasher.digest();
}
