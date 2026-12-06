# 03 — Browser skeleton: Worker, terrain, camera

**What to build:** Opening the browser build starts a Match in a Web Worker. The Worker owns the Tick clock (`TICK_MS`) and posts a pure-data view every Tick. The Renderer draws the Grid as blocks and floor, seen through an orthographic isometric camera that the Player can pan and zoom. Until fog lands (11, 12) the Renderer draws a fully explored view. Terrain geometry is built from a `cellAt → CellData | null` accessor from the start, so unexplored cells are already handled.

**Blocked by:** 01

**Status:** ready-for-agent

Reference: [spec](../spec.md) § Architecture and boundaries, § Renderer (Camera, Terrain). Map decisions 15, 30, 41, 47; ADR 0012.

- [ ] SimCore runs in a Web Worker; views cross as structured-clone-safe data, with grid data as transferable typed arrays
- [ ] Game speed and pause scale wall-clock time between Ticks only (fully verified in 25)
- [ ] `ArcRotateCamera`, orthographic, fixed `beta` (true isometric) and `radius`, starting at Facing 0 (`alpha = −3π/4`)
- [ ] Camera-relative pan with WASD, arrows and edge-scroll, clamped to the map edge by the current ortho extent; mouse-wheel zoom in Cells visible between `ZOOM_MIN`/`ZOOM_MAX`, starting at `ZOOM_DEFAULT`
- [ ] Terrain: one block per Blocking cell (height 1.0), per-cell-edge side faces toward neighbours with no block, floor only on explored non-Blocking cells, void elsewhere, shader discards Y < 0
- [ ] 64×64 chunk meshes
- [ ] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T15.1, T15.2, T30.7, T41.1, T41.2, T41.8, T41.10
