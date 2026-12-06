# 15 — Effects, death & Conversion to Neutral

**What to build:** Behaviours can damage and heal units through Effects, resolved in (emitter id, index) order. A unit at 0 Health still moves and blocks for the rest of the Tick and is removed in Deaths. Factions that saw it die get it in their view's `deaths` list. Neutral never deals damage, and a unit's Behaviour may convert it to Neutral.

**Blocked by:** 14

**Status:** ready-for-agent

Reference: [spec](../spec.md) § Effects, § Factions, Neutral, Tech state, Doctrine, Flags, § Behaviour interface and views. Map decisions 18, 23, 30, 49; ADR 0005.

- [ ] Effects phase for damage and heal `{ target, amount }`: well-formedness checked, stale targets dropped silently, heal clamped to MaxHealth
- [ ] Damage Effects from Neutral emitters are dropped, including one emitted in the Tick its unit converts
- [ ] Deaths phase at the end of the Tick; no view ever shows a unit at Health 0; `deaths` list limited to the end-of-Tick Visible set
- [ ] Conversion to Neutral as a self field at commit: clamps Health, clears `flagAssignment`, sets `repathPending`, keeps UnitId and Traits
- [ ] Movement never changes Health
- [ ] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T20.7, T23.1, T26.6, T30.5, T30.6, T34.17, T42.5, T49.1, T49.2, T49.3, T49.5
