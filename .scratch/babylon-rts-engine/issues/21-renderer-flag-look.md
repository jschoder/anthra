# 21 — Renderer: Flag look

**What to build:** The Player sees their Flags as signed off in the flag2 prototype: a thin ground ring, a beam in the Faction colour, and a spinning hexagon coin with the kind symbol hovering above. A placed Flag shows at once as a ghost and turns solid when the sim confirms it.

**Blocked by:** 06, 17

**Status:** done

Reference: [spec](../spec.md) § Renderer (Flag look). Map decision 44; prototypes `flag2.html` and `flags.html`.

- [x] Ring only for Cell anchors on a known cell; the coin hovers 2.5 above the floor, also over unit anchors (no ring there)
- [x] Coin: solid frame, see-through pane, flat kind symbol on both faces (sword, heater shield, speech bubble, eye)
- [x] Assigned count, assigned-unit marks and volume are not drawn
- [x] Fade in is the fade-out reversed (40 % ↔ full size, 350 ms), for every cause; drawn in the Faction colour with no blend
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T24.9

## Implementation notes

- **Decisions made here (open to the user's review):**
  1. **Ghost** (the user's choice).
     - `startRenderer` now returns `{ show(view), placeFlag(factionId, input) }`. Nothing calls `placeFlag` yet, because the input UI is out of scope.
     - A ghost turns solid at the first *new* Flag (no visual yet) with its faction, kind and anchor. Ghosts are matched oldest first.
     - With no such Flag by view `GHOST_CONFIRM_VIEWS` (2) after placing, the input counts as dropped and the ghost fades out. The Worker protocol is unchanged.
  2. **Beam light on the terrain: in** (the user's choice).
     - It works as in the prototype: a pool `(1 − d/r)²`, times how much the face turns toward the light, times `(1 − k)`. So it is less in fog, and there is none on void.
     - It shows at most `MAX_TERRAIN_LIGHTS` = 32, taken from the lights whose pool reaches the screen.
  3. **Halo (GlowLayer): out** (the user's choice).
  4. Fades and spin run on **wall-clock** time, as the prototype, fog and the conversion tween do.
  5. A fade goes linearly from the opacity and size shown at that moment to its target over `FLAG_FADE_MS`. Sizes run between an **absolute** 40 % and 100 %.
     - The prototype's fade out shrank to 0.4 × the size shown. The two agree whenever a fade starts from full size.
     - A dying Flag stays where it was last drawn and stops spinning. A ghost doesn't spin. Both follow the prototype.
  6. **Hover:**
     - The coin's underside hovers 2.5 above the anchor cell's remembered top, so 1.5 above a block's top. On a unit it hovers 2.5 above the floor (0).
     - The beam starts at the cell's top, or at the anchor unit's top.
     - All of this follows the prototype's `placeOf`.
  7. **Symbol:**
     - It is a flat white mask, drawn with Canvas2D (even-odd fill) into one `DynamicTexture` per kind. It sits on a decal on each pane face, and the front one is turned by π so neither reads mirrored.
     - The prototype instead rendered the 3D symbol mesh to a texture. Its shade of the faces turned to the viewer (≈ 0.86) is kept as `SYMBOL_SHADE`.
  8. **Materials:** one set per colour, shared by every Flag of that colour.
     - A Flag's opacity is its meshes' `visibility`. The beam and ring ShaderMaterials read it in `onBindObservable`.
     - Nothing casts a shadow, and nothing is fogged.
- **Structure:**
  - `src/renderer/flagIntake.ts` (pure): `createFlagIntake(colourOf)` with `receive(view, now)`, `placed(factionId, input, now)` and `drawnAt(now, unitAt)`.
    - It returns `DrawnFlag { key, kind, colour, x, z, floor, beamFoot, ring, size, opacity, spin }`. There is no volume and no assigned count.
    - It holds one visual per Flag or ghost, in one of three stages: `ghost`, `live` or `dying`.
    - Constants: `FLAG_FADE_MS`, `FLAG_FADE_SIZE`, `GHOST_OPACITY`, `FLAG_SPIN_DEG_PER_S`, `GHOST_CONFIRM_VIEWS`.
  - `src/renderer/flagSymbols.ts` (pure): `FLAG_SYMBOLS`, the prototype's outlines:
    - Attack: `swordFlatHandle`;
    - Guard: `heaterRim`;
    - Persuade: `speech`;
    - Explore: `eye`.

    They are normalised to the shared box, the sword allowed 1.1.
  - `src/renderer/flags.ts` (Babylon): `createFlagLayer(scene, camera)`, `flagLight(flag)` and `coinMiddle(flag)`.
    - The geometry is shared: the hex frame (rims, edge, hole wall), the pane, the decal, the beam and the ring.
    - Each Flag gets a node set (clones), keyed by `DrawnFlag.key` and disposed once the key is gone.
    - The beam is drawn in rendering group 1, on the depth left by group 0, with additive blending.
  - `terrainMesh.ts`:
    - the `TerrainFog` plugin also runs the light loop, reading a 32×2 float texture;
    - `draw(now, onScreen, lights?)`;
    - `TerrainLight`.
  - `RendererView.flags` comes from both kinds of view, and `nothingSeen` has none.
  - `DrawnUnit.id` is new: `renderer.ts` gives the intake each anchor unit as drawn. Its top is `y + scale · group height`.
- **Tests:**
  - Renderer-node, `flagIntake.test.ts`:
    - **T24.9** (three tests):
      - the Observer view through a real Match and `rendererView`;
      - each faction's own view;
      - a ghost in its placer's colour.
    - Anchors:
      - Cell anchors over floor and over a known block;
      - a ghost on an unexplored cell, with no ring;
      - a unit anchor following the unit;
      - a unit never drawn, so not drawn;
      - a dying Flag holding its place.
    - Fades:
      - a fade in and a fade out;
      - fading in equals fading out reversed (a property);
      - nothing jumps at any event (a property over appear, vanish and ghost events);
      - a replacement.
    - Spin.
    - The ghost:
      - shown at once;
      - confirmed, also on a unit;
      - dropped;
      - not confirmed by an old Flag, another kind, another anchor or another faction;
      - two ghosts confirmed in order.
    - Volume and assigned count are not drawn.
  - Chromium, `flags.test.ts` (pixel relations):
    - every material compiles, for all 4 kinds × 2 colours;
    - the coin is in the Faction colour;
    - the symbol is brighter than the pane, on both faces;
    - a ghost is fainter (coin and beam);
    - the ring shows only when drawn;
    - the light tints the floor near the foot, and leaves it unchanged past its radius.
  - Mutation checks run by hand, each caught:
    - no restart from the shown look;
    - ghost count `>`;
    - spin while dying;
    - no kind match;
    - ring always;
    - a dying Flag following its unit;
    - one fixed colour;
    - the back decal hidden;
    - the ring always enabled;
    - the beam ignoring opacity;
    - no terrain light;
    - a fixed material colour.
  - Smoke run of the web build in headless Chrome: no shader errors. The demo places no Flags, so the Flag look itself is covered by the Chromium tests.
- **Limitations and follow-ups:**
  - **Ghost drop rule:** a main thread lagging 2 or more views behind reads a late confirmation as a drop. The ghost fades, then the Flag fades in fresh.
  - **For the input UI ticket:** call `placeFlag` alongside the `inputs` message.
  - Flags beyond the 32 nearest the screen cast no light. Every lit terrain fragment loops over up to 32 lights.
  - The flat mask loses the prototype's two-tone sword tip (a faceted cone).
  - Transparent Flag parts sort per mesh, so coins overlapping on screen may sort imperfectly.
  - **Review leftovers:**
    - the `glsl` helper is copied from `units.ts`, and `withTimeout` is a third copy in the browser tests;
    - the unit top is computed in `renderer.ts` from the unit layer's groups;
    - `TerrainFog` now does fog and light;
    - `add(factionId, kind, anchor, …)` in the intake takes a parameter clump.
