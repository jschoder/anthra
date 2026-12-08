# 12 — Renderer fog

**What to build:** The browser draws the bound Faction's view instead of the full map. Terrain geometry comes from Terrain memory, unexplored cells are void, explored-but-unseen cells are dimmed and visible cells fully lit, and fog changes fade over 600 ms. The Observer view stays available for spectating.

**Blocked by:** 06, 11

**Status:** done (3fbd51c)

Reference: [spec](../spec.md) § Renderer (Terrain, Fog shading). Map decisions 41, 47; prototype `terrain.html`.

- [x] The Renderer consumes the Faction view only, never raw SimCore state; Observer mode for spectating
- [x] Dirty chunks and fading cells found by comparing with the previous view; a border change also dirties the neighbouring chunk
- [x] `mix(lit, VOID, k)` with `k` = 1 unexplored, `DIM` explored, 0 visible; bilinear over ±0.5 cell; one 66×66 texture per chunk, uploaded only on screen
- [x] A cell still fading when the next Tick arrives continues from the shade it shows
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T41.3, T41.4, T41.5, T41.6, T41.9, T29.4

## Implementation notes

- **Viewer (user decision):**
  - The `start` message gains `viewer: FactionId | 'observer'` (`src/browser/protocol.ts`).
  - `main.ts` picks the faction the config binds to `human`, or the Observer view if none (spectating).
  - The Worker posts `factionView(viewer)` and transfers its three buffers (`memory.heights`, `memory.explored`, `visible`), or the Observer view as before.
  - The demo binds no player faction, so it stays on the Observer view and looks as it did. Fog shows only in tests until 26.
- **Renderer input** (`src/renderer/rendererView.ts`):
  - `RendererView { bounds, memory, visible, units: ObservableUnit[] }`.
  - `rendererView(view)` adapts both kinds of view:
    - a Faction view gives `units = [...ownUnits, ...visibleOthers]`;
    - the Observer view is treated as one that has explored and sees every cell (one fresh all-ones array for both).
  - One code path, no Observer branch past the adapter. The Observer view fades in once at start and never after.
  - The intake and `drawnUnit` now take `ObservableUnit`, so drawing can use only Observable fields (T29.4 at compile time too).
- **No special start case:** before the first view the Renderer holds `nothingSeen` (nothing explored or seen). The first view therefore builds its chunks through the dirty-chunk path and fades in from void, like any newly explored cell.
- **Change detection** (`src/renderer/terrain.ts`):
  - `forEachChange(a, b, f)` compares byte arrays 4 bytes at a time through `Uint32Array` views, then checks the tail ([47]). It assumes offset 0 in the buffer, as a view's fresh arrays have.
  - `dirtyChunks(prev, next)` scans `memory.heights` and `memory.explored`. A changed cell dirties its own chunk, plus the chunk across each border it lies on, up to two at a corner. Faces only look across edges, so diagonal chunks aren't dirtied.
  - `terrainAccessor(view)` now reads Terrain memory: null off-map and for unexplored cells.
  - `chunksOver(rect, w, d)` gives the chunks holding a map cell inside a ground box (on-screen uploads).
- **Fog model** (`src/renderer/fog.ts`, pure):
  - Constants: `DIM` = 0.5, `FOG_FADE_MS` = 600, `FOG_TEXTURE_SIZE` = 66.
  - `fogAmount(explored, visible)` gives 0 / DIM / 1.
  - `createFog(w, d)` keeps the full `k` arrays on the CPU ([41]):
    - `target` (Float32) and `start` (Float64, the `k` shown when the newest view arrived);
    - plus a list of fading cells.
  - `progress(now)` is the global `min(1, (now − arrived) / FOG_FADE_MS)`.
  - On `receive`:
    1. Fading cells restart from their shown `k`.
    2. Cells whose explored or visible bit changed get a new target.
    3. A fade ends within half a drawn step (0.5/255) of its target.
  - `shownAt` is `mix(start, target, progress)`, exact at both ends.
  - `texels(cx, cz, out)` writes RG bytes `(start, target)`. Texel (tx, tz) holds cell (64cx + tx − 1, 64cz + tz − 1), with the border copied from the neighbouring chunks and 255 off-map.
  - **Deviation from the prototype:** it kept `kPrev` as bytes. At 10 Ticks/s (s = 1/6 per Tick) the rounding stalls 2–3 steps short, so cells would never leave the fading list. Here the start is kept as a float and only the texture is bytes. The GPU draws within half a step of `shownAt`, and a test ties the texels to it.
