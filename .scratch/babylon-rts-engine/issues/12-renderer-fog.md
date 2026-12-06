# 12 — Renderer fog

**What to build:** The browser draws the bound Faction's view instead of the full map. Terrain geometry comes from Terrain memory, unexplored cells are void, explored-but-unseen cells are dimmed and visible cells fully lit, and fog changes fade over 600 ms. The Observer view stays available for spectating.

**Blocked by:** 06, 11

**Status:** ready-for-agent

Reference: [spec](../spec.md) § Renderer (Terrain, Fog shading). Map decisions 41, 47; prototype `terrain.html`.

- [ ] The Renderer consumes the Faction view only, never raw SimCore state; Observer mode for spectating
- [ ] Dirty chunks and fading cells found by comparing with the previous view; a border change also dirties the neighbouring chunk
- [ ] `mix(lit, VOID, k)` with `k` = 1 unexplored, `DIM` explored, 0 visible; bilinear over ±0.5 cell; one 66×66 texture per chunk, uploaded only on screen
- [ ] A cell still fading when the next Tick arrives continues from the shade it shows
- [ ] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T41.3, T41.4, T41.5, T41.6, T41.9, T29.4
