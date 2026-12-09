import type { AiPlayerFactory } from '../ai/player';
import type { Registries } from '../harness/run';

export enum AiPlayerId {
  Idle = 'Idle',
}

/** Never steers: the opponent for a faction that should do nothing. */
export const idle: AiPlayerFactory = () => ({ act: () => [] });

/** The game's registries, which the shipped bin passes to `runCli`. */
export const gameRegistries: Registries = {
  unitTypes: {}, // The game's UnitTypes, and its UnitTypeId enum, arrive with the starter roster (ticket 26).
  aiPlayers: { [AiPlayerId.Idle]: idle },
  recorders: {}, // None yet: a training pipeline adds its own, with a RecorderId enum ([32]).
};
