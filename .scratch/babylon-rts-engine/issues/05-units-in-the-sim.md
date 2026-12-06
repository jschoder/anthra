# 05 — Units in the sim

**What to build:** A Level can place starting units. They appear in the Observer view with UnitIds in file order, their type's starting UnitState, full Health and rolled Traits. A registry or Level that breaks the engine's bounds fails at load.

**Blocked by:** 01

**Status:** ready-for-agent

Reference: [spec](../spec.md) § UnitType, UnitTypeVisual, Unit, § Level and Match config, § Movement and collision (predicates). Map decisions 17, 18, 20, 21, 34, 42, 46; ADR 0004, 0005, 0009, 0013, 0016.

- [ ] `UnitType` record and injected registry, with a string-valued `UnitTypeId` enum per registry; load asserts on `collisionRadius` (1–450), `MAX_STEP`, `PROBE_STEP` and `accel · ALIGN_SAFETY ≤ 500 − collisionRadius`
- [ ] Fixture registry: inert blocker, and types with configurable radius, weight and sight
- [ ] `Unit` as plain serialisable data with every common field from the spec; a `Map<UnitId, Unit>` container in ascending UnitId
- [ ] Level `units` entries and optional per-faction `startingState` (Tech state as opaque plain data, Doctrine), applied before placement
- [ ] Traits rolled as a 3-draw bell from `traitRanges` with keyed RNG
- [ ] Unit-vs-unit and unit-vs-Blocking-cell predicates; overlapping placements throw at load
- [ ] Units are included in the Observer view and the state hash
- [ ] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T33.3, T46.1, T46.3, T46.4, T20.1, T20.2, T20.3, T21.1, T21.2, T21.3, T21.6, T34.4, T42.1, T42.2, T42.6, T30.1
