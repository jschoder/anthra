# Fill rendering technique

Type: grilling
Status: resolved
Blocked by: 11, 38

## Question

Using the findings from [11 - research on fluid-fill techniques](11-research-fluid-fill-techniques.md), decide the concrete technique the generic fill component (from [06](06-fill-rendering-approach.md)) uses to visually fill a mesh from milky-white to faction colour.

## Answer

Grilling paused once while [38 - Research: minimalist dark-theme unit rendering](38-research-minimalist-dark-unit-rendering.md) collected candidate looks. A glass-and-liquid look was tried first, then set aside for a minimalist one.

The prototype is at https://claude.ai/artifact/XEYcWFHU3WmsR6otzfWDBL, with a copy in [prototypes/tea-light-fill.html](../prototypes/tea-light-fill.html). Its header records the chosen values, and it opens on the "★ Chosen look" preset.

**Fill**
- **Height-linear.** The boundary is at `fill × meshHeight` along the mesh's own height (`fill = health / maxHealth`, [ADR 0005](../docs/adr/0005-health-replaces-energy.md)). "Equally full" means the boundary is at the same relative height, not that the volume is the same.
- **Rises from the base.** There is no extra faction cue for near-dead units.
- **Exact endpoints.** At fill 1 there is no empty part, and at fill 0 there is no colour.

**Look (chosen 2026-11-30)**
- **Units:** flat Minimal style, faction colour below the fill line.
  - **Sides:** the left side is lighter (0.85) and the right side darker (0.6), relative to the screen. The change between them is gradual (blend width 0.5), so flat sides keep two distinct tones while curved shapes shade smoothly. The top gets no side tone; the key light shades it (unlit side brightness 0.62).
- **Empty part:** a see-through milky white at opacity 0.25, the **same for every faction** (no faction tint). This is what keeps a near-white Neutral readable ([24](24-faction-color-config.md), amended).
- **Light:** sun at 35° elevation, direction 195. It **follows the camera facing**, so all 4 facings look the same.
- **Shadows:** units cast crisp shadows (strength 0.45, softness 0.02).
- **No** halo, glow, rim, outline or contact shadow.
- **Terrain values from the same session** go to the terrain ticket ([41](41-terrain-rendering-prototype.md)): floor brightness 0.8, wall brightness 1.2, wall side light 0.1.

**Technique**
- **ShaderMaterial:** hand-written GLSL kept as strings in code, not NodeMaterial. It matches [29](29-mesh-submesh-customization.md)'s rule that units are defined in code with no asset files.
- **Two thin-instance groups per UnitType, built from the same mesh:**
  - **Solid group:** draws the filled part. Through the opening, its inner back faces show as the flat fill surface, by shading them with an upward normal.
  - **See-through group:** draws only the empty shell. It is blended, drawn after the solid group, writes no depth, and draws back faces before front faces.
- **Per-instance data:** the instance matrix (position, Heading, and later the hop offset from [39](39-unit-motion-visual-hop-roll.md)), plus one `vec4`: rgb is the faction colour including the conversion blend ([24](24-faction-color-config.md)), and a is the fill. Both groups share the buffers.
- **Instancing in the vertex shader:** it must use Babylon's `instancesDeclaration` / `instancesVertex` includes and `finalWorld`. The prototype's `worldViewProjection * position` ignores instance matrices ([38 findings §9](38-research-findings.md)).
- **No sorting of see-through shells.** All shells are the same colour at the same opacity, so the order they are drawn in doesn't change the result. **Constraint:** giving the empty part a faction tint reopens sorting.
- **Shadows:** every unit casts its full silhouette as a solid shadow, whatever its fill. This uses Babylon's standard depth pass, which supports thin instances; no custom shadow shader is needed.
- **Smoothed fill edge, shader-only.** The browser's edge smoothing doesn't apply to discarded pixels, so the shader smooths the edge itself:
  - **Front edge:** the solid group's front faces run about 1.5px (`fwidth`) past the fill line and fade into the fill-surface colour.
  - **Back edge:** the see-through group's inner faces fade from the fill-surface colour into the shell.
  - When the empty part is solid (opacity 1), the edge is a 1px `fwidth` step.
- **Shader comments must not contain `;`.** Babylon's shader preprocessor splits on it, the rest of the comment becomes code, and the material fails to compile. The mesh then disappears while still casting a shadow.

**New/changed CONTEXT terms:** **Fill level**, now worded as "see-through milky white, the same for every faction". **Faction colour**: Neutral is almost white.

## Testing Decisions

Moved to [33](33-testing-strategy-scope.md#catalogue) as `T27.*`.

## Out of Scope

- Halos and glow. They are not part of the chosen look. If they come back, `customEmissiveColorSelector` is per mesh and would not work with batching ([38 findings §9](38-research-findings.md)).
- Hop/roll motion: [39](39-unit-motion-visual-hop-roll.md).
- The death visual: [40](40-death-visual-sink.md).
- Terrain (floor, walls, wall side light, the wall seams and wall-top stripes found in the prototype): [41](41-terrain-rendering-prototype.md).
- Fog rendering: [30](30-sim-render-module-boundary.md).

## Known prototype glitch

- In see-through mode, faint dashed diagonal lines appear on the fill surface. They follow the triangle edges of the inner faces. This needs fixing during implementation.

## Amended by 35

[35](35-morph-runtime-spawn.md): during a morph tween (`MORPH_TWEEN_MS`), the old mesh and the new mesh are drawn at the same tweened scale, with a **dithered** fade (a pattern discard). Both stay in their solid groups, so the no-sorting technique is unchanged. The fade is slightly grainy, because discarded pixels get no MSAA.

## Amended by 39

[39](39-unit-motion-visual-hop-roll.md) adds Slosh, a tilt of the fill line:
- **The fill boundary is a plane, not a level.** The test is `h ≤ f + tx·x + tz·z`, with `x`, `z` the normalised footprint coordinates. The plane always crosses the footprint centre at `f`. The edge smoothing is unchanged: it uses the distance to the plane.
- **Fill surface:** the inner back faces are shaded with the plane's normal instead of straight up.
- `|tilt|` is clamped to `min(f, 1−f)`, so the exact endpoints still hold.
- **Per-instance data** gains a second `vec4` (tilt x, tilt z, two spare). The instance matrix carries the hop offset.
- **Height-linear** holds exactly at rest. While the unit moves it holds at the footprint centre.
