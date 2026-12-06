/** Sub-units per world unit (= per Cell). ADR 0001. */
export const SUB_UNITS = 1000;

declare const positionBrand: unique symbol;
declare const cellBrand: unique symbol;

/** A point in fixed-point sub-units on the X/Z ground plane. Built only through `position`. */
export type Position = { readonly x: number; readonly z: number; readonly [positionBrand]: true };

/** A grid Cell index pair; Cell (i, j) spans [i, i+1) × [j, j+1). Built only through `cell`. */
export type Cell = { readonly i: number; readonly j: number; readonly [cellBrand]: true };

function safeInteger(value: number, what: string): number {
  if (!Number.isSafeInteger(value)) throw new Error(`${what} must be a safe integer, got ${value}`);
  return value;
}

export function position(x: number, z: number): Position {
  return { x: safeInteger(x, 'Position.x'), z: safeInteger(z, 'Position.z') } as Position;
}

export function cell(i: number, j: number): Cell {
  return { i: safeInteger(i, 'Cell.i'), j: safeInteger(j, 'Cell.j') } as Cell;
}

/** Floor division by SUB_UNITS toward −∞, exact for every safe integer. */
function floorDiv(sub: number): number {
  const rem = sub % SUB_UNITS;
  const quotient = (sub - rem) / SUB_UNITS;
  return rem < 0 ? quotient - 1 : quotient;
}

/** The one Cell containing a point. */
export function cellOf(p: Position): Cell {
  return cell(floorDiv(p.x), floorDiv(p.z));
}

/** The centre point of a Cell. */
export function centerOf(c: Cell): Position {
  return position(SUB_UNITS * c.i + SUB_UNITS / 2, SUB_UNITS * c.j + SUB_UNITS / 2);
}

/** Rounds half away from zero (JS `Math.round` rounds half toward +∞). Never returns −0. */
export function roundHalfAwayFromZero(v: number): number {
  const magnitude = Math.round(Math.abs(v));
  return (v < 0 ? -magnitude : magnitude) + 0;
}

