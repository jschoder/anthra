import { type BehaviourResult, fields, plainData, sameShape, validateResult } from './behaviour';
import { hitsBlocking, unitsOverlap } from './collision';
import { type FactionId, type MatchConfig, NEUTRAL, validateConfig } from './config';
import type { Cell } from './coords';
import { resolveEffects } from './effects';
import type { Doctrine, Faction } from './faction';
import { type FlagAnchor, type FlagKind, type FlagVolume, killFlags, recruit } from './flags';
import { refreshTerrainMemory } from './fog';
import { type Grid, type PackedGrid, copyGrid, packGrid } from './grid';
import { createHasher } from './hash';
import { applyInputs } from './inputs';
import type { Level } from './level';
import { moveUnits } from './movement';
import { pathUnits, repathOnTerrainChange, setMoveIntent } from './path';
import { RngPhase, keyedRng } from './rng';
import { rollTraits } from './traits';
import { type FlagId, type Unit, type Units, createUnits } from './unit';
import { type UnitTypeRegistry, crownsInPlay, validateRegistry } from './unitType';
import {
  type FactionView,
  type FlagView,
  type ObservableUnit,
  type ViewUnit,
  behaviourView,
  buildFactionView,
  flagViews,
  observable,
  viewUnit,
} from './view';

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

/**
 * Provisional format until Map ticket 54: places a Flag for the faction. A Cell anchor must be a Cell the faction has
 * explored; only a Guard Flag may anchor to a unit, one of the faction's own. A Flag the faction already holds on the
 * same anchor dies first ([44]).
 */
export interface PlaceFlagInput {
  readonly kind: 'placeFlag';
  readonly flagKind: FlagKind;
  readonly volume: FlagVolume;
  readonly anchor: FlagAnchor;
}

/** Provisional format until Map ticket 54: removes one of the faction's live Flags, releasing its units. */
export interface RemoveFlagInput {
  readonly kind: 'removeFlag';
  readonly flagId: FlagId;
}

/**
 * Provisional format, like the others: sends the faction's living Crown to `target`, an on-map Cell the faction has
 * explored, on `CROWN_PATH_STYLE` at full speed ([59]).
 */
export interface MoveCrownInput {
  readonly kind: 'moveCrown';
  readonly target: Cell;
}

/** One change a Player asks for ([23], ADR 0010, [59]). */
export type PlayerInput = DoctrineInput | TechInput | PlaceFlagInput | RemoveFlagInput | MoveCrownInput;

/** Each faction's inputs for one Tick, in (arrival or index) order. */
export type InputsByFaction = ReadonlyMap<FactionId, readonly PlayerInput[]>;

/**
 * What the Inputs phase does with an invalid input: abort (headless, [31]), or drop it and report its faction and
 * index to the callback (the browser, [30]), so only applied inputs are stamped.
 */
export type OnInvalidInput = 'throw' | ((factionId: FactionId, index: number) => void);

/** The unfiltered view of the whole Match: pure data, owned by no Player. */
export interface ObserverView {
  readonly tick: Tick;
  readonly grid: PackedGrid;
  /** Every unit with every field, in ascending UnitId. */
  readonly units: readonly ViewUnit[];
  /** Every unit the last Tick's Deaths removed: its Observable fields as it died, in ascending UnitId ([37]). */
  readonly deaths: readonly ObservableUnit[];
  /** Every faction's live Flags, by FactionId, then in ascending FlagId ([37]). */
  readonly flags: readonly FlagView[];
  /** How the Match ended, or null while it goes on ([59]). */
  readonly outcome: Outcome | null;
}

/** How a Match ended ([59]): the last faction with a living crown, or null for a draw, when the last ones died together. */
export interface Outcome {
  readonly winner: FactionId | null;
}

export interface Match {
  /**
   * Runs one full Tick, applying `inputsByFaction` in its Inputs phase, and returns it. An invalid input throws by
   * default. Throws once the Match has an `outcome`: it has no Tick after its last ([59]).
   */
  step(inputsByFaction?: InputsByFaction, onInvalid?: OnInvalidInput): Tick;
  /** Throws unless `factionId` is Neutral (0) or a player faction of the Level. */
  factionView(factionId: FactionId): FactionView;
  observerView(): ObserverView;
  /** How the Match ended, or null while it goes on ([59]): what every view's `outcome` holds. */
  outcome(): Outcome | null;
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
  /** The highest FlagId ever assigned (0 before the first), so FlagIds are never reused ([23]). */
  lastFlagId: FlagId;
  /** Set at the end of the Deaths phase that leaves at most one faction with a living crown, with crowns in play ([59]). */
  outcome: Outcome | null;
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
      if (state.outcome) throw new Error(`step: the Match ended in Tick ${state.tick}`);
      state.tick++;
      applyInputs(registry, state, inputsByFaction, onInvalid);
      recruit(registry, state);
      const results = runBehaviours(registry, state);
      commit(registry, state, results);
      resolveEffects(registry, state, results);
      pathUnits(registry, state);
      moveUnits(registry, state);
      removeDead(registry, state);
      const flipped = refreshTerrainMemory(registry, state);
      repathOnTerrainChange(state, flipped);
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
      flags: flagViews(units, factions.flatMap((f) => f.flags)),
      outcome: structuredClone(state.outcome),
    }),
    outcome: () => structuredClone(state.outcome),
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
      hasher.int(units.lastId);
      hasher.plain(state.deaths);
      hasher.int(state.lastFlagId);
      hasher.plain(state.outcome);
      return hasher.digest();
    },
  };
}

