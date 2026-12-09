import type { BehaviourResult, SpawnEffect, TerrainEffect } from './behaviour';
import { circleHitsCell, hitsBlocking, unitsOverlap } from './collision';
import { NEUTRAL } from './config';
import { type Position, position } from './coords';
import { height } from './grid';
import type { SimState } from './match';
import { maxSpeed } from './movement';
import { rollTraits } from './traits';
import type { Unit, UnitId } from './unit';
import type { UnitTypeRegistry } from './unitType';

/**
 * The Effects phase ([49]): every committed result's Effects, in (emitter UnitId, index) order, each unit's Morph at
 * the head of its own slot ([35]). Damage floors health at 0 and heal clamps it to the target's MaxHealth; a unit at 0
 * stays until Deaths, so a later heal can save it. A target that no longer exists (it died in an earlier Tick) is
 * dropped silently, and so is damage from an emitter that is Neutral now, after commit, so one that converted this
 * Tick too ([23]). A Spawn adds a unit, a Morph changes one, and a terrain Effect raises a Cell only if it fits as
 * units stand at that point of the phase, so the lower UnitId wins contested space ([35], [48]). Of two terrain Effects
 * on one Cell, the later one wins.
 */
export function resolveEffects(registry: UnitTypeRegistry, state: SimState, results: readonly (readonly [Unit, BehaviourResult])[]): void {
  for (const [emitter, result] of results) {
    if (result.morph !== undefined) morph(registry, state, emitter, result.morph);
    for (const effect of result.effects ?? []) {
      switch (effect.kind) {
        case 'damage':
        case 'heal': {
          const target = state.units.byId.get(effect.target);
          if (!target) continue;
          if (effect.kind === 'damage') {
            if (emitter.factionId !== NEUTRAL) target.health = Math.max(0, target.health - effect.amount);
          } else {
            const max = registry[target.typeId]!.maxHealth(state.factions[target.factionId]!);
            target.health = Math.min(max, target.health + effect.amount);
          }
          continue;
        }
        case 'spawn':
          spawn(registry, state, emitter, effect);
          continue;
        case 'terrain':
          setHeight(registry, state, effect);
          continue;
      }
    }
  }
}

/**
 * A Spawn ([35], [42]): a unit of `effect`'s type for the emitter's faction, as it is after commit, at exactly
 * `effect.position`, if it fits there; otherwise nothing, with no search. It gets the next UnitId, full health, its
 * type's `initialState()`, the handed-over Traits or rolled ones, and `heading` or 0.
 */
function spawn(registry: UnitTypeRegistry, state: SimState, emitter: Unit, effect: SpawnEffect): void {
  const type = registry[effect.typeId]!;
  const at = position(effect.position.x, effect.position.z);
  if (!fits(registry, state, at, type.collisionRadius)) return;
  const id = state.units.lastId + 1;
  state.units.insert({
    id,
    typeId: type.id,
    factionId: emitter.factionId,
    position: at,
    health: type.maxHealth(state.factions[emitter.factionId]!),
    heading: effect.heading ?? 0,
    traits: effect.traits ? structuredClone(effect.traits) : rollTraits(type.traitRanges, state.seed, id),
    flagAssignment: null,
    state: type.initialState(),
    moveIntent: null,
    moveOutcome: null,
    speed: 0,
    blockedTicks: 0,
    path: [],
    repathPending: false,
  });
}

/**
 * A Morph ([35], [42], ADR 0015, ADR 0016): `unit` turns into type `typeId` where it stands, if the new footprint fits,
 * itself aside; otherwise nothing changes. It stays in its container slot and keeps every field but these: `typeId`;
 * `state`, which becomes the new type's `initialState()` with each field both types declare copied over; health and
 * speed, clamped to the new type's limits under the unit's faction after commit, never raised; and `repathPending`,
 * set, so this Tick's Pathing re-plans for the new radius. A morph into the unit's own type is no exception: in effect,
 * it re-paths.
 */
function morph(registry: UnitTypeRegistry, state: SimState, unit: Unit, typeId: string): void {
  const type = registry[typeId]!;
  if (!fits(registry, state, unit.position, type.collisionRadius, unit.id)) return;
  const old = unit.state;
  unit.typeId = typeId;
  unit.state = Object.fromEntries(Object.entries(type.initialState()).map(([name, value]) => [name, Object.hasOwn(old, name) ? old[name] : value]));
  const faction = state.factions[unit.factionId]!;
  unit.health = Math.min(unit.health, type.maxHealth(faction));
  unit.speed = Math.min(unit.speed, maxSpeed(type, unit, faction));
  unit.repathPending = true;
}

/**
 * A terrain Effect ([48]): sets the Cell's height on the live Grid, unless a unit's circle penetrates the Cell as units
 * stand at that point of the phase (ADR 0009); then nothing changes, with no feedback. Units at health 0 count, as they
 * block until Deaths. Only a raise can be refused: no unit penetrates a Blocking cell, and lowering a walkable one
 * changes nothing. Fog, Terrain memory and Pathing pick the change up at the end-of-Tick refresh ([26], [34]).
 */
function setHeight(registry: UnitTypeRegistry, state: SimState, { cell: c, height: h }: TerrainEffect): void {
  for (const unit of state.units.byId.values()) {
    if (circleHitsCell(unit.position, registry[unit.typeId]!.collisionRadius, c)) return;
  }
  state.grid.cells[c.i]![c.j]!.height = height(h);
}

/**
 * A circle of radius `r` at `p` fits (ADR 0009): it penetrates no Blocking cell of the live Grid and overlaps no unit
 * but `self`, as units stand now. Units at health 0 count, as they block until Deaths.
 */
function fits(registry: UnitTypeRegistry, state: SimState, p: Position, r: number, self?: UnitId): boolean {
  if (hitsBlocking(state.grid, p, r)) return false;
  for (const other of state.units.byId.values()) {
    if (other.id !== self && unitsOverlap(p, r, other.position, registry[other.typeId]!.collisionRadius)) return false;
  }
  return true;
}
