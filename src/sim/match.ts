import { type BehaviourResult, type MoveIntent, fields, plainData, sameShape, validateResult } from './behaviour';
import { hitsBlocking, unitsOverlap } from './collision';
import { type FactionId, type MatchConfig, NEUTRAL, validateConfig } from './config';
import { resolveEffects } from './effects';
import type { Doctrine, Faction } from './faction';
import { refreshTerrainMemory } from './fog';
import { type Grid, type PackedGrid, copyGrid, packGrid } from './grid';
import { createHasher } from './hash';
import { applyInputs } from './inputs';
import type { Level } from './level';
import { moveUnits } from './movement';
import { pathUnits } from './path';
import { rollTraits } from './traits';
import { type Unit, type Units, createUnits } from './unit';
import { type UnitTypeRegistry, validateRegistry } from './unitType';
import { type FactionView, type ObservableUnit, type ViewUnit, behaviourView, buildFactionView, observable, viewUnit } from './view';

export type Tick = number;

/** Wall-clock milliseconds per Tick at game speed 1 (10 Ticks/s). SimCore never reads the clock; the browser Worker does. */
export const TICK_MS = 100;

/** Ticks between Replay state-hash checkpoints. */
export const HASH_INTERVAL = 100;

/** Provisional format until Map ticket 54: sets the faction's whole Doctrine for one UnitType, in that type's shape. */
export interface DoctrineInput {
  readonly kind: 'doctrine';
  readonly typeId: string;
  readonly doctrine: Doctrine;
}

/** Provisional format until Map ticket 53: a Tech state decision replaces the faction's whole Tech state (plain data). */
export interface TechInput {
  readonly kind: 'tech';
  readonly tech: unknown;
}

/** One change a Player asks for ([23], ADR 0010). Flags arrive with ticket 17. */
export type PlayerInput = DoctrineInput | TechInput;

/** Each faction's inputs for one Tick, in (arrival or index) order. */
export type InputsByFaction = ReadonlyMap<FactionId, readonly PlayerInput[]>;

/** What the Inputs phase does with an invalid input: abort (headless, [31]) or drop it (the browser, [30]). */
export type OnInvalidInput = 'throw' | 'drop';

/** The unfiltered view of the whole Match: pure data, owned by no Player. */
export interface ObserverView {
  readonly tick: Tick;
  readonly grid: PackedGrid;
  /** Every unit with every field, in ascending UnitId. */
  readonly units: readonly ViewUnit[];
  /** Every unit the last Tick's Deaths removed: its Observable fields as it died, in ascending UnitId ([37]). */
  readonly deaths: readonly ObservableUnit[];
}

export interface Match {
  /** Runs one full Tick, applying `inputsByFaction` in its Inputs phase, and returns it. An invalid input throws by default. */
  step(inputsByFaction?: InputsByFaction, onInvalid?: OnInvalidInput): Tick;
  /** Throws unless `factionId` is Neutral (0) or a player faction of the Level. */
  factionView(factionId: FactionId): FactionView;
  observerView(): ObserverView;
  /** A uint32 hash of the full SimCore state at the current Tick. */
  stateHash(): number;
}

/** A Match's whole state: plain serialisable data. */
export interface SimState {
  readonly seed: number;
  /** The Tick last run (0 before the first), or the one running during `step`. */
  tick: Tick;
  readonly grid: Grid;
  /** Indexed by FactionId: Neutral (0), then the player factions. */
  readonly factions: readonly Faction[];
  readonly units: Units;
  /** The units the last Deaths phase removed: their Observable fields as they died, in ascending UnitId ([30]). */
  deaths: readonly ObservableUnit[];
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
  const state = loadSimState(registry, level, seed);
  const { grid, factions, units } = state;
  return {
    step(inputsByFaction = new Map(), onInvalid = 'throw') {
      state.tick++;
      applyInputs(registry, state, inputsByFaction, onInvalid);
      // Recruitment: ticket 17.
      const results = runBehaviours(registry, state);
      commit(registry, state, results);
      // Effects: Spawn and Morph are ticket 18's, terrain 19's.
      resolveEffects(registry, state, results);
      pathUnits(registry, state);
      moveUnits(registry, state);
      removeDead(registry, state);
      refreshTerrainMemory(registry, state);
      return state.tick;
    },
    factionView(factionId) {
      if (!Number.isInteger(factionId) || factionId < 0 || factionId > level.playerFactions) {
        throw new Error(`factionView: no faction ${factionId} in this Match`);
      }
      return buildFactionView(registry, state, factionId);
    },
    observerView: () => ({
      tick: state.tick,
      grid: packGrid(grid),
      units: [...units.byId.values()].map((u) => viewUnit(registry, factions, u)),
      deaths: structuredClone(state.deaths),
    }),
    stateHash() {
      const hasher = createHasher();
      hasher.int(seed);
      hasher.int(state.tick);
      hasher.int(level.playerFactions);
      hasher.int(grid.width);
      hasher.int(grid.depth);
      for (const row of grid.cells) for (const c of row) hasher.int(c.height);
      hasher.plain(factions.map(({ terrainMemory: _, ...faction }) => faction));
      for (const { terrainMemory } of factions) {
        for (const v of terrainMemory.explored) hasher.int(v);
        for (const v of terrainMemory.heights) hasher.int(v);
      }
      hasher.plain([...units.byId.values()]);
      hasher.plain(state.deaths);
      return hasher.digest();
    },
  };
}

