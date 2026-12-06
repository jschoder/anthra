# 07 — Behaviour pipeline

**What to build:** Every Tick, each unit's stateless Behaviour sees a start-of-Tick view and returns a BehaviourResult, and the engine commits all results only after every Behaviour has run. A scripted fixture Behaviour can evolve its UnitState over Ticks, reproducibly, and results don't depend on update order.

**Blocked by:** 05

**Status:** ready-for-agent

Reference: [spec](../spec.md) § Behaviour interface and views, § Match API (Tick order), § Determinism rules. Map decisions 05, 22; ADR 0010.

- [ ] `update(unit, view) → BehaviourResult` with no `dt`; every result field from the spec is typed, and results are validated (a malformed result throws)
- [ ] One view-construction function, used for Behaviour views and Faction views: own units in full, other factions' units with Observable fields only (visibility filtering arrives in 11)
- [ ] Tick skeleton with every named phase in spec order; phases built by later tickets are no-ops for now
- [ ] Keyed RNG per (seed, Tick, unit, phase) with 32-bit integer hashing
- [ ] Behaviour contract suite runs over every UnitType in the game registry (empty until 26) and in the fixture registry
- [ ] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T22.1, T22.2, T22.6, T33.2
