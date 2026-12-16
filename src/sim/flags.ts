import { fail } from './behaviour';
import type { FactionId } from './config';
import { type Cell, type Position, centerOf } from './coords';
import type { SimState } from './match';
import { RngPhase, keyedRng } from './rng';
import type { FlagId, UnitId } from './unit';
import type { UnitTypeRegistry } from './unitType';
import { type FactionView, type ViewUnit, behaviourView, buildFactionView } from './view';

/**
 * How far, in cells, a unit serving a Flag roams from its anchor once it has got as close as it can ([44]): a Cell
 * within this Euclidean disc of the anchor's Cell. It is also how far a unit serving no Flag roams from its own Cell
 * ([58]). The engine never reads it; Behaviours do.
 */
export const FLAG_ROAM_RANGE = 4;

/** The Flag kinds ([44]). Every kind recruits; the engine never branches on one. */
export enum FlagKind {
  Attack = 'Attack',
  Guard = 'Guard',
  Persuade = 'Persuade',
  Explore = 'Explore',
}

/** Provisional until Map ticket 54: how many units a Flag asks for, before army size. */
export enum FlagVolume {
  Low = 'Low',
  Mid = 'Mid',
  High = 'High',
}

/** A Cell, or (Guard only) one of the faction's own units ([44]). */
export type FlagAnchor = Cell | UnitId;

/** A faction-owned marker ([22], [44]): plain data, held in its faction's `flags` in ascending FlagId. */
export interface Flag {
  readonly id: FlagId;
  readonly factionId: FactionId;
  readonly kind: FlagKind;
  readonly volume: FlagVolume;
  readonly anchor: FlagAnchor;
}

/** Every Flag that `dies` picks is removed from its faction, and every unit assigned to one is released ([22]). */
export function killFlags(state: SimState, dies: (flag: Flag) => boolean): void {
  const dead = new Set<FlagId>();
  for (const faction of state.factions) {
    for (const flag of faction.flags) if (dies(flag)) dead.add(flag.id);
    faction.flags = faction.flags.filter((flag) => !dead.has(flag.id));
  }
  if (dead.size === 0) return;
  for (const unit of state.units.byId.values()) if (unit.flagAssignment !== null && dead.has(unit.flagAssignment)) unit.flagAssignment = null;
}

/** Whether two anchors are the same: the same Cell, or the same UnitId. */
export function sameAnchor(a: FlagAnchor, b: FlagAnchor): boolean {
  if (typeof a === 'number' || typeof b === 'number') return a === b;
  return a.i === b.i && a.j === b.j;
}

/** Provisional until Map ticket 54: a Flag's Quota is `base + ⌊armySize / per⌋` for its volume. */
const QUOTA: Readonly<Record<FlagVolume, { readonly base: number; readonly per: number }>> = {
  [FlagVolume.Low]: { base: 1, per: 10 },
  [FlagVolume.Mid]: { base: 2, per: 5 },
  [FlagVolume.High]: { base: 4, per: 3 },
};

/**
 * How many units a Flag wants ([22]): a blend of an absolute count, from its volume, and its faction's army size, so a
 * bigger army staffs each Flag with more units. The formula is provisional until Map ticket 54.
 */
export function flagQuota(volume: FlagVolume, armySize: number): number {
  const { base, per } = QUOTA[volume];
  return base + Math.floor(armySize / per);
}

/**
 * The Recruitment phase ([22]): each Flag under its Quota, in faction then FlagId order, asks its faction's units one at
 * a time through `considerFlag` until one accepts, and assigns it. Unassigned units come first, then those of other
 * Flags, each by distance to the anchor, then UnitId; the anchor unit and a crown ([59]) are never asked. A Flag
 * recruits at most one unit per Tick, and later Flags see earlier recruits. Each `considerFlag` gets its faction's view
 * as built at the faction's first ask, so it doesn't show that faction's earlier recruits of this phase, and draws
 * keyed by (seed, Tick, unit, FlagId).
 */
export function recruit(registry: UnitTypeRegistry, state: SimState): void {
  for (const faction of state.factions) {
    const own = [...state.units.byId.values()].filter((u) => u.factionId === faction.id);
    let snapshot: { readonly view: FactionView; readonly units: ReadonlyMap<UnitId, ViewUnit> } | undefined;
    for (const flag of faction.flags) {
      if (own.filter((u) => u.flagAssignment === flag.id).length >= flagQuota(flag.volume, own.length)) continue;
      const anchor = typeof flag.anchor === 'number' ? state.units.byId.get(flag.anchor)!.position : centerOf(flag.anchor);
      const candidates = own
        .filter((u) => u.id !== flag.anchor && u.flagAssignment !== flag.id && !registry[u.typeId]!.crown)
        .map((unit) => ({ unit, elsewhere: unit.flagAssignment === null ? 0 : 1, distance: distance2(unit.position, anchor) }))
        .sort((a, b) => a.elsewhere - b.elsewhere || a.distance - b.distance || a.unit.id - b.unit.id);
      for (const { unit } of candidates) {
        if (!snapshot) {
          const view = buildFactionView(registry, state, faction.id);
          snapshot = { view, units: new Map(view.ownUnits.map((u) => [u.id, u])) };
        }
        const { view, units } = snapshot;
        const rng = keyedRng(state.seed, RngPhase.Recruitment, state.tick, unit.id, flag.id);
        const flagView = view.flags.find((f) => f.id === flag.id)!;
        const accepted: unknown = registry[unit.typeId]!.behavior.considerFlag(units.get(unit.id)!, flagView, behaviourView(view, unit.typeId, rng));
        if (typeof accepted !== 'boolean') fail(`unit ${unit.id}'s considerFlag(flag ${flag.id})`, 'a boolean', accepted);
        if (accepted) {
          unit.flagAssignment = flag.id;
          break;
        }
      }
    }
  }
}

/** The squared distance between two Positions: exact, as every Position on a Grid is below 2^23 sub-units. */
function distance2(a: Position, b: Position): number {
  return (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
}
