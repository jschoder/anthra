import type { AiPlayerFactory, AiPlayerRegistry } from '../../src/ai/player';
import { idle } from '../../src/game/registries';
import type { PlayerInput } from '../../src/sim/match';
import type { FactionView } from '../../src/sim/view';

/** Fixture AI Player ids, separate from the game's `AiPlayerId`. */
export enum FixtureAiId {
  Idle = 'Idle',
  Throw = 'Throw',
  Reject = 'Reject',
  Slow = 'Slow',
  Hang = 'Hang',
  Crash = 'Crash',
}

interface FixtureParams {
  /** The Tick a failing fixture fails at. Default 0. */
  readonly tick?: number;
  /** When set, a failing fixture fails only if its aiSeed is this one: so only one game of a Batch fails. */
  readonly aiSeed?: number;
  /** Slow's wall-clock delay. Default 0. */
  readonly ms?: number;
  /** Slow's answers, keyed by the Tick of the view they answer. Default none. */
  readonly inputs?: Readonly<Record<number, readonly PlayerInput[]>>;
}

/** An Idle AI that runs `fail` instead at `params.tick`, if `params.aiSeed` is unset or its own. */
const failingAt =
  (fail: (view: FactionView) => never[] | Promise<never[]>): AiPlayerFactory =>
  (ownSeed, params) => {
    const { tick = 0, aiSeed = ownSeed } = (params ?? {}) as FixtureParams;
    return { act: (view) => (view.tick === tick && ownSeed === aiSeed ? fail(view) : []) };
  };

export const fixtureAiPlayers: AiPlayerRegistry = {
  [FixtureAiId.Idle]: idle,
  [FixtureAiId.Throw]: failingAt((view) => {
    throw new Error(`Throw fixture, faction ${view.factionId}`);
  }),
  [FixtureAiId.Reject]: failingAt((view) => Promise.reject(new Error(`Reject fixture, faction ${view.factionId}`))),
  /** Resolves after `params.ms` with `params.inputs` for the view's Tick: bind different delays to make factions resolve out of order. */
  [FixtureAiId.Slow]: (_aiSeed, params) => {
    const { ms, inputs } = (params ?? {}) as FixtureParams;
    return { act: (view) => new Promise((resolve) => setTimeout(() => resolve(inputs?.[view.tick] ?? []), ms)) };
  },
  /** Never settles, and keeps the process alive so only a kill ends it. */
  [FixtureAiId.Hang]: failingAt(() => new Promise(() => setInterval(() => {}, 1 << 30))),
  /** Crashes the process natively (SIGABRT). */
  [FixtureAiId.Crash]: failingAt(() => process.abort()),
};
