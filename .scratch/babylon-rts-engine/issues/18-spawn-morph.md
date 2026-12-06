# 18 — Spawn & Morph

**What to build:** A unit can spawn new units through a Spawn Effect at an exact Position, and can morph itself into another UnitType in place. Both happen only when the new footprint fits. A morph keeps the UnitId, Traits, Flag assignment and any anchored Flag, and copies shared UnitState fields. A blocked morph next to a wall steers to its cell centre and tries again.

**Blocked by:** 17

**Status:** ready-for-agent

Reference: [spec](../spec.md) § Effects (Spawn, Morph), § UnitType, UnitTypeVisual, Unit (Traits). Map decisions 35, 42; ADR 0009, 0015, 0016.

- [ ] Spawn Effect `{ typeId, position, heading?, traits? }`: emitter's faction, one fit check against units and Blocking cells, no search and no feedback; fresh highest UnitId, full Health, `initialState()`, Traits handed over or rolled
- [ ] `morph?: UnitTypeId` self field resolved in the Effects phase at the unit's id slot, interleaved with Spawn Effects; a unit-block is refused per Tick
- [ ] Morph result: new `initialState()` with same-named top-level fields copied; Health clamped (never raised), speed clamped, `repathPending` set
- [ ] The unit container stays in ascending UnitId across spawns, morphs, Conversions and Deaths; a morph doesn't reinsert
- [ ] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T22.5, T22.7, T26.5, T30.2, T35.1–T35.10, T42.3, T42.4
