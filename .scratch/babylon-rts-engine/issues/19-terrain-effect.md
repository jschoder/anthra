# 19 — Terrain Effect

**What to build:** Behaviours can raise or lower a cell (height 0 or 1) through a terrain Effect. A raise is refused when any unit's circle penetrates the cell. Terrain memory, fog and Pathing pick up the change through the existing end-of-Tick refresh and `repathPending`. Out of sight, factions keep remembering the old terrain.

**Blocked by:** 18

**Status:** ready-for-agent

Reference: [spec](../spec.md) § Effects (Terrain), § Fog, § Pathfinding. Map decisions 25, 26, 34, 48.

- [ ] Terrain Effect `{ cell, height }`, height 0 or 1 only, in (emitter id, index) order with the last one winning; an off-map cell or another height throws
- [ ] A raise is refused when any unit penetrates the cell, including one spawned earlier in the same Effects phase
- [ ] A nearby Terrain memory change sets `repathPending` (except unexplored → walkable); Neutral emitters' heal, Spawn and terrain Effects apply
- [ ] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T25.10, T26.2, T26.3, T34.12, T48.1–T48.5, T49.4
