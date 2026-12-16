import { QUARTER_TURN, bearing, displacement, turnDelta } from './angle';
import { type UnitIndex, createUnitIndex, hitsBlocking } from './collision';
import { type Position, cellOf, centerOf, position } from './coords';
import type { Faction } from './faction';
import type { Grid } from './grid';
import type { SimState } from './match';
import { BLOCKED_REPATH_TICKS, sweepClear } from './path';
import { HEADING_STEPS, MoveOutcome, type Unit } from './unit';
import type { UnitType, UnitTypeRegistry } from './unitType';

/**
 * Movement constants (ADR 0007, 0008). Values are tuning: the load asserts below are the contract.
 */

/** The global cap on any unit's step, in sub-units per Tick (ADR 0008). */
export const MAX_STEP = 150;

/** The speed cap of an intent with `useMaxSpeed: false`, in sub-units per Tick, the same for every type ([58]). */
export const ROAM_SPEED = 25;

/** How far an anticipation probe looks along Heading, in sub-units; at most MAX_STEP (ADR 0008). */
export const PROBE_STEP = MAX_STEP;

/** `accel = max(1, ACCEL_K / weight)`, in sub-units per Tick² ([19]). */
export const ACCEL_K = 250;

/** `decel = max(1, DECEL_K / weight)`, in sub-units per Tick² ([19]). */
export const DECEL_K = 500;

/** `turnRate = max(1, TURN_K / weight)`, in Heading steps per Tick ([19]). */
export const TURN_K = 4096;

/** `stopTurnAngle = clamp(STOP_K / weight, 1, QUARTER_TURN)`, in Heading steps ([19]). */
export const STOP_K = 4 * TURN_K;

/** The margin (> 1) by which one `accel` step must fit in a 1-wide gap's slack ([34]). */
export const ALIGN_SAFETY = 2;

/** A UnitType's acceleration, from its weight ([19]). */
export function accel(weight: number): number {
  return Math.max(1, Math.floor(ACCEL_K / weight));
}

/** A UnitType's braking, from its weight ([19]). */
export function decel(weight: number): number {
  return Math.max(1, Math.floor(DECEL_K / weight));
}

/** A UnitType's largest turn per Tick, from its weight ([19]). */
export function turnRate(weight: number): number {
  return Math.max(1, Math.floor(TURN_K / weight));
}

/**
 * The Heading delta at which a UnitType's turn limit reaches speed 0, from its weight ([19]). Capped at a
 * quarter turn, not [19]'s half turn: past 90° a unit could keep circling its target (ticket 08).
 */
export function stopTurnAngle(weight: number): number {
  return Math.min(QUARTER_TURN, Math.max(1, Math.floor(STOP_K / weight)));
}

/** A unit of this radius and weight can align within a 1-wide gap ([34]): `accel · ALIGN_SAFETY ≤ 500 − radius`. */
export function alignOk(radius: number, weight: number): boolean {
  return accel(weight) * ALIGN_SAFETY <= 500 - radius;
}

/** Throws unless the step caps rule out tunnelling for units of `minRadius` and up (ADR 0008, [21]). */
export function checkStepBounds(maxStep: number, probeStep: number, minRadius: number): void {
  if (!(maxStep + 1 < 2 * minRadius)) {
    throw new Error(`unitTypes: MAX_STEP + 1 (${maxStep + 1}) must be below twice the smallest collisionRadius (${minRadius})`);
  }
  if (!(probeStep <= maxStep)) throw new Error(`PROBE_STEP (${probeStep}) must not exceed MAX_STEP (${maxStep})`);
}

/**
 * The Movement phase ([19], ADR 0007): each unit, in ascending UnitId, steers toward the centre of its Path's next
 * waypoint, braking for it, moving along its Heading while it turns, and slowing for what its probes find ahead.
 * Without an intent it coasts to a stop. A step whose end point collides is rejected; each committed step counts for
 * the units after it ([20], [21], ADR 0008). It stops `Arrived` at speed 0 inside its target cell, where its
 * `fitRadius`, if any, fits. Rejected steps up to `BLOCKED_REPATH_TICKS` make it stuck.
 */
export function moveUnits(registry: UnitTypeRegistry, state: SimState): void {
  const index = createUnitIndex(state.units.byId.values(), (unit) => registry[unit.typeId]!.collisionRadius);
  for (const unit of state.units.byId.values()) moveUnit(registry[unit.typeId]!, unit, state.factions[unit.factionId]!, state.grid, index);
}

