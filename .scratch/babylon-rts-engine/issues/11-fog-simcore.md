# 11 — Fog in SimCore

**What to build:** Each Faction sees only its Visible set, computed every Tick from cell-based Sight ranges and Line of sight, and remembers terrain in its Terrain memory. `factionView(id)` and every Behaviour view are fog-filtered: other factions' units appear only where their Cell is visible, and terrain only as remembered.

**Blocked by:** 07

**Status:** ready-for-agent

Reference: [spec](../spec.md) § Fog, § Behaviour interface and views, § Factions, Neutral, Tech state, Doctrine, Flags. Map decisions 04, 25, 26, 29, 37; ADR 0011.

- [ ] `sightRange` validation; Euclidean disc from the unit's Cell centre; the brute-force Line-of-sight predicate is the spec, and any fast algorithm equals it
- [ ] Visible set derived every Tick from start-of-Tick state, never stored
- [ ] Terrain memory on the Faction, refreshed at load and at the end of every Tick; Neutral seeded with the full Grid
- [ ] View exposes `cellAt(cell) → CellData | null`, `isVisible(cell)`, public map bounds and `maxHealth` for visible others; these helpers work on the pure-data view on the receiving side
- [ ] `factionView(id)` built by the shared view-construction function
- [ ] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T22.8, T23.4, T25.1–T25.9, T25.11, T26.1, T26.4, T26.7, T26.8, T29.3, T37.2
