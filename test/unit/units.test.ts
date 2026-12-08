import { describe, expect, test } from 'vitest';
import { position } from '../../src/sim/coords';
import { type Unit, type UnitId, createUnits } from '../../src/sim/unit';

const unit = (id: UnitId): Unit => ({
  id,
  typeId: 'Blocker',
  factionId: 0,
  position: position(500, 500),
  health: 1,
  heading: 0,
  traits: { courage: 0, sociability: 0, loyalty: 0, charisma: 0 },
  flagAssignment: null,
  state: {},
  moveIntent: null,
  moveOutcome: null,
  speed: 0,
  blockedTicks: 0,
  path: [],
  repathPending: false,
});

describe('unit container', () => {
  test('T30.1 inserting a unit whose UnitId is not greater than the last inserted id throws', () => {
    const units = createUnits();
    units.insert(unit(3));
    expect(() => units.insert(unit(3))).toThrow(/UnitId 3/);
    expect(() => units.insert(unit(2))).toThrow(/UnitId 2/);
    expect(() => createUnits().insert(unit(0))).toThrow(/UnitId 0/);
    expect([...units.byId.keys()]).toEqual([3]);
  });
});
