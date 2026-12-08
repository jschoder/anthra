import { fail, fields, plainData, sameShape, unitTypeId } from './behaviour';
import type { FactionId } from './config';
import type { InputsByFaction, OnInvalidInput, PlayerInput, SimState } from './match';
import { maxSpeed } from './movement';
import type { UnitTypeRegistry } from './unitType';

/** An invalid Player input of faction `factionId`: headless, an AI bug that aborts the run like a throw ([31]). */
export class InvalidInputError extends Error {
  readonly factionId: FactionId;
  constructor(factionId: FactionId, message: string) {
    super(message);
    this.factionId = factionId;
  }
}

/**
 * The Inputs phase ([30], [31]): the factions' inputs in ascending FactionId, each faction's in the order given, are
 * checked and applied one at a time. An invalid input throws an InvalidInputError, or with `'drop'` is dropped and
 * changes nothing.
 */
export function applyInputs(
  registry: UnitTypeRegistry,
  state: SimState,
  inputsByFaction: InputsByFaction,
  onInvalid: OnInvalidInput,
): void {
  const playerFactions = state.factions.length - 1;
  for (const factionId of [...inputsByFaction.keys()].sort((a, b) => a - b)) {
    for (const [k, input] of inputsByFaction.get(factionId)!.entries()) {
      try {
        checkInput(registry, playerFactions, factionId, input, `faction ${factionId}'s inputs[${k}]`);
      } catch (error) {
        if (onInvalid === 'drop') continue;
        throw new InvalidInputError(factionId, (error as Error).message);
      }
      applyInput(registry, state, factionId, input);
    }
  }
}

/** Throws unless `input` is a well-formed Player input for player faction `factionId`. Neutral has no Player ([23]). */
function checkInput(registry: UnitTypeRegistry, playerFactions: number, factionId: FactionId, input: unknown, path: string): void {
  if (!Number.isInteger(factionId) || factionId < 1 || factionId > playerFactions) {
    fail(path, `a player faction 1..${playerFactions}`, factionId);
  }
  const r = fields(input, path, ['kind', 'typeId', 'doctrine', 'tech']);
  switch (r.kind) {
    case 'doctrine':
      fields(input, path, ['kind', 'typeId', 'doctrine']);
      unitTypeId(r.typeId, `${path}.typeId`, registry);
      sameShape(r.doctrine, registry[r.typeId as string]!.defaultDoctrine(), `${path}.doctrine`);
      return;
    case 'tech':
      fields(input, path, ['kind', 'tech']);
      plainData(r.tech, `${path}.tech`);
      return;
    default:
      fail(`${path}.kind`, 'doctrine or tech', r.kind);
  }
}

/**
 * Applies a checked input. A Tech change, a revert included, brings the faction's units within their new limits at
 * once ([18], [23]): health and speed are clamped, never raised.
 */
function applyInput(registry: UnitTypeRegistry, state: SimState, factionId: FactionId, input: PlayerInput): void {
  const faction = state.factions[factionId]!;
  if (input.kind === 'doctrine') {
    faction.doctrine[input.typeId] = structuredClone(input.doctrine);
    return;
  }
  faction.tech = structuredClone(input.tech);
  for (const unit of state.units.byId.values()) {
    if (unit.factionId !== factionId) continue;
    const type = registry[unit.typeId]!;
    unit.health = Math.min(unit.health, type.maxHealth(faction));
    unit.speed = Math.min(unit.speed, maxSpeed(type, unit, faction));
  }
}
