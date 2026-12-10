import { SUB_UNITS } from '../sim/coords';
import type { ObservableUnit } from '../sim/view';
import { HEADING_STEPS, type UnitId } from '../sim/unit';
import type { UnitType } from '../sim/unitType';
import type { FactionColours, Rgb } from './factionColour';

/** One unit as the Renderer draws it this frame: world units, Renderer floats. */
export interface DrawnUnit {
  readonly id: UnitId;
  readonly typeId: string;
  readonly x: number;
  /** Height of the mesh base above the floor: the Hop's ([39]), 0 at rest, below 0 for a sinking Corpse ([40]). */
  readonly y: number;
  readonly z: number;
  /** A binary angle, as Heading ([13], ADR 0006). */
  readonly heading: number;
  /** The mesh's uniform scale: `collisionRadius / 1000` ([29]). */
  readonly scale: number;
  readonly colour: Rgb;
  /** Health / MaxHealth: 0 shows no faction colour, 1 no empty part ([27]). */
  readonly fill: number;
  /**
   * The Slosh ([39]): the fill line is the plane `h = fill + tiltX·x + tiltZ·z`, in the mesh's own
   * normalised coordinates (front +X). `|(tiltX, tiltZ)|` ≤ `min(fill, 1 − fill)`.
   */
  readonly tiltX: number;
  readonly tiltZ: number;
  /** How far through its sink a Corpse is, in [0, 1] ([40]): its shell greys out to the lit floor and fades, its shadow with it. 0 for a living unit. */
  readonly sink: number;
  /**
   * Mid-Morph ([35]): the type it morphs from, whose mesh dither-fades out as this type's fades in at the same
   * scale, and how far the cross-fade is, in [0, 1). null otherwise.
   */
  readonly morph: { readonly fromTypeId: string; readonly share: number } | null;
}

/** Floats per instance in the thin-instance matrix buffer. */
export const INSTANCE_MATRIX_STRIDE = 16;
/** Floats per instance in the `unitData` buffer: rgb = Faction colour, a = fill. */
export const INSTANCE_DATA_STRIDE = 4;
/** Floats per instance in the `unitTilt` buffer: the Slosh, (tiltX, tiltZ). */
export const INSTANCE_TILT_STRIDE = 2;
/** Floats per instance in the `unitSink` buffer: a Corpse's sink. */
export const INSTANCE_SINK_STRIDE = 1;
/** Floats per instance in the `unitDither` buffer: the part [lo, hi) of the 0–1 dither pattern the instance keeps. */
export const INSTANCE_DITHER_STRIDE = 2;

/** A view unit at rest, as drawn. Its colour comes from its current `factionId` through the table ([24]). */
export function drawnUnit(unit: ObservableUnit, type: UnitType, colourOf: FactionColours): DrawnUnit {
  return {
    id: unit.id,
    typeId: unit.typeId,
    x: unit.position.x / SUB_UNITS,
    y: 0,
    z: unit.position.z / SUB_UNITS,
    heading: unit.heading,
    scale: type.collisionRadius / SUB_UNITS,
    colour: colourOf(unit.factionId),
    fill: unit.health / unit.maxHealth,
    tiltX: 0,
    tiltZ: 0,
    sink: 0,
    morph: null,
  };
}

/**
 * Writes `unit` into slot `k` of the thin-instance buffers: as its own type's mesh, or, `fadingOut` mid-Morph, as
 * the mesh of the type it morphs from. The matrix is Babylon's layout (row vectors, translation last): scale, then
 * a turn about Y that takes the mesh front (+X) toward +Z as Heading grows, then the move to the unit's place.
 * Mid-Morph the new mesh keeps the dither pattern's first `share` and the old one the rest, so that each pixel
 * shows one of them ([35]).
 */
export function writeInstance(
  unit: DrawnUnit,
  fadingOut: boolean,
  matrices: Float32Array,
  data: Float32Array,
  tilts: Float32Array,
  sinks: Float32Array,
  dithers: Float32Array,
  k: number,
): void {
  const angle = (unit.heading * 2 * Math.PI) / HEADING_STEPS;
  const c = Math.cos(angle) * unit.scale;
  const s = Math.sin(angle) * unit.scale;
  matrices.set([
    c, 0, s, 0,
    0, unit.scale, 0, 0,
    -s, 0, c, 0,
    unit.x, unit.y, unit.z, 1,
  ], k * INSTANCE_MATRIX_STRIDE);
  data.set([...unit.colour, unit.fill], k * INSTANCE_DATA_STRIDE);
  tilts.set([unit.tiltX, unit.tiltZ], k * INSTANCE_TILT_STRIDE);
  sinks[k * INSTANCE_SINK_STRIDE] = unit.sink;
  const share = unit.morph?.share ?? 1;
  dithers.set(fadingOut ? [share, 1] : [0, share], k * INSTANCE_DITHER_STRIDE);
}
