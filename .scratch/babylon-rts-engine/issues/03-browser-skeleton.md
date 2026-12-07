# 03 — Browser skeleton: Worker, terrain, camera

**What to build:** Opening the browser build starts a Match in a Web Worker. The Worker owns the Tick clock (`TICK_MS`) and posts a pure-data view every Tick. The Renderer draws the Grid as blocks and floor, seen through an orthographic isometric camera that the Player can pan and zoom. Until fog lands (11, 12) the Renderer draws a fully explored view. Terrain geometry is built from a `cellAt → CellData | null` accessor from the start, so unexplored cells are already handled.

**Blocked by:** 01

**Status:** done (a2ae27c)

Reference: [spec](../spec.md) § Architecture and boundaries, § Renderer (Camera, Terrain). Map decisions 15, 30, 41, 47; ADR 0012.

- [x] SimCore runs in a Web Worker; views cross as structured-clone-safe data, with grid data as transferable typed arrays
- [x] Game speed and pause scale wall-clock time between Ticks only (fully verified in 25)
- [x] `ArcRotateCamera`, orthographic, fixed `beta` (true isometric) and `radius`, starting at Facing 0 (`alpha = −3π/4`)
- [x] Camera-relative pan with WASD, arrows and edge-scroll, clamped to the map edge by the current ortho extent; mouse-wheel zoom in Cells visible between `ZOOM_MIN`/`ZOOM_MAX`, starting at `ZOOM_DEFAULT`
- [x] Terrain: one block per Blocking cell (height 1.0), per-cell-edge side faces toward neighbours with no block, floor only on explored non-Blocking cells, void elsewhere, shader discards Y < 0
- [x] 64×64 chunk meshes
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T15.1, T15.2, T30.7, T41.1, T41.2, T41.8, T41.10

## Implementation notes

- **Void (user decision, amends spec § Terrain):** off-map is drawn as an unlit plane in `VOID_COLOUR` at `BLOCK_HEIGHT`, a frame `VOID_FRAME` (2) cells wide around the map. It looks like the background but hides near-edge floor the way a row of blocks would. Unexplored cells still get no geometry (12 decides). The spec, [41] and map.md still say "everything else is void" and need this amendment.
- **Pan clamp (user decision, amends [15]):** the camera may pan into the void only until a corner of the map's rim at y = `BLOCK_HEIGHT` is flush with the viewport edge it faces. That rim is what shows, because the void plane hides the floor corner at the near edges.
  - The clamp is a per-axis box, `[e, size − e]` on each axis, shifted by `BLOCK_HEIGHT · tan β` along the view direction (so it depends on Facing). Here `e = min(half view width, half ground depth)/√2`.
  - The box is exact only at aspect √3. Otherwise one pair of opposite corners can go a little past flush: at 16:9 that is about 0.3 cells at `ZOOM_DEFAULT` and about 0.8 cells at `ZOOM_MAX`.
  - On a map axis narrower than the view, `e` shrinks to half the map, which keeps the target centred.
- **View wire format:** `ObserverView.grid` is a `PackedGrid { width, depth, heights: Uint8Array }`, with Cell (i, j) at `i * depth + j`. `observerView()` packs into a fresh buffer every call, and the Worker transfers it. `packedCellAt` is the receiving-side `cellAt`.
  - Height is now capped at `MAX_HEIGHT = 255` (user decision). `height()` throws above it, and the Level loader rejects it.
- **The Worker** (`src/browser/simWorker.ts`) takes `start` / `speed` / `pause` messages (`src/browser/protocol.ts`) and posts the bare Observer view.
  - The Tick clock (`src/browser/clock.ts`) banks wall-clock time × speed, ignores paused time, and runs every Tick that is due when it wakes. There is no catch-up cap, so a long-throttled tab runs its backlog at once.
  - `TICK_MS` is in `src/sim/match.ts`.
- **The main thread** starts the Renderer on the first view and ignores later ones until units (06, 09) and dirty-chunk rebuilds (12) need them. The browser build runs `levels/demo.json` (96×80, 4 chunks, `playerFactions: 0`) with config `{ factions: [] }` and a drawn seed. It is a stand-in that 26's demo Level replaces.
- **Look:**
  - Values come from terrain.html: floor `#3a3d42 × 0.8`, block `#43464c × 1.2`, hemi 0.42, sun 0.55 at 35°/195, and side light 0.1 from screen-left.
  - At these values a screen-left block face lights to exactly `VOID_COLOUR` (20, 21, 24), and a screen-right face to (15, 16, 18). Faces read only against floor and block tops; the look may want a retune.
  - There are no shadows yet (06). The floor's polygon offset is also left to 06, which tests it (T41.11).
  - The terrain materials are StandardMaterial with a plugin that discards world Y < 0.
- **Tooling:**
  - `@babylonjs/core` 9.38.1 is imported from the package root, so the main chunk is about 7 MB. Deep `.pure` imports would shrink it.
  - Vite 8 builds the browser app: `npm run dev`, `npm run build:web` → `dist/web`.
  - Vitest Browser Mode's failure artefacts are gitignored.
- **Tests:**
  - T41.8 can only show "drawn" on the screen-right run, because the screen-left face colour equals the void. A Node test checks that every quad has the same winding, and Chromium shows that this winding is Babylon's front face.
  - A Chromium test checks the pan clamp against Babylon's own projection.
  - A mutation (faces shrunk by 0.02) fails T41.8.
- Follow-ups:
  - The sun and side light are aimed once, for Facing 0. 04 (rotation) and 06 (sun, T27.8) must turn them with the Facing.
  - Nothing sends `speed` / `pause` yet. User story 24 (pause and game speed) has no ticket that owns its controls.
  - The wheel zoom ignores `deltaMode`, so line-mode wheels (Firefox) zoom slowly.
  - `setup.sh` left `node_modules` partly root-owned, which broke `npm install` until a `chown`.
