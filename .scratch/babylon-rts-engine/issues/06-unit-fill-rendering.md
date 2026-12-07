# 06 — Unit fill rendering

**What to build:** Units in the view are drawn as geometric meshes filled with their Faction colour up to `Health / MaxHealth`, with a milky see-through empty part. Faces turned toward screen-left are lighter, the sun follows the camera's Facing, and units cast full-silhouette shadows. This is the look picked in the tea-light-fill prototype.

**Blocked by:** 04, 05

**Status:** done (eb85ed4)

Reference: [spec](../spec.md) § Renderer (Unit fill rendering, Faction colour), § UnitType, UnitTypeVisual, Unit. Map decisions 24, 27, 29, 38; prototype `tea-light-fill.html` in the Map's `prototypes/`.

- [x] `UnitTypeVisual` registry `{ id, createMesh(scene), motion }`; startup throws on any vertex outside the radius-1 footprint; drawn scale `collisionRadius / 1000`, rotated by Heading
- [x] Fixture visuals for the four test shapes: ball, cube, pyramid, d20
- [x] Hand-written ShaderMaterial with two thin-instance groups per UnitType (solid; see-through, no depth write, no sorting); per instance a matrix plus a `vec4` (colour, fill)
- [x] Height-linear fill with exact endpoints, smoothed fill edge, milky empty part at opacity 0.25 for every faction
- [x] Sun at 35° elevation, direction 195, following Facing; shadow map fitted to the view and texel-snapped; unit shader discards world Y < 0
- [x] `FactionId → colour` table from the Renderer-only config, with `NEUTRAL_COLOUR` fixed
- [x] Headless runs build no meshes
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T27.1–T27.9, T29.1, T29.2, T29.5, T24.1, T24.3, T24.4, T24.5, T41.7, T41.11

## Implementation notes

- **Draw calls (user decision: keep Babylon's `separateCullingPass`):** the see-through group draws back faces, then front faces. A UnitType therefore costs 3 draws (1 solid + 2 see-through), constant whatever its unit count. T27.4 in the catalogue was amended to match.
- **Views:** the Observer view's units are `ViewUnit = Unit & { maxHealth }`, where `maxHealth` is taken under the owner faction's Tech ([29]). The fill is `health / maxHealth`.
- **Meshes** (`src/renderer/units.ts`):
  - Each UnitType is one mesh whose MultiMaterial covers two SubMeshes over the same index range (solid, see-through). Two meshes sharing the geometry don't work: thin-instance buffers live on the Geometry, so the meshes would clobber each other.
  - Per instance there is a matrix plus `unitData` (rgb = Faction colour, a = fill). Buffers grow by doubling.
  - A type with no units is disabled, because Babylon would otherwise draw the bare mesh at the origin.
  - `alwaysSelectAsActiveMesh` is set, because the batch's bounding box is stale.
  - Startup:
    - builds every visual eagerly and bakes its transform;
    - checks the visual's `id` against its key;
    - checks the footprint `X² + Z² ≤ 1 + 1e-6` (`FOOTPRINT_TOLERANCE`): vertices built on the circle land a few float32 ULPs outside it;
    - takes `meshHeight` as the maximum Y.

    Base at Y = 0 and front toward +X are documented on `UnitTypeVisual` but not checked.
  - Errors read `visuals.<id>…`.
- **Shader:**
  - The back test is normal-based (`dot(n, viewDir) < 0`), not `gl_FrontFacing`, which `separateCullingPass` flips.
  - The fill edge is smoothed over `EDGE_WIDTH_PX` = 1.5 using `fwidth`.
  - The see-through fade only blends inside the fade (`shell < 1.0`). SwiftShader's `mix(x, y, 1.0)` isn't exactly `y`, and that leaked faction colour into the shell by one step.
  - The below-ground discard is `vWorld.y < -0.001 - fwidth(vWorld.y)`. The pixel of tolerance removes the prototype's dashed dots along inner bottom edges under MSAA (edge pixels are shaded at the pixel centre, past the face).
- **Sun and shadows** (`src/renderer/sun.ts`, `scene.ts`):
  - `sunDirection`, `keyLightDirection`, `visibleGround` and `fitShadow` are pure.
  - The map size goes up in steps of 4 world units with 1 unit of slack for the half-texel snap. The depth pad is 5.
  - PCF high quality, strength 0.45, bias 0.00005.
  - Babylon doesn't cull shadow casters. `getCustomRenderList` keeps only casters whose bounding box is over the fitted ground, plus `alwaysSelectAsActiveMesh` meshes (the unit batches). Until the first frame fits it, readiness checks get the whole list.
  - Block chunks cast ([41], deferred from 03).
  - The floor's polygon offset (`zOffset` 1, `zOffsetUnits` 4) lets a unit's base face win over the floor (T41.11).
- **Colours** (`src/renderer/factionColour.ts`):
  - A missing colour, or one that isn't sRGB `#RRGGBB`, is a load error. `Color3.FromHexString` would accept garbage silently.
  - A lookup for a faction the config doesn't bind throws.
- **Wiring:**
  - `startRenderer(canvas, view, { config, unitTypes, visuals })` builds the colour table first, then the scene and the unit layer, and returns where later views go.
  - `main.ts` starts the Renderer on the first view only. A failed start isn't retried.
  - `gameVisuals` stays empty until 26. The fixture visuals (ball, cube, pyramid, d20) are in `test/fixtures/visuals.ts`.
- **Tests:**
  - Chromium runs without MSAA, so a unit covers the same pixels in every render.
  - Pixel relations use HSV saturation: shading only scales a colour, so every shade of the faction colour keeps its saturation, and the milky shell lowers it.
  - Heights on screen come from raycasts against a hidden probe mesh.
  - T27.2 skips rows within 1 % of the boundary (about 2 px). With the smoothed edge, the catalogue's literal "the pixel just above" can't hold.
  - T27.4 wraps `engine.drawElementsType` and splits main-pass draws from render-target draws.
  - T29.5 builds the shipped bin and the test CLI with rolldown (`write: false`) and checks that no `@babylonjs` and no `src/renderer` module is bundled.
  - T24.1 tests the colour table in Node, where the catalogue lists it. Nothing tests that `startRenderer` builds the table eagerly.
  - The sun property tests check the fit against Babylon's own `Matrix.LookAtLH` (float32, so tolerances of 1e-3 world units and 0.01 texel).
  - An extra Chromium test checks that an off-screen block chunk doesn't draw into the shadow map.
  - Mutations the tests catch:
    - caster culling off;
    - the texel snap removed;
    - the frustum shifted out of the box.
- **Follow-ups:**
  - About 1 px of a mesh below the floor still draws (the discard tolerance). Over the void that may show a sinking Corpse ([40]).
  - Units receive no shadows.
  - `RendererSetup`: CONTEXT.md lists "setup" under _Avoid_ for Match config. The name wraps the config plus the registries; rename it if this confuses.
  - Review smells left as they are:
    - `withTimeout` and the canvas/engine stage setup are copied from `terrain.test.ts`;
    - `GroundRect` has the same shape as `PanBounds`;
    - the floor's polygon offset sits in the terrain module for a unit concern;
    - the `-0.001` ground tolerance appears in both the terrain and unit shaders.