/**
 * A Match's state at Tick 0: the Level's Grid, its factions' starting state, then its units ([46]), then the load
 * refresh of Terrain memory, which for Neutral starts as the full Grid and for every other faction empty ([26]).
 * Starting Tech must be plain data; starting Doctrine is checked against the registry, as Player inputs are.
 */
export function loadSimState(registry: UnitTypeRegistry, level: Level, seed: number): SimState {
  const grid = copyGrid(level.grid);
  const cellCount = grid.width * grid.depth;
  const factions: Faction[] = level.startingState.map(({ tech, doctrine }, id) => {
    const path = `level.startingState[faction ${id}]`;
    plainData(tech, `${path}.tech`);
    return {
      id,
      tech: structuredClone(tech),
      doctrine: startingDoctrine(registry, doctrine, `${path}.doctrine`),
      terrainMemory:
        id === 0
          ? { heights: packGrid(grid).heights, explored: new Uint8Array(cellCount).fill(1) }
          : { heights: new Uint8Array(cellCount), explored: new Uint8Array(cellCount) },
    };
  });
  const state = { seed, tick: 0, grid, factions, units: placeUnits(registry, level, grid, factions, seed), deaths: [] };
  refreshTerrainMemory(registry, state);
  return state;
}

/** Each UnitType's `defaultDoctrine()`, or the Level's Doctrine for it, which must be in the type's shape ([46]). */
function startingDoctrine(registry: UnitTypeRegistry, json: unknown, path: string): Record<string, Doctrine> {
  const given = fields(json, path, Object.keys(registry));
  return Object.fromEntries(
    Object.entries(registry).map(([typeId, type]) => {
      if (!Object.hasOwn(given, typeId)) return [typeId, type.defaultDoctrine()];
      sameShape(given[typeId], type.defaultDoctrine(), `${path}.${typeId}`);
      return [typeId, structuredClone(given[typeId] as Doctrine)];
    }),
  );
}

/**
 * The Behaviours phase: each unit's Behaviour, in ascending UnitId, on its faction's view built from the
 * state at the start of the phase. Nothing changes until every Behaviour has run, so no result depends on order ([22]).
 */
function runBehaviours(registry: UnitTypeRegistry, state: SimState): (readonly [Unit, BehaviourResult])[] {
  const views = state.factions.map((f) => buildFactionView(registry, state, f.id));
  const ownCopies = new Map(views.flatMap((view) => view.ownUnits.map((u) => [u.id, u] as const)));
  return [...state.units.byId.values()].map((unit) => {
    const type = registry[unit.typeId]!;
    const result = type.behavior.update(ownCopies.get(unit.id)!, behaviourView(views[unit.factionId]!, state.seed, unit));
    const context = { registry, type, bounds: state.grid, lastUnitId: state.units.lastId };
    return [unit, validateResult(result, context, `unit ${unit.id}'s result`)] as const;
  });
}

/**
 * Commit: applies every result at once. A state and an intent are copied in, so no Behaviour keeps a handle on
 * sim state. Any intent written, null (a cancel) included, empties `moveOutcome`; one that routes differently from
 * the unit's current intent sets `repathPending` ([34]). A Conversion to Neutral ([23]) clamps health to the unit's
 * Neutral max, clears `flagAssignment` and sets `repathPending`, for Neutral's Terrain memory ([34]); the UnitId and
 * Traits stay. A Neutral unit asking for it changes no faction, so nothing happens. The other fields take effect
 * with the tickets that build them.
 */
function commit(registry: UnitTypeRegistry, state: SimState, results: readonly (readonly [Unit, BehaviourResult])[]): void {
  for (const [unit, result] of results) {
    if (result.state !== undefined) unit.state = structuredClone(result.state);
    if (result.moveIntent !== undefined) {
      if (!sameRoute(unit.moveIntent, result.moveIntent)) unit.repathPending = true;
      unit.moveIntent = structuredClone(result.moveIntent);
      unit.moveOutcome = null;
    }
    if (result.convertToNeutral && unit.factionId !== NEUTRAL) {
      unit.factionId = NEUTRAL;
      unit.health = Math.min(unit.health, registry[unit.typeId]!.maxHealth(state.factions[NEUTRAL]!));
      unit.flagAssignment = null;
      unit.repathPending = true;
    }
  }
}

/**
 * Deaths ([18], [20], [30]): every unit at health 0 is removed, and kept as its Observable fields for the views'
 * `deaths`. Until now it moved and blocked like any other.
 */
function removeDead(registry: UnitTypeRegistry, state: SimState): void {
  const dead = [...state.units.byId.values()].filter((u) => u.health === 0);
  state.deaths = dead.map((u) => observable(viewUnit(registry, state.factions, u)));
  for (const unit of dead) state.units.remove(unit.id);
}

/** Two intents plan the same Path: both null, or the same target and PathStyle ([34]). `fitRadius` only affects arrival. */
function sameRoute(a: MoveIntent | null, b: MoveIntent | null): boolean {
  if (!a || !b) return a === b;
  const [s, t] = [a.style, b.style];
  return (
    a.target.i === b.target.i &&
    a.target.j === b.target.j &&
    s.fogCost === t.fogCost &&
    s.dangerCost === t.dangerCost &&
    s.crowdCost === t.crowdCost
  );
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
      moveIntent: null,
      moveOutcome: null,
      speed: 0,
      blockedTicks: 0,
      path: [],
      repathPending: false,
    });
  });
  return units;
}
