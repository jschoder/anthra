import { type Cell, type Position, cell } from './coords';
import { onMap } from './grid';
import { TRAIT_MAX, TRAIT_NAMES, type Traits } from './traits';
import { HEADING_STEPS, type Heading, type UnitId, type UnitState } from './unit';
import { MAX_RADIUS, type UnitType, type UnitTypeRegistry } from './unitType';
import type { BehaviourView, FlagView, ViewUnit } from './view';

/**
 * A UnitType's one shared, stateless Behaviour ([22]). `update` reads its unit and the start-of-Tick view,
 * mutates nothing, and returns what the unit wants; the engine commits every result after all Behaviours have run.
 * `considerFlag` says whether the unit accepts `flag`'s Recruitment, from its faction's view at its first ask in the
 * Recruitment phase; it too mutates nothing.
 */
export interface Behaviour {
  update(unit: Readonly<ViewUnit>, view: BehaviourView): BehaviourResult;
  considerFlag(unit: Readonly<ViewUnit>, flag: FlagView, view: BehaviourView): boolean;
}

/** Integer path costs a Behaviour picks per MoveIntent ([34]): `fogCost ≥ 1`, `dangerCost ≥ 0`, `crowdCost ≥ 0`. */
export interface PathStyle {
  readonly fogCost: number;
  readonly dangerCost: number;
  readonly crowdCost: number;
}

/**
 * Where a unit wants to go ([19], [21]). With `fitRadius`, arriving also needs that circle clear of Blocking cells.
 * With `useMaxSpeed: false` the unit moves at most `ROAM_SPEED` ([58]); absent means `true`.
 */
export interface MoveIntent {
  readonly target: Cell;
  readonly style: PathStyle;
  readonly fitRadius?: number;
  readonly useMaxSpeed?: boolean;
}

/** Damage or heal another unit (or itself) by `amount ≥ 1` ([49]). Only damage is hostile. */
export interface HealthEffect {
  readonly kind: 'damage' | 'heal';
  readonly target: UnitId;
  readonly amount: number;
}

/** A new unit of the emitter's faction at exactly `position`, if it fits ([35], [42]). */
export interface SpawnEffect {
  readonly kind: 'spawn';
  readonly typeId: string;
  readonly position: Position;
  readonly heading?: Heading;
  /** Handed over instead of rolled: a full set. */
  readonly traits?: Traits;
}

/** Set an on-map Cell's height to 0 or 1 ([48]). */
export interface TerrainEffect {
  readonly kind: 'terrain';
  readonly cell: Cell;
  readonly height: 0 | 1;
}

/** The Effect catalogue ([49]), resolved in (emitter UnitId, index) order. */
export type Effect = HealthEffect | SpawnEffect | TerrainEffect;

/** What a Behaviour returns. An omitted field changes nothing. */
export interface BehaviourResult {
  /** The unit's new UnitState: the same top-level fields as its type's `initialState()`. */
  readonly state?: UnitState;
  /** A new intent, or null to cancel. */
  readonly moveIntent?: MoveIntent | null;
  readonly leaveFlag?: true;
  /** End the unit's assigned Flag ([44]). */
  readonly completeFlag?: true;
  /** Conversion to Neutral ([23]). */
  readonly convertToNeutral?: true;
  /** Morph into this UnitType ([35]). */
  readonly morph?: string;
  readonly effects?: readonly Effect[];
}

/** What a result is checked against: the Match's registry, the unit's UnitType, the map's size and the highest UnitId. */
export interface ResultContext {
  readonly registry: UnitTypeRegistry;
  readonly type: UnitType;
  readonly bounds: { readonly width: number; readonly depth: number };
  /** The highest UnitId ever assigned: a damage or heal target above it is malformed ([49]). */
  readonly lastUnitId: UnitId;
}

const RESULT_FIELDS = ['state', 'moveIntent', 'leaveFlag', 'completeFlag', 'convertToNeutral', 'morph', 'effects'];
const TRUE_FIELDS = ['leaveFlag', 'completeFlag', 'convertToNeutral'];

/**
 * Returns `result` if it is a well-formed BehaviourResult for a unit of `context.type`; otherwise throws, naming
 * the first malformed field under `path`. `state` must hold its type's `initialState()` fields, each plain data
 * under the value rule ([18]). A crown's result holds no `moveIntent`, `convertToNeutral` or `morph`, and no Spawn or
 * Morph makes a crown ([59]). Range and Line of sight are the Behaviour's contract, not checked here ([49]).
 */
export function validateResult(result: unknown, context: ResultContext, path = 'result'): BehaviourResult {
  const r = fields(result, path, RESULT_FIELDS);
  if (context.type.crown) {
    if (r.moveIntent !== undefined) fail(`${path}.moveIntent`, "none (a crown's MoveIntent comes from its Player)", r.moveIntent);
    if (r.convertToNeutral !== undefined) fail(`${path}.convertToNeutral`, 'none (a crown never converts)', r.convertToNeutral);
    if (r.morph !== undefined) fail(`${path}.morph`, 'none (a crown never morphs)', r.morph);
  }
  if (r.state !== undefined) sameShape(r.state, context.type.initialState(), `${path}.state`);
  if (r.moveIntent !== undefined && r.moveIntent !== null) moveIntent(r.moveIntent, `${path}.moveIntent`);
  for (const name of TRUE_FIELDS) if (r[name] !== undefined && r[name] !== true) fail(`${path}.${name}`, 'true', r[name]);
  if (r.morph !== undefined) noCrownTypeId(r.morph, `${path}.morph`, context.registry);
  if (r.effects !== undefined) {
    if (!Array.isArray(r.effects)) fail(`${path}.effects`, 'an array', r.effects);
    r.effects.forEach((e, k) => effect(e, `${path}.effects[${k}]`, context));
  }
  return result as BehaviourResult;
}