- **GPU** (`src/renderer/terrainMesh.ts`):
  - `createTerrain(scene, w, d, casters)` returns `{ receive(view, now), draw(now, onScreen), materials, meshes }`.
  - Chunks are created lazily on first dirty, and new block meshes join `casters`. Each chunk has:
    - floor and block meshes, each with its own StandardMaterial (the floor keeps its polygon offset);
    - a 66×66 RG8 `RawTexture` (bilinear, clamp), created empty and named `fog cx,cz`.
  - A mesh whose geometry becomes empty is disabled.
  - `TerrainFog` (MaterialPluginBase, as in the prototype) runs at `CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR`:
    - `color.rgb = mix(color.rgb, fogVoid, mix(k.r, k.g, fogProgress))`;
    - it samples at `vPositionW.xz − normalW.xz · 0.01`.
  - `draw` sets the shared progress, then uploads the texels of existing chunks over `onScreen` whose upload is older than the newest view. That means once per view while on screen, and once on coming into view.
  - `renderer.ts` exports `groundOnScreen(state, aspect)`: the visible ground between floor and block top, plus 1 cell. The pan clamp now uses `bounds`.
- **Tests:**
  - Fixture `test/fixtures/rendererView.ts`: grid strings with `.` visible floor, `#` visible block, `:` remembered floor, `=` remembered block, `?` unexplored.
  - Renderer-node:
    - `fog.test.ts`:
      - T41.4.
      - T41.5, a property over a 2×2-chunk map plus a byte example on a non-square map.
      - T41.6: examples and a property: no jump at any arrival, the target one fade time after the last view.
      - A fade still ends under steady Ticks.
      - Unchanged cells never fade.
      - The texels mixed by progress stay within half a step of `shownAt`.
    - `terrain.test.ts`:
      - T41.3, examples and a property; the oracle is the chunks holding the cell or a 4-neighbour.
      - Visible-only changes dirty nothing.
      - `chunksOver`.
      - The migrated accessor test.
    - `rendererView.test.ts`:
      - T29.4: faction 2's Tech raises its MaxHealth. The view is structured-cloned and the Match dropped, and the enemy draws with the view's `maxHealth`.
      - Both adapters.
  - Chromium:
    - T41.9, on floor and on block tops.
    - The first view fades in from void.
    - Fog uploads only on screen: `RawTexture.prototype.update` is spied, over 2 chunks with panning and a new view.
    - The Worker posts a Faction view (Neutral, so its memory is non-trivial) with typed arrays.
    - T41.10 now covers the per-chunk fog materials.
    - The existing terrain and unit stages were migrated to fixture views (T41.7's accessor became `?` rows).
  - Mutation checks run by hand, each caught:
    - no restart from the shown `k`;
    - texel x/z swapped;
    - no +X border dirtying;
    - fade ending only at exact equality (the steady-Ticks test);
    - uploads ignoring the screen.

    Not caught: dropping the face nudge. With bilinear sampling it moves a face's `k` by about 1 % of the step, too little to show in pixels.
  - Smoke run of the web build in headless Chrome: the Observer view draws with no shader errors.
- **Limitations and follow-ups:**
  - **Fade feel:** under the restart rule at 10 Ticks/s, a changed cell covers 1/6 of the remaining gap per Tick while Ticks keep coming. That is close to exponential with τ ≈ 550 ms (the prototype at 5 Ticks/s gave ≈ 490 ms), and about 3.4 s until it settles within half a step.
  - **Wall-clock fade:** the fade progress uses wall-clock time, so game speed doesn't scale it (same note as 09).
  - **Face fog:** with bilinear sampling, a block face on a boundary gets about the average of its own and its neighbour's `k`. A remembered face beside visible floor draws at about `DIM/2`, and a face toward unexplored cells is about 75 % void. This is the prototype's look; the nudge barely matters (see above).
  - **Cost at 1024²** (Node, measured in review): a normal Tick takes about 3.5 ms to scan and fade. The first view of a fully explored map (Observer or Neutral) takes about 100 ms to fade-scan plus 35 ms of dirty-chunk scan. Ticks while all 1M cells fade take about 10 ms.
  - **Shadow casters:** every block mesh stays in the shadow caster list once made. The per-frame filter keeps only those over the view; the list itself grows with the explored map (pre-existing design from 06).
  - **Review leftovers:**
    - `(width, depth)` is passed loose although `bounds` exists;
    - `forEachChange` lives in `terrain.ts` and `fog.ts` imports it;
    - Renderer tests build fixture views directly instead of going through a Match (`rendererView.test.ts` does);
    - `terrain.ts` imports `height`/`onMap` from SimCore at runtime (as before with `packedCellAt`).