/**
 * A Match's state at Tick 0: the Level's Grid, its factions' starting state, then its units ([46]) and their crowns
 * ([59]), then the load refresh of Terrain memory, which for Neutral starts as the full Grid and for every other faction
 * empty ([26]).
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
      flags: [],
      terrainMemory:
        id === 0
          ? { heights: packGrid(grid).heights, explored: new Uint8Array(cellCount).fill(1) }
          : { heights: new Uint8Array(cellCount), explored: new Uint8Array(cellCount) },
    };
  });
  const state = { seed, tick: 0, grid, factions, units: placeUnits(registry, level, grid, factions, seed), deaths: [], lastFlagId: 0, outcome: null };
  checkCrowns(registry, level);
  refreshTerrainMemory(registry, state);
  return state;
}

/** With crowns in play, every player faction places exactly one crown unit, and Neutral none ([59]). */
function checkCrowns(registry: UnitTypeRegistry, level: Level): void {
  if (!crownsInPlay(registry)) return;
  const placed = new Set<FactionId>();
  level.units.forEach(({ typeId, factionId }, k) => {
    if (!registry[typeId]!.crown) return;
    if (factionId === NEUTRAL) throw new Error(`level.units[${k}]: a crown for Neutral`);
    if (placed.has(factionId)) throw new Error(`level.units[${k}]: faction ${factionId}'s second crown`);
    placed.add(factionId);
  });
  for (let id = 1; id <= level.playerFactions; id++) {
    if (!placed.has(id)) throw new Error(`level.units: faction ${id} places no crown`);
  }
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
    const rng = keyedRng(state.seed, RngPhase.Behaviour, state.tick, unit.id);
    const result = type.behavior.update(ownCopies.get(unit.id)!, behaviourView(views[unit.factionId]!, unit.typeId, rng));
    const context = { registry, type, bounds: state.grid, lastUnitId: state.units.lastId };
    return [unit, validateResult(result, context, `unit ${unit.id}'s result`)] as const;
  });
}

/**
 * Commit: applies every result, in ascending UnitId. A state and an intent are copied in, so no Behaviour keeps a
 * handle on sim state. Any intent written, null (a cancel) included, empties `moveOutcome`; one that routes differently
 * from the unit's current intent sets `repathPending` ([34]). `completeFlag` kills the unit's Flag, releasing all its
 * units, so a later assignee's `completeFlag` finds none and does nothing; then `leaveFlag` releases the unit ([44]).
 * A Conversion to Neutral ([23]) kills the Flags anchored to the unit, clamps health to the unit's Neutral max, clears
 * `flagAssignment` and sets `repathPending`, for Neutral's Terrain memory ([34]); the UnitId and Traits stay. A Neutral
 * unit asking for it changes no faction, so nothing happens. Morph waits for the Effects phase ([35]).
 */
function commit(registry: UnitTypeRegistry, state: SimState, results: readonly (readonly [Unit, BehaviourResult])[]): void {
  for (const [unit, result] of results) {
    if (result.state !== undefined) unit.state = structuredClone(result.state);
    if (result.moveIntent !== undefined) setMoveIntent(unit, result.moveIntent);
    const assignment = unit.flagAssignment;
    if (result.completeFlag && assignment !== null) killFlags(state, (flag) => flag.id === assignment);
    if (result.leaveFlag) unit.flagAssignment = null;
    if (result.convertToNeutral && unit.factionId !== NEUTRAL) {
      killFlags(state, (flag) => flag.anchor === unit.id);
      unit.factionId = NEUTRAL;
      unit.health = Math.min(unit.health, registry[unit.typeId]!.maxHealth(state.factions[NEUTRAL]!));
      unit.flagAssignment = null;
      unit.repathPending = true;
    }
  }
}

/**
 * Deaths ([18], [20], [22], [30]): every unit at health 0 is removed, and kept as its Observable fields for the views'
 * `deaths`; the Flags anchored to it die, releasing their units. Until now it moved and blocked like any other. A dead
 * crown's faction has fallen: all its Flags die too, and its units stay its own. Then, with crowns in play, once at
 * most one faction has a living crown, the Match has its `outcome` ([59]).
 */
function removeDead(registry: UnitTypeRegistry, state: SimState): void {
  const dead = [...state.units.byId.values()].filter((u) => u.health === 0);
  state.deaths = dead.map((u) => observable(viewUnit(registry, state.factions, u)));
  const ids = new Set(dead.map((u) => u.id));
  const fallenFactions = new Set(dead.filter((u) => registry[u.typeId]!.crown).map((u) => u.factionId));
  killFlags(state, (flag) => fallenFactions.has(flag.factionId) || (typeof flag.anchor === 'number' && ids.has(flag.anchor)));
  for (const unit of dead) state.units.remove(unit.id);
  if (!crownsInPlay(registry)) return;
  const crowned = new Set([...state.units.byId.values()].filter((u) => registry[u.typeId]!.crown).map((u) => u.factionId));
  if (crowned.size <= 1) state.outcome = { winner: [...crowned][0] ?? null };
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
