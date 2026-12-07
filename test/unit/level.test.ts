import { describe, expect, test } from 'vitest';
import { SUB_UNITS, cell, cellOf, position } from '../../src/sim/coords';
import { MAX_HEIGHT, cellAt, height } from '../../src/sim/grid';
import { loadLevel } from '../../src/sim/level';

/** 3 wide (X), 2 deep (Z); cells[i][j] is Cell (i, j). */
const validJson = () => ({
  width: 3,
  depth: 2,
  cells: [
    [{ height: 0 }, { height: 1 }],
    [{ height: 0 }, { height: 0 }],
    [{ height: 2 }, { height: 0 }],
  ],
  playerFactions: 2,
});

const flat = (width: number, depth: number) => ({
  width,
  depth,
  cells: Array.from({ length: width }, () => Array.from({ length: depth }, () => ({ height: 0 }))),
  playerFactions: 0,
});

describe('level loader', () => {
  test('T14.1 a valid JSON level loads with its declared size and heights', () => {
    const level = loadLevel(JSON.parse(JSON.stringify(validJson())));
    expect(level.grid.width).toBe(3);
    expect(level.grid.depth).toBe(2);
    expect(level.playerFactions).toBe(2);
    expect(cellAt(level.grid, cell(0, 1)).height).toBe(1);
    expect(cellAt(level.grid, cell(1, 1)).height).toBe(0);
    expect(cellAt(level.grid, cell(2, 0)).height).toBe(2);
  });

  test('T14.2 cellAt reads edge cells, and one step beyond any edge has height 1', () => {
    // All in-bounds cells are height 0, so an edge read can't be confused with the off-map height.
    const { grid } = loadLevel(flat(3, 2));
    const { width, depth } = grid;
    for (const [i, j] of [[0, 0], [width - 1, 0], [0, depth - 1], [width - 1, depth - 1]] as const) {
      expect(cellAt(grid, cell(i, j)).height).toBe(0);
    }
    for (const [i, j] of [[-1, 0], [width, 0], [0, -1], [0, depth], [width, depth], [-1, -1]] as const) {
      expect(cellAt(grid, cell(i, j)).height).toBe(1);
    }
  });

  test('T13.3 cellOf(W·1000) is Cell W, which cellAt reads as off-map', () => {
    const { grid } = loadLevel(flat(3, 2));
    const edge = cellOf(position(grid.width * SUB_UNITS, 0));
    expect(edge).toEqual(cell(grid.width, 0));
    expect(cellAt(grid, edge).height).toBe(1);
  });

  describe('T13.7 width and depth must be 1–4096', () => {
    for (const size of [0, 4097]) {
      test(`throws on width ${size}`, () => {
        expect(() => loadLevel({ ...flat(1, 1), width: size })).toThrow(/level\.width/);
      });
      test(`throws on depth ${size}`, () => {
        expect(() => loadLevel({ ...flat(1, 1), depth: size })).toThrow(/level\.depth/);
      });
    }
    test('accepts 4096 on either side', () => {
      expect(loadLevel(flat(4096, 1)).grid.width).toBe(4096);
      expect(loadLevel(flat(1, 4096)).grid.depth).toBe(4096);
    });
  });

  describe('T14.3 each malformation throws at load and is never coerced', () => {
    const cases: [string, () => unknown, RegExp][] = [
      ['a ragged row', () => ({ ...validJson(), cells: [[{ height: 0 }, { height: 0 }], [{ height: 0 }], [{ height: 0 }, { height: 0 }]] }), /level\.cells\[1\]/],
      ['a row count that does not match width', () => ({ ...validJson(), width: 4 }), /level\.cells/],
      ['a column count that does not match depth', () => ({ ...validJson(), depth: 3 }), /level\.cells\[0\]/],
      ['a negative height', () => withCell({ height: -1 }), /level\.cells\[1\]\[0\]\.height/],
      ['a height above MAX_HEIGHT', () => withCell({ height: MAX_HEIGHT + 1 }), /level\.cells\[1\]\[0\]\.height/],
      ['a non-integer height', () => withCell({ height: 0.5 }), /level\.cells\[1\]\[0\]\.height/],
      ['a height given as a string', () => withCell({ height: '0' }), /level\.cells\[1\]\[0\]\.height/],
      ['a missing height', () => withCell({}), /level\.cells\[1\]\[0\]\.height/],
      ['a cell that is not an object', () => withCell(0), /level\.cells\[1\]\[0\]/],
      ['an unknown cell field', () => withCell({ height: 0, colour: 'red' }), /level\.cells\[1\]\[0\]\.colour/],
      ['a missing width', () => without('width'), /level\.width/],
      ['a missing depth', () => without('depth'), /level\.depth/],
      ['a missing cells', () => without('cells'), /level\.cells/],
      ['a missing playerFactions', () => without('playerFactions'), /level\.playerFactions/],
      ['a width given as a string', () => ({ ...validJson(), width: '3' }), /level\.width/],
      ['cells that are not an array', () => ({ ...validJson(), cells: {} }), /level\.cells/],
      ['a row that is not an array', () => ({ ...validJson(), cells: [validJson().cells[0], {}, validJson().cells[2]] }), /level\.cells\[1\]/],
      ['a negative playerFactions', () => ({ ...validJson(), playerFactions: -1 }), /level\.playerFactions/],
      ['a non-integer playerFactions', () => ({ ...validJson(), playerFactions: 1.5 }), /level\.playerFactions/],
      ['an unknown top-level field', () => ({ ...validJson(), extra: 1 }), /level\.extra/],
      ['a level that is not an object', () => [validJson()], /level/],
      ['a null level', () => null, /level/],
    ];
    for (const [name, json, message] of cases) {
      test(name, () => {
        expect(() => loadLevel(json())).toThrow(message);
      });
    }
  });
});

test('Height accepts only integers 0..MAX_HEIGHT', () => {
  for (const bad of [-1, 0.5, NaN, Infinity, 2 ** 53, MAX_HEIGHT + 1]) expect(() => height(bad)).toThrow(/Height/);
  expect(height(0)).toBe(0);
  expect(height(MAX_HEIGHT)).toBe(MAX_HEIGHT);
});

function withCell(c: unknown) {
  const json: { cells: unknown[][] } = validJson();
  json.cells[1]![0] = c;
  return json;
}

function without(key: string) {
  const json: Record<string, unknown> = validJson();
  delete json[key];
  return json;
}
