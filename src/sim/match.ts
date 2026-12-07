import { hitsBlocking, unitsOverlap } from './collision';
import { type FactionId, type MatchConfig, validateConfig } from './config';
import type { Faction } from './faction';
import { type Grid, type PackedGrid, copyGrid, packGrid } from './grid';
import { createHasher } from './hash';
import type { Level } from './level';
import { rollTraits } from './traits';
import { type Unit, type Units, createUnits } from './unit';
import { type UnitTypeRegistry, validateRegistry } from './unitType';

export type Tick = number;

/** Wall-clock milliseconds per Tick at game speed 1 (10 Ticks/s). SimCore never reads the clock; the browser Worker does. */
export const TICK_MS = 100;

/** Ticks between Replay state-hash checkpoints. */
export const HASH_INTERVAL = 100;

/** One change a Player asks for. No kinds yet: Doctrine and Tech state arrive with ticket 16, Flags with 17. */
export type PlayerInput = never;

/** Each faction's inputs for one Tick, in (arrival or index) order. */
export type InputsByFaction = ReadonlyMap<FactionId, readonly PlayerInput[]>;

/** A unit as a view shows it: plus `maxHealth`, an Observable field computed from its owner's Tech state ([29]). */
export type ViewUnit = Unit & { readonly maxHealth: number };

/** The unfiltered view of the whole Match: pure data, owned by no Player. */
export interface ObserverView {
  readonly tick: Tick;
  readonly grid: PackedGrid;
  /** Every unit with every field, in ascending UnitId. */
  readonly units: readonly ViewUnit[];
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
  registry: UnitTypeRegistry,
  level: Level,
  config: MatchConfig,
  seed: number,
): Match {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffff_ffff) throw new Error(`seed must be a uint32, got ${seed}`);
  validateConfig(config, level.playerFactions);
  validateRegistry(registry);
  let tick: Tick = 0;
  const grid = copyGrid(level.grid);
  const factions: Faction[] = level.startingState.map(({ tech, doctrine }, id) => ({
    id,
    tech: structuredClone(tech),
    doctrine: structuredClone(doctrine),
  }));
  const units = placeUnits(registry, level, grid, factions, seed);
  return {
    step: () => ++tick,
    factionView(factionId) {
      if (!Number.isInteger(factionId) || factionId < 0 || factionId > level.playerFactions) {
        throw new Error(`factionView: no faction ${factionId} in this Match`);
      }
      return { tick, factionId };
    },
    observerView: () => ({
      tick,
      grid: packGrid(grid),
      units: [...units.byId.values()].map((u) => ({ ...structuredClone(u), maxHealth: registry[u.typeId]!.maxHealth(factions[u.factionId]!) })),
    }),
    stateHash() {
      const hasher = createHasher();
      hasher.int(seed);
      hasher.int(tick);
      hasher.int(level.playerFactions);
      hasher.int(grid.width);
      hasher.int(grid.depth);
      for (const row of grid.cells) for (const c of row) hasher.int(c.height);
      hasher.plain(factions);
      hasher.plain([...units.byId.values()]);
      return hasher.digest();
    },
  };
}

/**
 * The Level's units in file order: entry k gets UnitId k, full health under its faction's starting Tech,
 * and rolled Traits ([46]). Throws on a placement that overlaps a unit or a Blocking cell (ADR 0009).
 */
function placeUnits(registry: UnitTypeRegistry, level: Level, grid: Grid, factions: readonly Faction[], seed: number): Units {
  const units = createUnits();
  level.units.forEach(({ typeId, factionId, position, heading }, k) => {
    const path = `level.units[${k}]`;
    if (!Object.hasOwn(registry, typeId)) throw new Error(`${path}.typeId: no UnitType ${JSON.stringify(typeId)} in the registry`);
    const type = registry[typeId]!;
    const r = type.collisionRadius;
    if (hitsBlocking(grid, position, r)) throw new Error(`${path}: penetrates a Blocking cell at (${position.x}, ${position.z})`);
    for (const other of units.byId.values()) {
      if (unitsOverlap(position, r, other.position, registry[other.typeId]!.collisionRadius)) {
        throw new Error(`${path}: overlaps level.units[${other.id - 1}]`);
      }
    }
    const id = k + 1;
    units.insert({
      id,
      typeId,
      factionId,
      position,
      health: type.maxHealth(factions[factionId]!),
      heading,
      traits: rollTraits(type.traitRanges, seed, id),
      flagAssignment: null,
      state: type.initialState(),
    });
  });
  return units;
}
