# 23 — Renderer: Corpse & Conversion blend

**What to build:** A unit the Player saw die leaves a Corpse: its fill drains over 500 ms, it waits 1 s, then sinks below the floor over 1500 ms while greying out, timed in sim time so pause and game speed apply. A converting unit blends from its old to its new Faction colour.

**Blocked by:** 09, 12, 15

**Status:** ready-for-agent

Reference: [spec](../spec.md) § Renderer (Corpse, Faction colour). Map decisions 24, 40; prototype `terrain.html`.

- [ ] Corpse only for units the viewer had on screen, triggered by the view's `deaths` list; it keeps drawing if its cell goes into fog; blocks nothing
- [ ] Sink `y = −k²` to below the floor, greying to lit floor (shadow included); a unit dying mid-hop sinks from its hop height once 22 exists
- [ ] Conversion blend over `CONVERSION_TWEEN_MS`; a second Conversion mid-blend restarts from the shown colour; a unit drawn for the first time gets no blend
- [ ] Renderer-node tests for the Corpse timeline: drain, wait and sink endpoints in sim time
- [ ] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T24.6, T24.7, T24.8
