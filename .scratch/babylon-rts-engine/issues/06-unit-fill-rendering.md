# 06 — Unit fill rendering

**What to build:** Units in the view are drawn as geometric meshes filled with their Faction colour up to `Health / MaxHealth`, with a milky see-through empty part. Faces turned toward screen-left are lighter, the sun follows the camera's Facing, and units cast full-silhouette shadows. This is the look picked in the tea-light-fill prototype.

**Blocked by:** 04, 05

**Status:** ready-for-agent

Reference: [spec](../spec.md) § Renderer (Unit fill rendering, Faction colour), § UnitType, UnitTypeVisual, Unit. Map decisions 24, 27, 29, 38; prototype `tea-light-fill.html` in the Map's `prototypes/`.

- [ ] `UnitTypeVisual` registry `{ id, createMesh(scene), motion }`; startup throws on any vertex outside the radius-1 footprint; drawn scale `collisionRadius / 1000`, rotated by Heading
- [ ] Fixture visuals for the four test shapes: ball, cube, pyramid, d20
- [ ] Hand-written ShaderMaterial with two thin-instance groups per UnitType (solid; see-through, no depth write, no sorting); per instance a matrix plus a `vec4` (colour, fill)
- [ ] Height-linear fill with exact endpoints, smoothed fill edge, milky empty part at opacity 0.25 for every faction
- [ ] Sun at 35° elevation, direction 195, following Facing; shadow map fitted to the view and texel-snapped; unit shader discards world Y < 0
- [ ] `FactionId → colour` table from the Renderer-only config, with `NEUTRAL_COLOUR` fixed
- [ ] Headless runs build no meshes
- [ ] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T27.1–T27.9, T29.1, T29.2, T29.5, T24.1, T24.3, T24.4, T24.5, T41.7, T41.11