function moveIntent(value: unknown, path: string): void {
  const intent = fields(value, path, ['target', 'style', 'fitRadius', 'useMaxSpeed']);
  checkedCell(intent.target, `${path}.target`);
  const style = fields(intent.style, `${path}.style`, ['fogCost', 'dangerCost', 'crowdCost']);
  atLeast(style.fogCost, `${path}.style.fogCost`, 1);
  atLeast(style.dangerCost, `${path}.style.dangerCost`, 0);
  atLeast(style.crowdCost, `${path}.style.crowdCost`, 0);
  if (intent.fitRadius !== undefined) intIn(intent.fitRadius, `${path}.fitRadius`, 1, MAX_RADIUS);
  if (intent.useMaxSpeed !== undefined && typeof intent.useMaxSpeed !== 'boolean') fail(`${path}.useMaxSpeed`, 'a boolean', intent.useMaxSpeed);
}

function effect(value: unknown, path: string, context: ResultContext): void {
  if (!isRecord(value)) fail(path, 'a plain record', value);
  switch (value.kind) {
    case 'damage':
    case 'heal': {
      const e = fields(value, path, ['kind', 'target', 'amount']);
      intIn(e.target, `${path}.target`, 1, context.lastUnitId, `an assigned UnitId in 1..${context.lastUnitId}`);
      atLeast(e.amount, `${path}.amount`, 1);
      return;
    }
    case 'spawn': {
      const e = fields(value, path, ['kind', 'typeId', 'position', 'heading', 'traits']);
      noCrownTypeId(e.typeId, `${path}.typeId`, context.registry);
      const position = fields(e.position, `${path}.position`, ['x', 'z']);
      safeInteger(position.x, `${path}.position.x`);
      safeInteger(position.z, `${path}.position.z`);
      if (e.heading !== undefined) intIn(e.heading, `${path}.heading`, 0, HEADING_STEPS - 1);
      if (e.traits !== undefined) {
        const traits = fields(e.traits, `${path}.traits`, TRAIT_NAMES);
        for (const name of TRAIT_NAMES) intIn(traits[name], `${path}.traits.${name}`, 0, TRAIT_MAX);
      }
      return;
    }
    case 'terrain': {
      const e = fields(value, path, ['kind', 'cell', 'height']);
      const c = checkedCell(e.cell, `${path}.cell`);
      if (!onMap(context.bounds, c)) throw new Error(`${path}.cell: expected an on-map cell, got (${c.i}, ${c.j})`);
      intIn(e.height, `${path}.height`, 0, 1);
      return;
    }
    default:
      fail(`${path}.kind`, 'damage, heal, spawn or terrain', value.kind);
  }
}

export function checkedCell(value: unknown, path: string): Cell {
  const c = fields(value, path, ['i', 'j']);
  return cell(safeInteger(c.i, `${path}.i`), safeInteger(c.j, `${path}.j`));
}

export function unitTypeId(value: unknown, path: string, registry: UnitTypeRegistry): void {
  if (typeof value !== 'string' || !Object.hasOwn(registry, value)) fail(path, 'a UnitTypeId of the registry', value);
}

/** A UnitTypeId of the registry whose type is no crown: no Spawn or Morph makes one ([59]). */
function noCrownTypeId(value: unknown, path: string, registry: UnitTypeRegistry): void {
  unitTypeId(value, path, registry);
  if (registry[value as string]!.crown) fail(path, 'a UnitTypeId of a type that is no crown', value);
}

/** Throws unless `value` is a plain record with exactly `like`'s top-level fields, each plain data: a UnitState or a Doctrine. */
export function sameShape(value: unknown, like: object, path: string): void {
  const names = Object.keys(like);
  const record = fields(value, path, names);
  for (const name of names) plainData(record[name], `${path}.${name}`);
}

/** The value rule ([18]): safe integers, booleans, strings and null, in plain records and arrays. */
export function plainData(value: unknown, path: string): void {
  if (value === null || typeof value === 'boolean' || typeof value === 'string' || Number.isSafeInteger(value)) return;
  if (Array.isArray(value)) value.forEach((v, k) => plainData(v, `${path}[${k}]`));
  else if (isRecord(value)) for (const [k, v] of Object.entries(value)) plainData(v, `${path}.${k}`);
  else fail(path, 'plain data (safe integers, booleans, strings, null, plain records and arrays)', value);
}

/** `value` as a plain record whose own fields are all among `names`. */
export function fields(value: unknown, path: string, names: readonly string[]): Record<string, unknown> {
  if (!isRecord(value)) fail(path, 'a plain record', value);
  for (const key of Object.keys(value)) {
    if (!names.includes(key)) fail(`${path}.${key}`, `no such field (only ${names.join(', ')})`, value[key]);
  }
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function intIn(value: unknown, path: string, min: number, max: number, expected = `an integer in ${min}..${max}`): number {
  if (!Number.isSafeInteger(value) || (value as number) < min || (value as number) > max) fail(path, expected, value);
  return value as number;
}

function atLeast(value: unknown, path: string, min: number): number {
  return intIn(value, path, min, Number.MAX_SAFE_INTEGER, `an integer ≥ ${min}`);
}

function safeInteger(value: unknown, path: string): number {
  return intIn(value, path, Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, 'a safe integer');
}

export function fail(path: string, expected: string, value: unknown): never {
  throw new Error(`${path}: expected ${expected}, got ${show(value)}`);
}

function show(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'function') return 'a function';
  if (Array.isArray(value)) return 'an array';
  if (typeof value === 'object' && value !== null) return 'an object';
  return String(value);
}
