# Traits are a common Unit field, and a morph copies shared UnitState fields

A unit's personality is a set of **Traits** (`courage`, `sociability`, `loyalty`, `charisma`): integers from 0 to 1000, fixed for the unit's life. They live in a common Unit field `traits`, not in the per-type `UnitState`. Every unit has every trait of one shared catalogue, the way every D&D creature has all six ability scores. The engine rolls them at Spawn from the type's `traitRanges`, keeps them across a Morph and a Conversion, and otherwise never reads them. Only Behaviours read them ([42](../../issues/42-behaviour-attributes.md)).

For the rest of a unit's changing state, a morph copies every top-level `UnitState` field that both types declare into the new type's `initialState()`. So an angry unit stays angry when it grows. In return, a field name must mean the same thing, on the same scale and with the same shape, in every type.

## Considered options

- **Traits inside each type's `UnitState`**, as plain Behaviour content. This was first choice, because no engine concept is needed. Rejected once every unit had to carry every trait. The identical shape would be duplicated in every type, and personality would survive a morph only if each morph pair copied it by hand. A forgotten copy silently re-rolls the personality.
- **An explicit `state` handover on the morph request** (`morph: { typeId, state? }`), built by the old Behaviour. Rejected for the automatic copy, which needs no per-morph-pair code and gives one rule rather than an optional mechanism.
- **Subsets per type** (a larva has no courage). Rejected. A type expresses a weak trait through its roll range, not by lacking the trait.
- **Rescaling or clamping traits on a morph** into the new type's range. Rejected: it changes a trait, which is fixed for life, and adds an engine rule that only morphs use.

## Consequences

- A Morph's `UnitState` is no longer simply `initialState()` ([35](../../issues/35-morph-runtime-spawn.md), [ADR 0015](0015-morph-keeps-unitid.md)). The new Behaviour must bring copied values within its own limits on its first `update`. The engine knows no UnitState limits.
- Top-level UnitState field names become a cross-type namespace. A registry test catches same-named fields of different shape. Same name with different meaning is caught only by review.
- Morphed units keep their source type's personality, so a morph-heavy army drifts away from the target type's ranges.
- Traits aren't Observable fields. Only the own faction (Player and Behaviours) sees them, and charisma can affect another faction only through an Effect its owner emits.
