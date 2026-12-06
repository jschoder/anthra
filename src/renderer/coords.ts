import { type Position, SUB_UNITS, position, roundHalfAwayFromZero } from '../sim/coords';

/** Sim/Render boundary: a float world point (e.g. a pick point) becomes a Position at once. */
export function positionFromWorld(x: number, z: number): Position {
  return position(roundHalfAwayFromZero(x * SUB_UNITS), roundHalfAwayFromZero(z * SUB_UNITS));
}

/** Sim/Render boundary: a Position as float world units. */
export function worldOf(p: Position): { x: number; z: number } {
  return { x: p.x / SUB_UNITS, z: p.z / SUB_UNITS };
}
