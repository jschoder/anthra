import { type MatchConfig, validateConfig } from './config';
import { type Grid, copyGrid } from './grid';
import { createHasher } from './hash';
import type { Level } from './level';
import type { UnitTypeRegistry } from './unitType';

export type Tick = number;

/** The unfiltered view of the whole Match: pure data, owned by no Player. */
export interface ObserverView {
  readonly tick: Tick;
  readonly grid: Grid;
}

export interface Match {
  /** Runs one full Tick and returns it. */
  step(): Tick;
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
    observerView: () => ({ tick, grid: copyGrid(grid) }),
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
