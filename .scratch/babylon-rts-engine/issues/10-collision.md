# 10 — Collision

**What to build:** Units never overlap each other or Blocking cells while moving. A step that would collide is rejected and the unit's speed drops to 0, probes slow units before contact, and the lower UnitId wins a contested gap. Fast, small units can't tunnel or slip through diagonal seams.

**Blocked by:** 08

**Status:** ready-for-agent

Reference: [spec](../spec.md) § Movement and collision. Map decisions 10, 19, 20, 21; ADR 0008, 0009.

- [ ] End-point test only, plus probes along Heading in `PROBE_STEP` increments
- [ ] A rejected step keeps the Position, sets speed to 0, increments `blockedTicks` and still applies the turn
- [ ] Broad phase is contract-only: equal to brute force and reflecting each committed step immediately
- [ ] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T19.4, T19.5, T20.4, T20.6, T20.8, T20.9, T21.4, T21.5, T21.9, T21.10
