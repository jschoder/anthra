import type { FactionId } from './config';
import { type Cell, type Position, cellOf } from './coords';
import type { Doctrine, Faction, TerrainMemory } from './faction';
import type { Flag } from './flags';
import { visibleSet } from './fog';
import { type CellData, OFF_MAP, height, onMap } from './grid';
import type { Outcome, SimState, Tick } from './match';
import type { KeyedRng } from './rng';
import type { FlagId, Unit, Units } from './unit';
import type { UnitTypeRegistry } from './unitType';

/** A unit with every field, plus `maxHealth`, an Observable field computed from its owner's Tech state ([29]). */
export type ViewUnit = Unit & { readonly maxHealth: number };

/** A Flag as its faction's view shows it ([37]): with its live assigned count, and no Quota. */
export type FlagView = Flag & { readonly assigned: number };

/** What other factions see of a unit: its Observable fields ([29]). */
export type ObservableUnit = Pick<ViewUnit, 'id' | 'typeId' | 'factionId' | 'position' | 'heading' | 'speed' | 'health' | 'maxHealth'>;

/**
 * Everything one Faction may know: pure data, built only by `buildFactionView`. Its grid data is typed arrays with
 * Cell (i, j) at index `i * depth + j`; read it through `cellAt` and `isVisible`, which work on the receiving side too.
 */
export interface FactionView {
  readonly tick: Tick;
  readonly factionId: FactionId;
  /** The public map bounds ([26]). */
  readonly bounds: { readonly width: number; readonly depth: number };
  /** The faction's Terrain memory ([26]). */
  readonly memory: TerrainMemory;
  /** 1 for each cell in the faction's Visible set ([25]). */
  readonly visible: Uint8Array;
  /** The faction's own units with every field, in ascending UnitId. */
  readonly ownUnits: readonly ViewUnit[];
  /** Other factions' units whose Cell is visible, with Observable fields only, in ascending UnitId. */
  readonly visibleOthers: readonly ObservableUnit[];
  /**
   * The units the last Tick's Deaths removed whose Cell is in this view's Visible set: their Observable fields as
   * they died, at health 0, in ascending UnitId ([30]). No other unit in any view is ever at health 0.
   */
  readonly deaths: readonly ObservableUnit[];
  /** The faction's own Tech state ([23], [37]). */
  readonly tech: unknown;
  /** The faction's own Doctrine, per UnitTypeId ([22], [37]). */
  readonly doctrine: Readonly<Record<string, Doctrine>>;
  /** The faction's own live Flags, in ascending FlagId ([37]). No other faction's Flag is ever in it. */
  readonly flags: readonly FlagView[];
  /** How the Match ended, or null while it goes on: public, as fog would hide a distant crown's death ([59]). */
  readonly outcome: Outcome | null;
}

/**
 * What a Behaviour sees: its faction's start-of-Tick view, narrowed to its own type's Doctrine, plus its own draws
 * for the Tick ([22], [37]).
 */
export interface BehaviourView extends Omit<FactionView, 'doctrine'> {
  /** The faction's Doctrine for this unit's UnitType. */
  readonly doctrine: Doctrine;
  /** Draw `n` of this unit's Behaviour stream this Tick. */
  readonly rng: KeyedRng;
}

/** A snapshot of `unit` with every field, plus its `maxHealth` under its owner's Tech state. */
export function viewUnit(registry: UnitTypeRegistry, factions: readonly Faction[], unit: Unit): ViewUnit {
  return { ...structuredClone(unit), maxHealth: registry[unit.typeId]!.maxHealth(factions[unit.factionId]!) };
}

/** `unit`'s Observable fields ([29]): what other factions see of it. */
export function observable(unit: ViewUnit): ObservableUnit {
  const { id, typeId, factionId, position, heading, speed, health, maxHealth } = unit;
  return { id, typeId, factionId, position, heading, speed, health, maxHealth };
}

/**
 * The one view-construction function ([22], [37]): `factionId`'s view of `state`, for its Player and,
 * at the start of the Behaviours phase, for its units' Behaviours. A snapshot: it shares nothing with `state`.
 */
export function buildFactionView(registry: UnitTypeRegistry, state: SimState, factionId: FactionId): FactionView {
  const { width, depth } = state.grid;
  const visible = visibleSet(registry, state, factionId);
  const faction = state.factions[factionId]!;
  const memory = faction.terrainMemory;
  const seen = (p: Position) => {
    const { i, j } = cellOf(p);
    return visible[i * depth + j] === 1;
  };
  const ownUnits: ViewUnit[] = [];
  const visibleOthers: ObservableUnit[] = [];
  for (const unit of state.units.byId.values()) {
    if (unit.factionId === factionId) ownUnits.push(viewUnit(registry, state.factions, unit));
    else if (seen(unit.position)) visibleOthers.push(observable(viewUnit(registry, state.factions, unit)));
  }
  return {
    tick: state.tick,
    factionId,
    bounds: { width, depth },
    memory: { heights: memory.heights.slice(), explored: memory.explored.slice() },
    visible,
    ownUnits,
    visibleOthers,
    deaths: structuredClone(state.deaths.filter((u) => seen(u.position))),
    tech: structuredClone(faction.tech),
    doctrine: structuredClone(faction.doctrine),
    flags: flagViews(state.units, faction.flags),
    outcome: structuredClone(state.outcome),
  };
}

/** Copies of `flags`, each with the number of `units` assigned to it. */
export function flagViews(units: Units, flags: readonly Flag[]): FlagView[] {
  const assigned = new Map<FlagId, number>();
  for (const { flagAssignment: id } of units.byId.values()) if (id !== null) assigned.set(id, (assigned.get(id) ?? 0) + 1);
  return flags.map((flag) => ({ ...structuredClone(flag), assigned: assigned.get(flag.id) ?? 0 }));
}

/** What `view`'s faction remembers of Cell `c` ([26]): null if it is on the map and unexplored; off-map, the Blocking sentinel. */
export function cellAt(view: Pick<FactionView, 'bounds' | 'memory'>, c: Cell): CellData | null {
  if (!onMap(view.bounds, c)) return OFF_MAP;
  const k = c.i * view.bounds.depth + c.j;
  return view.memory.explored[k] ? { height: height(view.memory.heights[k]!) } : null;
}

/** Whether Cell `c` is in `view`'s Visible set ([25]). Off-map cells never are. */
export function isVisible(view: FactionView, c: Cell): boolean {
  return onMap(view.bounds, c) && view.visible[c.i * view.bounds.depth + c.j] === 1;
}

/** A Behaviour view for a unit of `typeId`: its faction's `view` with that type's Doctrine, and the unit's draws `rng` ([22]). */
export function behaviourView(view: FactionView, typeId: string, rng: KeyedRng): BehaviourView {
  return { ...view, doctrine: view.doctrine[typeId]!, rng };
}
