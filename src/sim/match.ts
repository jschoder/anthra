import { type FactionId, type MatchConfig, validateConfig } from './config';
import { type PackedGrid, copyGrid, packGrid } from './grid';
import { createHasher } from './hash';
import type { Level } from './level';
import type { UnitTypeRegistry } from './unitType';

export type Tick = number;

/** Wall-clock milliseconds per Tick at game speed 1 (10 Ticks/s). SimCore never reads the clock; the browser Worker does. */
export const TICK_MS = 100;

/** Ticks between Replay state-hash checkpoints. */
export const HASH_INTERVAL = 100;

/** One change a Player asks for. No kinds yet: Doctrine and Tech state arrive with ticket 16, Flags with 17. */
export type PlayerInput = never;

/** Each faction's inputs for one Tick, in (arrival or index) order. */
export type InputsByFaction = ReadonlyMap<FactionId, readonly PlayerInput[]>;

/** The unfiltered view of the whole Match: pure data, owned by no Player. */
export interface ObserverView {
  readonly tick: Tick;
  readonly grid: PackedGrid;
}

/** Everything one Faction may know: pure data. Its fog-filtered content arrives with ticket 11. */
export interface FactionView {
  readonly tick: Tick;
  readonly factionId: FactionId;
}

export interface Match {
  /** Runs one full Tick, applying `inputsByFaction` in its Inputs phase, and returns it. */
  step(inputsByFaction?: InputsByFaction): Tick;
  /** Throws unless `factionId` is Neutral (0) or a player faction of the Level. */
  factionView(factionId: FactionId): FactionView;
  observerView(): ObserverView;
  /** A uint32 hash of the full SimCore state at the current Tick. */
  stateHash(): number;
}

export function createMatch(
  _registry: UnitTypeRegistry,
  level: Level,
  config: MatchConfig,
  seed: number,
): Match {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffff_ffff) throw new Error(`seed must be a uint32, got ${seed}`);
  validateConfig(config, level.playerFactions);
  let tick: Tick = 0;
  const grid = copyGrid(level.grid);
  return {
    step: () => ++tick,
    factionView(factionId) {
      if (!Number.isInteger(factionId) || factionId < 0 || factionId > level.playerFactions) {
        throw new Error(`factionView: no faction ${factionId} in this Match`);
      }
      return { tick, factionId };
    },
    observerView: () => ({ tick, grid: packGrid(grid) }),
    stateHash() {
      const hasher = createHasher();
      hasher.int(seed);
      hasher.int(tick);
      hasher.int(level.playerFactions);
      hasher.int(grid.width);
      hasher.int(grid.depth);
      for (const row of grid.cells) for (const c of row) hasher.int(c.height);
      return hasher.digest();
    },
  };
}
