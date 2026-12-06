# 24 — Renderer: Morph & terrain-change visuals

**What to build:** A morphing unit scale-tweens over `MORPH_TWEEN_MS` with a dithered cross-fade between the old and new mesh. A terrain change the Player can see rises or sinks over `TERRAIN_TWEEN_MS` of sim time; one learned later swaps in at once.

**Blocked by:** 09, 12, 18, 19

**Status:** ready-for-agent

Reference: [spec](../spec.md) § Renderer (Morph visual, Terrain change visual). Map decisions 35, 48.

- [ ] Morph: scale from old to new `collisionRadius / 1000`, hitting both endpoints exactly; a second morph mid-tween restarts from the shown scale; no sorting (27's two-group scheme holds)
- [ ] A unit drawn for the first time mid-morph shows its current type and scale with no tween
- [ ] Terrain tween only when the cell is visible in both the previous and the current view
- [ ] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T35.12, T35.13, T48.6, T48.7, T48.8
