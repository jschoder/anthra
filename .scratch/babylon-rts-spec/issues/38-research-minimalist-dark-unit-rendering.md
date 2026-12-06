# Research: how minimalist dark-theme games render units

Type: research
Status: resolved

## Question

How do games with a minimalist dark look render their bright, smooth objects on a dark background, and which of those looks would suit our units? The goal is a set of candidate looks that [27 - Fill rendering technique](27-fill-rendering-technique.md) can try out in the prototype and choose between.

Starting points are the visual references the user gave: Mini Motorways (dark mode) and Outhold. Include other minimalist games with dark backgrounds where they add a distinct technique; minimalist RTS and swarm games are especially relevant (e.g. Rymdkapsel, Auralux, Eufloria, Osmos).

For each game, find out:
- **Shading model:** unlit flat colour, per-face tones (top, side, side), smooth lambert, toon bands, or baked lighting.
- **Shadows:** whether there are any, their direction and length, whether they are hard or soft, and whether they are real shadow maps or faked (decals, extruded quads, screen-space offset).
- **Glow:** whether there is a halo or bloom, how it's done, and which objects get it.
- **Edges:** bevels, rounded corners, outlines, rim light.
- **Colour use:** how many hues, how saturated, how the background and terrain stay neutral, and how brightness separates objects from the floor.
- **State inside a shape:** how they show progress, capacity or demand on an object (pie fills, stacked pips, rising fill, colour change). This is the closest analogue to our health fill.
- **Readability:** how the look holds up when objects are small and there are many of them.

## Answer

Full findings with citations: [38-research-findings.md](38-research-findings.md). None of the studios has published anything on how its units are rendered. Most technique details are therefore **inferred** from official screenshots and labelled as such. The developer sources that do exist are the Osmos GDC 2010 slides, Mini Metro changelogs, and the store pages and devlogs.

Recommended direction (for [27](27-fill-rendering-technique.md) to decide):
- **Shading:** Unlit or near-unlit units, with volume from 2–3 discrete face tones rather than smooth shading. The tones are applied as a multiplier after the fill mix, so the hard `fwidth` fill edge is unaffected.
- **Background:** Keep it a dark, desaturated neutral, as every reference does.
- **Light:** Lock the light to the camera facing so all 4 facings look the same.
- **Glow:** Faint, and only in the faction's own hue. For batched units it must come from per-instance data:
  - either `GlowLayer.referenceMeshToUseItsOwnMaterial`,
  - or a thin-instanced additive halo quad.
  
  The prototype's `customEmissiveColorSelector` is per mesh, so it would give every batched unit the same halo colour.
- **Vertex shader:** The prototype's vertex shader also needs the instance includes (`finalWorld`) before batching works.

Candidate looks for the preset dropdown:
1. **Night Motorway**: Mini Motorways
2. **Rymd Facets**: rymdkapsel
3. **Outhold Glow**: Outhold
4. **Metro Outline**: Mini Metro
5. **Swarm Halo**: Auralux / Eufloria
6. **Rim State**: Osmos
7. **Headlight**: Mini Motorways Night Lights; this is an add-on to another look

## Constraints from the spec

- Orthographic isometric camera with four 90° facings ([15](15-camera-projection-framing.md), [16](16-camera-qe-rotation.md), [ADR 0003](../docs/adr/0003-discrete-snap-camera-rotation.md)).
- Terrain is matte anthracite with no bright walls. Colour belongs only to units, with exactly one colour per faction ([24](24-faction-color-config.md)); Neutral is grey.
- One mesh per UnitType, built in code from geometric shapes; no asset files ([29](29-mesh-submesh-customization.md)).
- Fill is health / maxHealth, height-linear, and rises from the base with a hard anti-aliased edge (decided so far in 27's grilling).
- Many units drawn at once, so thin-instance batching should still work ([11](11-research-fluid-fill-techniques.md)).

## Expected output

`38-research-findings.md`, cited to primary sources where they exist: developer talks, postmortems, devlogs, interviews and engine docs. Where a technique can only be inferred from screenshots, say so explicitly.

End the findings with a short list of **candidate looks**. For each one, give its name, the game it comes from, what it looks like, how to build it in Babylon.js, and the parameters it needs. These are the looks that will be added to the prototype's preset dropdown.

## Context

- The prototype so far is at https://claude.ai/artifact/XEYcWFHU3WmsR6otzfWDBL. It offers a **Glass** style (a frosted or clear glass shell around a glowing liquid) and a first-guess **Minimal** style (flat colour, key-light shading, optional halo and shadows).
- The user's direction is the Minimal style: a dark background with smooth, bright objects, as in the references above.
