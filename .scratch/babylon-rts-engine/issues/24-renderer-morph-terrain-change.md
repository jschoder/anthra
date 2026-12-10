# 24 — Renderer: Morph & terrain-change visuals

**What to build:** A morphing unit scale-tweens over `MORPH_TWEEN_MS` with a dithered cross-fade between the old and new mesh. A terrain change the Player can see rises or sinks over `TERRAIN_TWEEN_MS` of sim time; one learned later swaps in at once.

**Blocked by:** 09, 12, 18, 19

**Status:** done

Reference: [spec](../spec.md) § Renderer (Morph visual, Terrain change visual). Map decisions 35, 48.

- [x] Morph: scale from old to new `collisionRadius / 1000`, hitting both endpoints exactly; a second morph mid-tween restarts from the shown scale; no sorting (27's two-group scheme holds)
- [x] A unit drawn for the first time mid-morph shows its current type and scale with no tween
- [x] Terrain tween only when the cell is visible in both the previous and the current view
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T35.12, T35.13, T48.6, T48.7, T48.8

## Implementation notes

- **Decisions made here (open to the user's review):**
  1. **`MORPH_TWEEN_MS` = 500, linear, in wall-clock time.** It starts when the view arrives, as Conversion does ([24]). [35] names no clock. Not seen on screen.
  2. **The cross-fade uses complementary halves of one 8×8 Bayer pattern.**
     - The new mesh keeps thresholds in [0, share), the old one [share, 1). Each pixel shows exactly one of them, so shells never double up and both stay in the unsorted groups. Draw calls per group are unchanged (T27.4).
     - The shadow pass dithers the same way. It shares the `dither` value with the Corpse's shadow fade.
  3. **A second Morph mid-tween:**
     - the scale restarts from the scale shown (T35.12);
     - the cross-fade restarts from the type it was morphing into, so the first type's remaining pixels drop at once. Same-shape morphs, the common case, show no difference.
     - This is accepted as a limitation: no special case.
  4. **The terrain tween is timed as the Corpse is.**
     - Sim time is counted in views. The tween starts when the drawn Tick reaches the change's Tick, which lines it up with units drawn one Tick behind.
     - The easing is smoothstep. `TERRAIN_TWEEN_MS` = 500 is [48]'s placeholder.
  5. **A second change seen mid-tween** restarts from the top shown when its view arrives. It holds there for one Tick, until the drawn Tick reaches the new change.
  6. **Deviation from [48]**, which says "neighbours' faces follow the new state immediately":
     - A tweening cell is drawn by its moving block alone. To its chunk it counts as unexplored, so the neighbours draw faces toward it in both directions.
     - For a sinking block that is the new state. For a rising block it is the old state. Following [48] literally leaves a see-through hole above a rising top that stands next to a block (Chromium checks this).
     - When the tween ends, the cell's chunks are rebuilt again (`chunksAround`).
     - [48]'s text needs amending.
  7. **The moving block's top colour blends** from the floor colour at floor level to the block colour at full height. It uses vertex colours and is linear in height, so the top meets the floor as floor.
     - Without it, a rising cell turns block-coloured at once and a sinking one pops back at its end. Chromium checks this: as it starts, a rising block is drawn as the old terrain.
     - [48] doesn't cover this. It is a look decision.
  8. **The moving block draws all four sides.** Where a neighbour has a block, the two faces share a plane and face opposite ways, so back-face culling keeps one.
  9. **Where the catalogue tests run:**
     - T35.12, T35.13 and T48.6 sit under Chromium in the catalogue, but are tested in Node. The assertions are exact numbers, and 33's placement rule says "lowest layer that can express it", with Renderer Node covering "tweens".
     - T48.7 has a Node test and a Chromium pixel test. T48.8 is tested in Chromium.
     - The catalogue was not amended.
  10. **Named constants:** `MORPH_TWEEN_MS` is in `viewIntake.ts`, `TERRAIN_TWEEN_MS` in `terrainTween.ts`. spec.md already lists both.
- **Structure:**
  - **`DrawnUnit.morph`**: `{ fromTypeId, share }`, or null.
  - **The intake**: per-unit `morph` state (`fromScale`, `fromTypeId`, `typeId`, `since`), mirroring `Blend`. A unit drawn for the first time starts at −∞.
  - **The unit layer**:
    - a morphing unit goes into both types' groups;
    - `writeInstance(unit, fadingOut, …, dithers, k)` writes its window to a fifth buffer, `unitDither` (`INSTANCE_DITHER_STRIDE` = 2);
    - the shader includes `bayerDitherFunctions` in every pass.
  - **`terrainTween.ts`** (pure): `createTerrainTweens` gives `receive`, `has` and `drawnAt` → `{ moving, ended }`.
  - **`terrain.ts`**: `chunksAround(cells)`, taken out of `dirtyChunks`, and `movingBlockGeometry(blocks)`.
  - **`terrainMesh.ts`**:
    - each chunk gets a `moving` mesh with its own material and vertex colours; it casts and receives shadows;
    - that mesh is rebuilt every frame while something in the chunk tweens;
    - the chunks read terrain through an accessor that leaves tweening cells out;
    - a chunk is rebuilt when a tween in it ends.
- **Tests:**
  - **Node:**
    - `viewIntake.test.ts` › "Morph": **T35.12** (×2), **T35.13**, and a unit dying mid-morph.
    - `drawnUnit.test.ts`: the windows are complementary (property test) and exact at the ends; the untouched-slot check includes the new buffer.
    - `terrainTween.test.ts`: **T48.6** (×2), **T48.7**, the restart, and pause and game speed as for the Corpse.
    - `terrain.test.ts`: moving-block geometry and winding, and `chunksAround`.
    - `rendererView.test.ts`: the expected literal gains `morph: null`.
  - **Chromium, `units.test.ts`:**
    - the cross-fade, for Cube→Ball and D20→Pyramid:
      - at share 0.5, every pixel equals the old mesh drawn alone or the new mesh drawn alone;
      - each covers 30–70 % of the pixels where the two differ;
      - at shares 0 and 1 the picture is exact;
    - the shadow is exact at both ends.
  - **Chromium, `terrain.test.ts`:**
    - **T48.7**, sinking and rising next to a block:
      - as the tween starts the picture equals the old terrain, and at its end the new terrain, apart from 1-pixel edge lines;
      - half way it differs from both;
      - the neighbour's face shows above the moving top.
    - **T48.8.**
    - The references are fed the same views, so the fog is identical.
  - Mutation checks run by hand, each caught:
    - **terrain:**
      - no null for tweening cells (the hole);
      - no top-colour blend;
      - no below-ground discard;
      - tween when visible only now;
      - restart from the old height;
      - wall-clock tween timing;
    - **Morph:**
      - restart from the old type's scale;
      - fade from the first type;
      - a first-drawn unit tweens;
      - no dither discard;
      - windows not complementary.
  - The full suite passes, and both builds bundle.
- **Limitations and follow-ups:**
  - **The Flag beam foot** on a unit anchor uses the new type's mesh height × the tweened scale, so it jumps on a morph between shapes of different heights.
  - **Moving blocks cost a re-upload:** a chunk's moving geometry is rebuilt and uploaded every frame while any block in it moves.
  - **Game speed** (09's note, as for the Corpse): at 2× the drawn Tick steps.
  - At a tween's ends, the moving block's edges rasterise a pixel differently from the chunk's (1-pixel lines at seams).
  - None of this has been seen on screen. The demo has no units or digging (26).
  - **The Map needs amending if the user accepts:** [48]'s neighbour-face text (decision 6) and the catalogue's placement of T35.12, T35.13 and T48.6 (decision 9).
  - **Review leftovers:**
    - the exact-ends `mix` shape now appears in 5 places;
    - `terrainTween.ts` copies the intake's one-Tick-behind clock;
    - `moveBlocks` repeats `chunksAround`'s cell-to-chunk arithmetic;
    - the flat cell index `k` is part of the `TerrainTweens` interface;
    - `writeInstance` takes five buffers (8 parameters), and the new attribute took about 9 edits;
    - the `drawnUnit` window test copies the 64-step Bayer count.
