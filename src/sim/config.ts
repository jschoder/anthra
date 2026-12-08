/** 0 = Neutral, players 1..N. */
export type FactionId = number;

/** The one Neutral faction ([23]). */
export const NEUTRAL: FactionId = 0;

/** An AI Player by registry id, with its settings. */
export interface AiBinding {
  readonly ai: string;
  readonly params?: unknown;
  /** Headless only: the AI acts on Ticks that are multiples of this. Default 1. */
  readonly decisionInterval?: number;
}

/** `human`, or an AI Player. */
export type PlayerBinding = 'human' | AiBinding;

export interface FactionConfig {
  readonly id: FactionId;
  readonly player: PlayerBinding;
  /** Renderer-only sRGB `#RRGGBB`; SimCore never reads it. */
  readonly colour?: string;
}

/** The part of the Match config SimCore reads. */
export interface MatchConfig {
  readonly factions: readonly FactionConfig[];
}

/** Throws unless `config` binds each player faction 1..playerFactions exactly once ([46]). */
export function validateConfig(config: MatchConfig, playerFactions: number): void {
  const ids = config.factions.map((f) => f.id);
  const sorted = [...ids].sort((a, b) => a - b);
  if (sorted.length !== playerFactions || sorted.some((id, k) => id !== k + 1)) {
    throw new Error(`config.factions: must bind factions 1..${playerFactions} once each, got [${ids.join(', ')}]`);
  }
}
