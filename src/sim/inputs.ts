import { checkedCell, fail, fields, plainData, sameShape, unitTypeId } from './behaviour';
import type { FactionId } from './config';
import { FlagKind, FlagVolume, killFlags, sameAnchor } from './flags';
import { onMap } from './grid';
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
 * checked and applied one at a time. An invalid input throws an InvalidInputError, or with a callback is dropped,
 * changes nothing and is reported to it.
 */
export function applyInputs(
  registry: UnitTypeRegistry,
  state: SimState,
  inputsByFaction: InputsByFaction,
  onInvalid: OnInvalidInput,
): void {
  for (const factionId of [...inputsByFaction.keys()].sort((a, b) => a - b)) {
    for (const [k, input] of inputsByFaction.get(factionId)!.entries()) {
      try {
        checkInput(registry, state, factionId, input, `faction ${factionId}'s inputs[${k}]`);
      } catch (error) {
        if (onInvalid === 'throw') throw new InvalidInputError(factionId, (error as Error).message);
        onInvalid(factionId, k);
        continue;
      }
      applyInput(registry, state, factionId, input);
    }
  }
}

/**
 * Throws unless `input` is a well-formed Player input for player faction `factionId` in `state` as the inputs before
 * it left it. Neutral has no Player ([23]).
 */
function checkInput(registry: UnitTypeRegistry, state: SimState, factionId: FactionId, input: unknown, path: string): void {
  const playerFactions = state.factions.length - 1;
  if (!Number.isInteger(factionId) || factionId < 1 || factionId > playerFactions) {
    fail(path, `a player faction 1..${playerFactions}`, factionId);
  }
  const r = fields(input, path, ['kind', 'typeId', 'doctrine', 'tech', 'flagKind', 'volume', 'anchor', 'flagId']);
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
    case 'placeFlag':
      fields(input, path, ['kind', 'flagKind', 'volume', 'anchor']);
      oneOf(r.flagKind, Object.values(FlagKind), `${path}.flagKind`);
      oneOf(r.volume, Object.values(FlagVolume), `${path}.volume`);
      checkAnchor(state, factionId, r.flagKind as FlagKind, r.anchor, `${path}.anchor`);
      return;
    case 'removeFlag':
      fields(input, path, ['kind', 'flagId']);
      if (!state.factions[factionId]!.flags.some((flag) => flag.id === r.flagId)) {
        fail(`${path}.flagId`, `a FlagId of one of faction ${factionId}'s Flags`, r.flagId);
      }
      return;
    default:
      fail(`${path}.kind`, 'doctrine, tech, placeFlag or removeFlag', r.kind);
  }
}

/** Only a Guard Flag may anchor to a unit, and only to an own one; a Cell anchor must be explored ([44]). */
function checkAnchor(state: SimState, factionId: FactionId, kind: FlagKind, anchor: unknown, path: string): void {
  if (typeof anchor === 'number') {
    if (kind !== FlagKind.Guard) fail(path, 'a Cell (only a Guard Flag may anchor to a unit)', anchor);
    if (state.units.byId.get(anchor)?.factionId !== factionId) fail(path, `a UnitId of faction ${factionId}`, anchor);
    return;
  }
  const c = checkedCell(anchor, path);
  const { depth } = state.grid;
  if (!onMap(state.grid, c) || !state.factions[factionId]!.terrainMemory.explored[c.i * depth + c.j]) {
    throw new Error(`${path}: expected a Cell faction ${factionId} has explored, got (${c.i}, ${c.j})`);
  }
}

function oneOf(value: unknown, values: readonly string[], path: string): void {
  if (!values.includes(value as string)) fail(path, `one of ${values.join(', ')}`, value);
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
  if (input.kind === 'placeFlag') {
    const { flagKind: kind, volume, anchor } = input;
    killFlags(state, (flag) => flag.factionId === factionId && sameAnchor(flag.anchor, anchor));
    faction.flags.push({ id: ++state.lastFlagId, factionId, kind, volume, anchor: structuredClone(anchor) });
    return;
  }
  if (input.kind === 'removeFlag') {
    killFlags(state, (flag) => flag.id === input.flagId);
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
