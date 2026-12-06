import type { AiPlayerFactory, AiPlayerRegistry } from '../../src/ai/player';
import { idle } from '../../src/game/registries';
import type { FactionView } from '../../src/sim/match';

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
  /** Slow's wall-clock delay. */
  readonly ms?: number;
}

/** An Idle AI that runs `fail` instead at `params.tick`. */
const failingAt =
  (fail: (view: FactionView) => never[] | Promise<never[]>): AiPlayerFactory =>
  (_aiSeed, params) => ({
    act: (view) => (view.tick === ((params as FixtureParams | undefined)?.tick ?? 0) ? fail(view) : []),
  });

export const fixtureAiPlayers: AiPlayerRegistry = {
  [FixtureAiId.Idle]: idle,
  [FixtureAiId.Throw]: failingAt((view) => {
    throw new Error(`Throw fixture, faction ${view.factionId}`);
  }),
  [FixtureAiId.Reject]: failingAt((view) => Promise.reject(new Error(`Reject fixture, faction ${view.factionId}`))),
  /** Resolves after `params.ms`: bind different delays to make factions resolve out of order. */
  [FixtureAiId.Slow]: (_aiSeed, params) => ({
    act: () => new Promise((resolve) => setTimeout(() => resolve([]), (params as FixtureParams).ms)),
  }),
  /** Never settles, and keeps the process alive so only a kill ends it. */
  [FixtureAiId.Hang]: failingAt(() => new Promise(() => setInterval(() => {}, 1 << 30))),
  /** Crashes the process natively (SIGABRT). */
  [FixtureAiId.Crash]: failingAt(() => process.abort()),
};
