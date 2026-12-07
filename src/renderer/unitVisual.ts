import type { Mesh, Scene } from '@babylonjs/core';

/** How a type moves on screen ([39]): Hop types hop, Roll types slide upright. */
export enum Motion {
  Hop = 'Hop',
  Roll = 'Roll',
}

/**
 * A UnitType's appearance, paired to it by UnitTypeId ([29], ADR 0004). `createMesh` builds one mesh,
 * synchronously, from geometric shapes. Its X/Z footprint lies inside the radius-1 circle, with its
 * origin at the footprint centre, its base at Y = 0 and its front toward +X. All of it fills.
 */
export interface UnitTypeVisual {
  readonly id: string;
  createMesh(scene: Scene): Mesh;
  readonly motion: Motion;
}

/** Keyed by the same UnitTypeId as the UnitType registry. Never loaded by a headless run. */
export type UnitTypeVisualRegistry = Readonly<Record<string, UnitTypeVisual>>;
