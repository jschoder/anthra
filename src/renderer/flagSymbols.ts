import { FlagKind } from '../sim/flags';

/** A point of a symbol outline: x to the right, y up. */
export type SymbolPoint = readonly [number, number];

/** A filled outline less its holes. A symbol's parts are drawn one over the other. */
export interface SymbolPart {
  readonly outline: readonly SymbolPoint[];
  readonly holes: readonly (readonly SymbolPoint[])[];
}

// The flat kind symbols signed off in the flag2 prototype ([44]): cut-outs, with inner detail cut
// through, never raised. The outlines are the prototype's.
const arc = (cx: number, cy: number, r: number, a0: number, a1: number, n: number): SymbolPoint[] =>
  Array.from({ length: n + 1 }, (_, k) => {
    const a = a0 + ((a1 - a0) * k) / n;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });
const circle = (cx: number, cy: number, r: number, n: number) => arc(cx, cy, r, 0, 2 * Math.PI, n).slice(0, n);
const rect = (x0: number, y0: number, x1: number, y1: number): SymbolPoint[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];
const roundedRect = (x0: number, y0: number, x1: number, y1: number, r: number): SymbolPoint[] => [
  ...arc(x1 - r, y0 + r, r, -Math.PI / 2, 0, 3),
  ...arc(x1 - r, y1 - r, r, 0, Math.PI / 2, 3),
  ...arc(x0 + r, y1 - r, r, Math.PI / 2, Math.PI, 3),
  ...arc(x0 + r, y0 + r, r, Math.PI, 1.5 * Math.PI, 3),
];
const solid = (outline: readonly SymbolPoint[], ...holes: (readonly SymbolPoint[])[]): SymbolPart => ({ outline, holes });

/** Sword, point down, with a flat guard, grip and pommel, 10 % wider than drawn here. */
function sword(): SymbolPart[] {
  const wide = (pts: SymbolPoint[]) => pts.map(([x, y]): SymbolPoint => [x * 1.1, y]);
  const half = 0.17 / 2;
  const blade: SymbolPoint[] = [
    [0, 0],
    [half, 0.22],
    [half, 0.72],
    [-half, 0.72],
    [-half, 0.22],
  ];
  return [blade, roundedRect(-0.24, 0.71, 0.24, 0.82, 0.05), rect(-0.05, 0.8, 0.05, 0.96), circle(0, 1.02, 0.075, 14)].map((part) => solid(wide(part)));
}

/** Heater shield outline: flat top, straight upper sides, lower sides curving in to a point. */
function heater(): SymbolPoint[] {
  const [halfWidth, curveTop] = [0.42, 0.55];
  const bottom = (x: number) => curveTop * (1 - Math.sqrt(1 - Math.abs(x) / halfWidth));
  const pts: SymbolPoint[] = [];
  for (let k = 0; k <= 6; k++) pts.push([(halfWidth * k) / 6, bottom((halfWidth * k) / 6)]);
  pts.push([halfWidth, 0.78]);
  for (let k = 0; k <= 8; k++) pts.push([halfWidth - (2 * halfWidth * k) / 8, 1]);
  pts.push([-halfWidth, 0.78]);
  for (let k = 6; k > 0; k--) pts.push([(-halfWidth * k) / 6, bottom((-halfWidth * k) / 6)]);
  return pts;
}

/** Heater shield with a rim: the rim, then the face inside it. */
function shield(): SymbolPart[] {
  const shrunk = (s: number) => heater().map(([x, y]): SymbolPoint => [x * s, 0.55 + (y - 0.55) * s]);
  return [solid(heater(), shrunk(0.84)), solid(shrunk(0.74))];
}

/** Speech bubble with three dots cut through, and its tail. */
function speech(): SymbolPart[] {
  const bubble = circle(0, 0.6, 1, 32).map(([x, y]): SymbolPoint => [x * 0.5, 0.6 + (y - 0.6) * 0.36]);
  const tail: SymbolPoint[] = [
    [-0.22, 0.34],
    [-0.34, 0],
    [0.04, 0.29],
  ];
  return [solid(bubble, ...[-0.22, 0, 0.22].map((x) => circle(x, 0.6, 0.06, 10))), solid(tail)];
}

/** Eye: an almond with the iris ring and pupil cut through. */
function eye(): SymbolPart[] {
  const upper = Array.from({ length: 13 }, (_, k): SymbolPoint => [-0.5 + k / 12, 0.5 + 0.3 * Math.sin((Math.PI * k) / 12)]);
  const lower = upper.slice(1, -1).reverse().map(([x, y]): SymbolPoint => [x, 1 - y]);
  return [solid([...upper, ...lower], circle(0, 0.5, 0.22, 16)), solid(circle(0, 0.5, 0.17, 16), circle(0, 0.5, 0.07, 10))];
}

/** The larger of a symbol's width and height: 1 for every kind, the sword allowed 10 % taller. */
const EXTENT: Readonly<Record<FlagKind, number>> = {
  [FlagKind.Attack]: 1.1,
  [FlagKind.Guard]: 1,
  [FlagKind.Persuade]: 1,
  [FlagKind.Explore]: 1,
};

/** `parts` scaled to `extent` as the larger of width and height, and centred on (0, 0.5). */
function normalised(parts: readonly SymbolPart[], extent: number): SymbolPart[] {
  const pts = parts.flatMap((p) => p.outline);
  const [x0, x1] = [Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[0]))];
  const [y0, y1] = [Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[1]))];
  const s = extent / Math.max(x1 - x0, y1 - y0);
  const fit = (ring: readonly SymbolPoint[]) => ring.map(([x, y]): SymbolPoint => [(x - (x0 + x1) / 2) * s, 0.5 + (y - (y0 + y1) / 2) * s]);
  return parts.map((p) => ({ outline: fit(p.outline), holes: p.holes.map(fit) }));
}

/**
 * Each kind's flat symbol ([44]), in one shared box: centred on (0, 0.5), its larger side 1 (the
 * sword's 1.1). Attack = sword, Guard = heater shield with a rim, Persuade = speech bubble, Explore = eye.
 */
export const FLAG_SYMBOLS: Readonly<Record<FlagKind, readonly SymbolPart[]>> = {
  [FlagKind.Attack]: normalised(sword(), EXTENT[FlagKind.Attack]),
  [FlagKind.Guard]: normalised(shield(), EXTENT[FlagKind.Guard]),
  [FlagKind.Persuade]: normalised(speech(), EXTENT[FlagKind.Persuade]),
  [FlagKind.Explore]: normalised(eye(), EXTENT[FlagKind.Explore]),
};
