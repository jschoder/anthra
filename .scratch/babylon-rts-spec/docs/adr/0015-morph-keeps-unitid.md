# A morph keeps the UnitId: typeId is mutable

A morph changes a `Unit`'s `typeId` in place, so the unit keeps its `UnitId`. `state` is replaced by the new type's `initialState()` in the same step, which keeps the `UnitState` union consistent with `typeId`. This reverses [18](../../issues/18-unit-individual-value-schema.md)'s "typeId is immutable, a morph is a despawn plus a new spawn". Every open question about a morph's identity existed only because the id changed ([35](../../issues/35-morph-runtime-spawn.md)).

## Considered options

- **New UnitId (despawn + spawn)**, as 18 had it. Rejected, because it needed a patch for everything that refers to the unit:
  - moving Flag anchors to the new id ([22](../../issues/22-behavior-interface.md));
  - a separate rule for whether `flagAssignment` carries over;
  - stale references in other Behaviours, AI Players and Recorders;
  - a Renderer vanish-and-appear that had to be told apart from a death or leaving sight ([30](../../issues/30-sim-render-module-boundary.md));
  - the morphed unit jumping to the end of tick order.

  A Conversion already keeps its id, so a morph keeping it is consistent.

## Consequences

- `typeId` is mutable, and only a morph changes it. Code that reads per-type data must read the current `typeId` each time, not cache it per unit.
- The unit container is never reinserted on a morph, so insertion order still equals ascending `UnitId` ([30](../../issues/30-sim-render-module-boundary.md)).
- The Renderer sees the same `UnitId` with a new `typeId` and tweens between the two meshes ([35](../../issues/35-morph-runtime-spawn.md)).