function moveUnit(type: UnitType, unit: Unit, faction: Faction, grid: Grid, index: UnitIndex): void {
  const { weight, collisionRadius: r } = type;
  // The one collision check, for steps and probes alike ([20], [21]).
  const blocked = (p: Position) => hitsBlocking(grid, p, r) || index.overlapsUnit(p, r, unit.id);
  // Waypoint advance ([34]): a waypoint is passed once the sweep from here to the next one clears, on Terrain memory.
  const known = { bounds: grid, memory: faction.terrainMemory };
  while (unit.path.length > 1 && sweepClear(known, unit.position, centerOf(unit.path[1]!), r)) unit.path.shift();
  let desired = 0;
  if (unit.moveIntent) {
    const goal = centerOf(unit.path[0]!);
    const dx = goal.x - unit.position.x;
    const dz = goal.z - unit.position.z;
    // At the steering point itself there is no bearing: keep the Heading.
    const delta = dx === 0 && dz === 0 ? 0 : turnDelta(unit.heading, bearing(dx, dz));
    const rate = turnRate(weight);
    unit.heading = (unit.heading + Math.max(-rate, Math.min(rate, delta))) & (HEADING_STEPS - 1);
    // A roam (`useMaxSpeed: false`) is capped at ROAM_SPEED too ([58]); MAX_STEP still bounds every step (ADR 0008).
    const cap = Math.min(maxSpeed(type, unit, faction), MAX_STEP, unit.moveIntent.useMaxSpeed === false ? ROAM_SPEED : MAX_STEP);
    desired = Math.min(brakingLimit(dx * dx + dz * dz, decel(weight), cap), turnLimit(Math.abs(delta), cap, stopTurnAngle(weight)));
    desired = obstacleLimit(unit, desired, decel(weight), blocked);
  }
  unit.speed = unit.speed < desired ? Math.min(desired, unit.speed + accel(weight)) : Math.max(desired, unit.speed - decel(weight));
  const { dx, dz } = displacement(unit.speed, unit.heading);
  const end = position(unit.position.x + dx, unit.position.z + dz);
  // Rejected: Position kept, speed 0; the turn stands. A speed-0 step ends where the unit stands, so it commits.
  if (blocked(end)) {
    unit.speed = 0;
    // Stuck ([19], [34]): the Pathing phase re-paths it next Tick.
    if (++unit.blockedTicks === BLOCKED_REPATH_TICKS) unit.repathPending = true;
  } else {
    index.move(unit, end);
    unit.blockedTicks = 0;
  }
  const intent = unit.moveIntent;
  const here = cellOf(unit.position);
  // With fitRadius, arriving also needs that circle clear of Blocking cells ([21]): walls only, on the live Grid.
  const fits = intent?.fitRadius === undefined || !hitsBlocking(grid, unit.position, intent.fitRadius);
  if (intent && unit.speed === 0 && here.i === intent.target.i && here.j === intent.target.j && fits) {
    unit.moveIntent = null;
    unit.path = [];
    unit.moveOutcome = MoveOutcome.Arrived;
  }
}

/** The type's `maxSpeed` for `unit`; throws unless it is an integer ≥ 0. */
export function maxSpeed(type: UnitType, unit: Unit, faction: Faction): number {
  const value = type.maxSpeed(unit, faction);
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`unitTypes.${type.id}.maxSpeed: expected an integer ≥ 0, got ${value}`);
  return value;
}

/**
 * How far a unit moving at `speed` travels before it stands still, slowing by `braking` each Tick: this Tick's step
 * included, so `speed + (speed − braking) + …` over its positive terms.
 */
function stoppingDistance(speed: number, braking: number): number {
  const ticks = Math.ceil(speed / braking);
  return ticks * speed - (braking * ticks * (ticks - 1)) / 2;
}

/** The highest speed up to `cap` that can still stop within distance √`distSq` ([19]); squares, so no square root. */
function brakingLimit(distSq: number, braking: number, cap: number): number {
  let low = 0;
  let high = cap;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const stop = stoppingDistance(mid, braking);
    if (stop * stop <= distSq) low = mid;
    else high = mid - 1;
  }
  return low;
}

/**
 * Anticipation ([19]): `desired`, lowered to the braking limit for the first probe along Heading that collides.
 * Probes sit every PROBE_STEP while short of the stopping distance from `desired`: a hit at or past it can't lower it.
 */
function obstacleLimit(unit: Unit, desired: number, braking: number, blocked: (p: Position) => boolean): number {
  const stopping = stoppingDistance(desired, braking);
  for (let d = PROBE_STEP; d < stopping; d += PROBE_STEP) {
    const { dx, dz } = displacement(d, unit.heading);
    if (blocked(position(unit.position.x + dx, unit.position.z + dz))) return brakingLimit(d * d, braking, desired);
  }
  return desired;
}

/** `cap` at a straight-ahead target, falling linearly to 0 at `stopAngle` and beyond ([19]): a sharp turn brakes. */
function turnLimit(absDelta: number, cap: number, stopAngle: number): number {
  return absDelta >= stopAngle ? 0 : Math.floor((cap * (stopAngle - absDelta)) / stopAngle);
}
