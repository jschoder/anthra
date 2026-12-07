import { describe, expect, test } from 'vitest';
import { circleHitsCell, hitsBlocking, unitsOverlap } from '../../src/sim/collision';
import { cell, position } from '../../src/sim/coords';
import { MAX_RADIUS } from '../../src/sim/unitType';
import { level } from '../fixtures/world';

describe('collision predicates', () => {
  test('T20.1 unit vs unit: dist² = (rA+rB)² is legal, and (rA+rB)² − 1 collides', () => {
    // rA + rB = 17: 8² + 15² = 289 = 17², and 12² + 12² = 288 = 17² − 1.
    const a = position(5000, 5000);
    expect(unitsOverlap(a, 8, position(5000 + 8, 5000 - 15), 9)).toBe(false);
    expect(unitsOverlap(a, 8, position(5000 - 12, 5000 + 12), 9)).toBe(true);
    expect(unitsOverlap(position(5000 - 12, 5000 + 12), 9, a, 8)).toBe(true);
  });

  // Cell (2, 3) spans x ∈ [2000, 3000], z ∈ [3000, 4000].
  const wall = cell(2, 3);

  test('T21.1 unit vs cell at a face: dist² = r² is legal, and r² − 1 collides', () => {
    // At a face the distance is one axis, so r = 1 is the radius where r² − 1 is reachable.
    expect(circleHitsCell(position(2000 - 1, 3500), 1, wall)).toBe(false);
    expect(circleHitsCell(position(2000, 3500), 1, wall)).toBe(true);
    for (const r of [1, 17, MAX_RADIUS]) {
      const faces: [number, number][] = [
        [2000 - r, 3500], // −X face
        [3000 + r, 3500], // +X face
        [2500, 3000 - r], // −Z face
        [2500, 4000 + r], // +Z face
      ];
      for (const [x, z] of faces) {
        expect(circleHitsCell(position(x, z), r, wall), `r ${r} at (${x}, ${z})`).toBe(false);
        const inward = position(x + Math.sign(2500 - x), z + Math.sign(3500 - z));
        expect(circleHitsCell(inward, r, wall), `r ${r} one step in from (${x}, ${z})`).toBe(true);
      }
    }
  });

  test('T21.2 unit vs cell on a diagonal approach to a corner: dist² = r² is legal, and r² − 1 collides', () => {
    // r = 17: 8² + 15² = 289 = r², and 12² + 12² = 288 = r² − 1, at each of the four corners.
    const corners: [number, number, number, number][] = [
      [2000, 3000, -1, -1],
      [3000, 3000, 1, -1],
      [2000, 4000, -1, 1],
      [3000, 4000, 1, 1],
    ];
    for (const [cx, cz, sx, sz] of corners) {
      expect(circleHitsCell(position(cx + 8 * sx, cz + 15 * sz), 17, wall)).toBe(false);
      expect(circleHitsCell(position(cx + 15 * sx, cz + 8 * sz), 17, wall)).toBe(false);
      expect(circleHitsCell(position(cx + 12 * sx, cz + 12 * sz), 17, wall)).toBe(true);
    }
  });

  test('T21.3 off-map: a unit at the map edge is blocked exactly as at an interior wall', () => {
    // 3×3, one interior wall at Cell (1, 1); its −X face is x = 1000.
    const { grid } = level(['...', '.#.', '...']);
    for (const r of [1, 17, MAX_RADIUS]) {
      for (const d of [r - 1, r]) {
        const interior = hitsBlocking(grid, position(1000 - d, 1500), r);
        expect(interior, `interior wall, r ${r}, distance ${d}`).toBe(d < r);
        const edges = [position(d, 1500), position(3000 - d, 1500), position(1500, d), position(1500, 3000 - d)];
        for (const p of edges) expect(hitsBlocking(grid, p, r), `edge at (${p.x}, ${p.z}), r ${r}`).toBe(interior);
      }
    }
    expect(hitsBlocking(grid, position(500, 500), MAX_RADIUS)).toBe(false);
  });
});
