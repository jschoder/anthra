import type { FactionId } from './config';
import type { Faction } from './faction';
import type { SimState, Tick } from './match';
import { type KeyedRng, RngPhase, keyedRng } from './rng';
import type { Unit, UnitId } from './unit';
import type { UnitTypeRegistry } from './unitType';

/** A unit with every field, plus `maxHealth`, an Observable field computed from its owner's Tech state ([29]). */
export type ViewUnit = Unit & { readonly maxHealth: number };

/** What other factions see of a unit: its Observable fields ([29]). `speed` arrives with movement (ticket 08). */
export type ObservableUnit = Pick<ViewUnit, 'id' | 'typeId' | 'factionId' | 'position' | 'heading' | 'health' | 'maxHealth'>;

/** Everything one Faction may know: pure data, built only by `buildFactionView`. */
export interface FactionView {
  readonly tick: Tick;
  readonly factionId: FactionId;
  /** The faction's own units with every field, in ascending UnitId. */
  readonly ownUnits: readonly ViewUnit[];
  /** Other factions' units with Observable fields only, in ascending UnitId. Fog filtering arrives with ticket 11. */
  readonly visibleOthers: readonly ObservableUnit[];
}

/** What a Behaviour sees: its faction's start-of-Tick view, plus its own draws for the Tick ([22], [37]). */
export interface BehaviourView extends FactionView {
  /** Draw `n` of this unit's Behaviour stream this Tick. */
  readonly rng: KeyedRng;
}

/** A snapshot of `unit` with every field, plus its `maxHealth` under its owner's Tech state. */
export function viewUnit(registry: UnitTypeRegistry, factions: readonly Faction[], unit: Unit): ViewUnit {
  return { ...structuredClone(unit), maxHealth: registry[unit.typeId]!.maxHealth(factions[unit.factionId]!) };
}

/**
 * The one view-construction function ([22], [37]): `factionId`'s view of `state`, for its Player and,
 * at the start of the Behaviours phase, for its units' Behaviours. A snapshot: it shares nothing with `state`.
 */
export function buildFactionView(registry: UnitTypeRegistry, state: SimState, factionId: FactionId): FactionView {
  const ownUnits: ViewUnit[] = [];
  const visibleOthers: ObservableUnit[] = [];
  for (const unit of state.units.byId.values()) {
    const copy = viewUnit(registry, state.factions, unit);
    const { id, typeId, factionId: owner, position, heading, health, maxHealth } = copy;
    if (owner === factionId) ownUnits.push(copy);
    else visibleOthers.push({ id, typeId, factionId: owner, position, heading, health, maxHealth });
  }
  return { tick: state.tick, factionId, ownUnits, visibleOthers };
}

/** Unit `unitId`'s Behaviour view: its faction's `view`, with draws keyed by (seed, Tick, unit, phase) ([22]). */
export function behaviourView(view: FactionView, seed: number, unitId: UnitId): BehaviourView {
  return { ...view, rng: keyedRng(seed, RngPhase.Behaviour, view.tick, unitId) };
}
