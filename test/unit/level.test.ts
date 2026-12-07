import { describe, expect, test } from 'vitest';
import { SUB_UNITS, cell, cellOf, position } from '../../src/sim/coords';
import { BASELINE_TECH, DEFAULT_DOCTRINE } from '../../src/sim/faction';
import { MAX_HEIGHT, cellAt, height } from '../../src/sim/grid';
import { loadLevel } from '../../src/sim/level';
import { HEADING_STEPS } from '../../src/sim/unit';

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
  startingState: [
    { factionId: 2, tech: { level: 3 }, doctrine: { stance: 'calm' } },
    { factionId: 0, tech: [1] },
    { factionId: 1, doctrine: 'opaque' },
  ] as unknown[],
  units: [
    { typeId: 'Blocker', factionId: 2, position: { x: 500, z: 500 }, heading: 1024 },
    { typeId: 'Other', factionId: 0, position: { x: 1500, z: -7 } },
  ] as unknown[],
});

const flat = (width: number, depth: number) => ({
  width,
  depth,
  cells: Array.from({ length: width }, () => Array.from({ length: depth }, () => ({ height: 0 }))),
  playerFactions: 0,
  units: [],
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

  test('a valid level loads its unit placements in file order, with heading 0 when none is given', () => {
    const level = loadLevel(JSON.parse(JSON.stringify(validJson())));
    expect(level.units).toEqual([
      { typeId: 'Blocker', factionId: 2, position: position(500, 500), heading: 1024 },
      { typeId: 'Other', factionId: 0, position: position(1500, -7), heading: 0 },
    ]);
  });

  test('startingState is indexed by FactionId 0..playerFactions; a faction left out, or a field left out, starts at baseline', () => {
    expect(loadLevel(validJson()).startingState).toEqual([
      { tech: [1], doctrine: DEFAULT_DOCTRINE },
      { tech: BASELINE_TECH, doctrine: 'opaque' },
      { tech: { level: 3 }, doctrine: { stance: 'calm' } },
    ]);
    const { startingState, ...rest } = validJson();
    expect(startingState).toBeDefined();
    expect(loadLevel(rest).startingState).toEqual([0, 1, 2].map(() => ({ tech: BASELINE_TECH, doctrine: DEFAULT_DOCTRINE })));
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

  describe('T46.1 each starting-unit malformation throws at load', () => {
    const cases: [string, () => unknown, RegExp][] = [
      ['an unknown unit field', () => withUnit({ ...unitJson(), health: 5 }), /level\.units\[1\]\.health/],
      ['an unknown startingState field', () => withStart({ factionId: 1, flags: [] }), /level\.startingState\[1\]\.flags/],
      ['a unit factionId above playerFactions', () => withUnit({ ...unitJson(), factionId: 3 }), /level\.units\[1\]\.factionId/],
      ['a startingState entry above playerFactions', () => withStart({ factionId: 3 }), /level\.startingState\[1\]\.factionId/],
      ['a startingState entry below 0', () => withStart({ factionId: -1 }), /level\.startingState\[1\]\.factionId/],
      ['two startingState entries for one faction', () => withStart({ factionId: 2 }), /level\.startingState\[1\]\.factionId/],
    ];
    for (const [name, json, message] of cases) {
      test(name, () => {
        expect(() => loadLevel(json())).toThrow(message);
      });
    }
  });

  describe('other unit-list and startingState malformations throw at load', () => {
    const cases: [string, () => unknown, RegExp][] = [
      ['a missing units', () => without('units'), /level\.units/],
      ['units that are not an array', () => ({ ...validJson(), units: {} }), /level\.units/],
      ['a unit that is not an object', () => withUnit('Blocker'), /level\.units\[1\]/],
      ['a missing typeId', () => withUnit({ factionId: 0, position: { x: 0, z: 0 } }), /level\.units\[1\]\.typeId/],
      ['a typeId that is not a string', () => withUnit({ ...unitJson(), typeId: 7 }), /level\.units\[1\]\.typeId/],
      ['a negative unit factionId', () => withUnit({ ...unitJson(), factionId: -1 }), /level\.units\[1\]\.factionId/],
      ['a missing position', () => withUnit({ typeId: 'Blocker', factionId: 0 }), /level\.units\[1\]\.position/],
      ['a non-integer position', () => withUnit({ ...unitJson(), position: { x: 0.5, z: 0 } }), /level\.units\[1\]\.position\.x/],
      ['a position beyond safe integers', () => withUnit({ ...unitJson(), position: { x: 0, z: 2 ** 53 } }), /level\.units\[1\]\.position\.z/],
      ['an unknown position field', () => withUnit({ ...unitJson(), position: { x: 0, y: 0, z: 0 } }), /level\.units\[1\]\.position\.y/],
      ['a heading of HEADING_STEPS', () => withUnit({ ...unitJson(), heading: HEADING_STEPS }), /level\.units\[1\]\.heading/],
      ['a negative heading', () => withUnit({ ...unitJson(), heading: -1 }), /level\.units\[1\]\.heading/],
      ['a non-integer heading', () => withUnit({ ...unitJson(), heading: 1.5 }), /level\.units\[1\]\.heading/],
      ['a startingState that is not an array', () => ({ ...validJson(), startingState: {} }), /level\.startingState/],
      ['a startingState entry without factionId', () => withStart({ tech: {} }), /level\.startingState\[1\]\.factionId/],
    ];
    for (const [name, json, message] of cases) {
      test(name, () => {
        expect(() => loadLevel(json())).toThrow(message);
      });
    }
  });
});

const unitJson = () => ({ typeId: 'Blocker', factionId: 1, position: { x: 1500, z: 500 } });

/** `validJson` with its second unit replaced. */
function withUnit(u: unknown) {
  const json = validJson();
  json.units[1] = u;
  return json;
}

/** `validJson` with its second startingState entry replaced. */
function withStart(entry: unknown) {
  const json = validJson();
  json.startingState[1] = entry;
  return json;
}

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
