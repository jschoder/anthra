import type { AiPlayerFactory } from '../ai/player';
import type { Registries } from '../harness/run';
import { gameUnitTypes } from './roster';
import { skirmish } from './skirmish';

export enum AiPlayerId {
  Idle = 'Idle',
  /** Provisional: the demo Match's scripted AI. */
  Skirmish = 'Skirmish',
}

/** Never steers: the opponent for a faction that should do nothing. */
export const idle: AiPlayerFactory = () => ({ act: () => [] });

/** The game's registries, which the shipped bin passes to `runCli`. */
export const gameRegistries: Registries = {
  unitTypes: gameUnitTypes,
  aiPlayers: { [AiPlayerId.Idle]: idle, [AiPlayerId.Skirmish]: skirmish },
  recorders: {}, // None yet: a training pipeline adds its own, with a RecorderId enum ([32]).
};
