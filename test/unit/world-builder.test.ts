import { expect, test } from 'vitest';
import { cell } from '../../src/sim/coords';
import { cellAt } from '../../src/sim/grid';
import { level } from '../fixtures/world';

test('T13.6 the world builder reads string k as X = k and character m as Z = m', () => {
  const { grid } = level(['..#.', '....']);
  expect(grid.width).toBe(2);
  expect(grid.depth).toBe(4);
  const blocking: [number, number][] = [];
  for (let i = 0; i < grid.width; i++) {
    for (let j = 0; j < grid.depth; j++) {
      if (cellAt(grid, cell(i, j)).height >= 1) blocking.push([i, j]);
    }
  }
  expect(blocking).toEqual([[0, 2]]);
});
