# Research findings: how minimalist dark-theme games render units

Type: research
Answers: [38 - research question](38-research-minimalist-dark-unit-rendering.md)
Feeds: [27 - fill rendering technique](27-fill-rendering-technique.md)

## Question

How do minimalist games with a dark background render bright, smooth objects, and which of those looks suit our units (orthographic isometric camera, 4 facings, matte anthracite terrain, one colour per faction, height-linear fill with a hard AA edge, thin-instance batching)?

## Sources and method

- **Developer sources are thin on rendering.** None of the studios has published a talk, postmortem or devlog about how its units are shaded, shadowed or made to glow. What they did publish (store pages, devlogs, changelogs, one GDC slide deck) is cited below. Everything else is **inferred** from official Steam store screenshots, which I downloaded and looked at. Hex values were sampled from those JPEGs, so treat them as approximate.
- The engine side was checked against doc.babylonjs.com and the `BabylonJS/Babylon.js` source on GitHub (`master`, line numbers as of 2026-11-29).
- Labels used below: **[dev]** = developer statement, **[inferred]** = read from screenshots, **[source]** = Babylon.js docs or source.

---

## 1. Mini Motorways (Dinosaur Polo Club), night mode

What the developer says:
- Night mode is a colour palette that can be chosen per map: "Select different colour palettes on every map, including Colourblind and Night Modes" [dev] ([Steam](https://store.steampowered.com/app/1127500/)).
- The Night Lights update added "Headlights for Night Mode!" to cars [dev] ([Dinosaur Polo Club blog](https://dinopoloclub.com/2022/05/11/mini-motorways-comes-to-nintendo-switch-with-night-lights-update/)).
- The developers say they "rely very heavily on color". Mini Metro paired colours and shapes with "a neutrally colored background", but Mini Motorways' terrain "requires a more detailed background" [dev] ([Game Developer interview](https://gamedeveloper.com/audio/-i-mini-motorways-i-and-the-delicate-art-of-marrying-complexity-and-minimalism)).

Read from the night-mode Steam screenshot `ss_d34e19…` [inferred]:
- **Shading model:** Unlit flat colour with **per-face tones**. A destination is a rounded square with one or two copies stacked behind it, offset down-right, so it reads as an extruded block. The top is the bright colour and the visible side is a darker, hue-shifted tone. Sampled values: red top `#FF4E66`, side `#BE2655` (about 0.7 of the brightness, shifted toward magenta). Blue top `#4485AF`, side `#175890`. There is no gradient and no specular.
- **Shadows:** Long, **hard-edged**, flat-tone shadows at about 45° toward the bottom-right of the screen, about 3× the block's apparent height. The shadow is a uniform darker shade of whatever it falls on (ground `#2B313F` → shadow about `#232732`, roughly ×0.8). It has no penumbra and looks like a flat projected polygon. Trees and terrain steps cast shadows in the same direction. Whether this is a real shadow map or a faked projection can't be told from stills.
- **Glow:** None on buildings or houses. The only light effect is a small whitish **headlight wedge** in front of each car and train.
- **Edges:** Rounded corners, no outlines. Edges are separated by tone steps and by the shadow.
- **Colour use:** About 5 saturated, mid-to-high-luminance hues on a dark desaturated slate ground. Roads are a lighter neutral grey with light-grey outlines. The background stays chromatically quiet. Objects are separated from the floor by brightness and saturation.
- **State inside a shape:** Demand is shown as **stacked pin icons** on top of a destination (one, two or three pins). Nothing fills inside a building.
- **Readability:** Cars are tiny flat rectangles in the house colour. At that size the headlight wedge is the most visible cue for heading.

## 2. Outhold (Tellus Games)

What the developer says:
- A "short, minimalistic incremental game". It is made with **Godot**, and the native downloads "offer better performance and graphics" than the web build [dev] ([itch.io](https://tellusgames.itch.io/outhold)).
- Update 0.2.0: "The colors and visual style has been updated" [dev] ([devlog](https://tellusgames.itch.io/outhold/devlog/1063363/update-020)). Update 0.1.2: "Added some graphic options" [dev] ([devlog](https://tellusgames.itch.io/outhold/devlog/1024257/update-012)).
- The store page says nothing about rendering [dev] ([Steam](https://store.steampowered.com/app/3767740/Outhold/)).

Read from 5 Steam screenshots [inferred]:
- **Shading model:** Unlit flat top with **one darker side band**, a pseudo-extrusion seen from above. The level slab has top `#30F1C5` and side `#149189` (about 0.55). The gold "crystal" cube is drawn as a true 3-tone cube with hue-shifted sides: top `#FFFC6D`, left `#FCBC75`, right `#EB9947`. Skill-tree tiles use the same top-plus-side-band construction.
- **Shadows:** Very long diagonal shadows toward the bottom-right that **fade with distance**. Right next to the caster the shadow is about `#1B1D2A` on a `#252034` background, and it blends back into the background a few object-heights away. They are soft-edged and gradient, so this is probably a sprite or shader effect rather than a shadow map, but that can't be confirmed.
- **Glow:** A soft, large, low-intensity halo in the object's own colour around bright slabs and tiles (background `#252034` → about `#27253A` near the slab). UI text also has a soft white glow. The Godot engine and the "better graphics" note fit a post-process glow, but that is not confirmed.
- **Edges:** Slightly rounded corners, no outlines. Unowned skill nodes are drawn as **outline-only** squares, and owned ones are solid.
- **Colour use:** 4–5 fully saturated hues (teal, pink-red, magenta, yellow) on a dark, desaturated violet-grey. The background is the only neutral.
- **State inside a shape:** Enemies are plain flat dots with no health indicator inside the shape. Damage is shown as floating numbers. Skill nodes use outline-only for locked and solid for unlocked.
- **Readability:** Enemies are small flat saturated discs with no shading or shadow, and they stay legible in dense streams because only hue and brightness carry them. The terrain, not the units, carries the 3D look.
- **Caveat for us:** In Outhold the **terrain is the bright object** (a bright teal slab) and the path is dark. Our spec has the opposite: dark terrain, bright units. Only the unit treatment and the shadow/halo style carry over.

## 3. Mini Metro (Dinosaur Polo Club)

What the developer says:
- It has "Colorblind and night modes" [dev] ([Steam](https://store.steampowered.com/app/287980/)).
- They used Unity "as little more than a cross-platform C# engine" with "no use of the editor", so the visuals are drawn from code [dev] ([postmortem](https://www.gamedeveloper.com/audio/postmortem-dinosaur-polo-club-s-i-mini-metro-i-)).
- Alpha 12: "To increase visibility, the station expiry timer now begins empty and fills up, rather than beginning full and emptying" [dev] ([Dinosaur Polo Club blog](https://dinopoloclub.com/?p=788)). Alpha 5: "The overflow timer pauses when one or more trains are at a station" [dev] ([blog](https://dinopoloclub.com/2014/03/06/mini-metro-alpha5/)).

Read from the dark Steam screenshot `ss_f9561e…` [inferred]:
- **Shading:** Fully unlit 2D. **Shadows:** none. **Glow:** none.
- **Edges:** Stations are white **outline-only** shapes with a dark interior, drawn with thick, uniform strokes.
- **Colour use:** A near-black warm background (`#150A10`), light-grey land, and 4+ saturated line colours. Neutral white is used for stations and passengers.
- **State inside a shape:** Waiting passengers are **stacked small shape-pips** beside the station. Overcrowding is a translucent dark **disc that grows radially** around the station (inferred from the screenshot), and the developers deliberately made it fill up rather than drain [dev, above].
- **Readability:** Holds up at very small sizes because state is carried by shape and count, not shading.
- **Relevance:** Their "fill up, don't drain, for visibility" choice backs our rising fill from the base. Unlike our fill, though, their timer grows from empty toward danger.

## 4. rymdkapsel (grapefrukt games)

- The developer pages describe gameplay only. There is nothing on visuals [dev] ([Steam](https://store.steampowered.com/app/253790/), [grapefrukt.com](https://grapefrukt.com/rymdkapsel/)).

Read from Steam screenshots [inferred]:
- **Shading model:** True **isometric**, fully unlit, with **exactly 3 tones per object, one per face orientation**. The resource cube has top `#8EF2E6`, left `#61D4C5` (about 0.85) and right `#409085` (about 0.6), with no hue shift. Pyramids and slabs follow the same rule. It is the closest reference to our camera.
- **Shadows:** Only a tiny dark contact sliver under small props. There are no cast shadows.
- **Glow:** None, apart from a light-blue line effect for minion actions.
- **Edges:** No outlines. Rooms are separated by **dark gaps**, background showing between flat floor plates.
- **Colour use:** A near-black navy background (`#0E1118`) with one mid-saturation hue per room type. Minions are tiny neutral white blocks.
- **State inside a shape:** Stockpiles are **vertical stacks of layers**, so height shows the amount. Rooms under construction are **coloured outlines** of the footprint, and finished rooms are solid. Both are close analogues of our empty-to-full fill.
- **Readability:** The 3-tone rule keeps tiny cubes readable as 3D objects at around 20 px.

## 5. Auralux: Constellations (War Drum Studios / E McNeill)

- Developer: "vibrant minimalistic graphics, all pulsing to the rhythm of ambient music" [dev] ([Steam](https://store.steampowered.com/app/444130/)). Nothing more on rendering.

Read from Steam screenshots [inferred]:
- **Shading:** Planets are textured and lit (not flat). Units are **tiny emissive points** in the faction colour, with additive blending.
- **Glow:** A large, faint, faction-coloured radial halo around every owned planet. Unit swarms glow additively, so **dense clusters read brighter**. Upgraded planets show orbiting rings of units. Bright white flashes mark kills.
- **Shadows:** None. **Edges:** none.
- **Colour use:** Black background, one fully saturated hue per faction (blue, orange, green).
- **State:** Planet level is shown by rings or orbits around the planet, not by a fill inside it.
- **Readability:** It handles very large unit counts because each unit is just a glowing dot. Faction reads from hue alone.

## 6. Osmos (Hemisphere Games)

- GDC Independent Games Summit 2010 slides [dev] ([PDF](https://www.hemispheregames.com/misc/GrowingOsmos_IGS2010_final_print.pdf)):
  - Slide 15 is about a "binary render", where you click too many times and the mote explodes.
  - Slide 16, "continuous render of implicit state: visual warning avoids frustration", shows the same mote's **rim colour shifting continuously** from blue-violet ("mote smaller") to red ("mote larger") as its size relative to the player changes.
  - Motes were "composited and animated texture layers", with "flight-404 inspired particle systems".
- The store page mentions "dreamlike visuals" only [dev] ([Steam](https://store.steampowered.com/app/29180/)).
- **Shading:** Soft, textured, glowing discs. **Glow:** Each mote has a soft outer rim halo. **Shadows:** none.
- **Colour use:** A dark indigo background. Colour encodes state (threat), not ownership.
- **Relevance:** This is the only primary source showing a **rim or halo used to carry state continuously**.

## 7. Eufloria HD (Rudolf Kremers & Alex May)

- The store page has nothing on rendering [dev] ([Steam](https://store.steampowered.com/app/221180/)).
- Read from Steam screenshots [inferred]:
  - Asteroids have a **radial-gradient core glow** and a **hard dark outline**.
  - Owned asteroids get **faction-coloured rings**.
  - Seedlings are tiny sprites with an **additive white glow puff** while moving.
  - The background is a dark coloured gradient with a soft vignette.

---

## 8. Cross-game patterns

1. **Flat or near-flat shading wins.** Every reference avoids smooth Lambert gradients on small objects. Volume comes from **2–3 discrete face tones** (Rymdkapsel, Mini Motorways, Outhold) or from nothing at all (Mini Metro, Outhold enemies, Auralux units).
2. **Side tones are about 0.55–0.85 of the top tone,** often **hue-shifted** (Mini Motorways red → magenta, Outhold yellow → orange). Rymdkapsel uses pure value steps.
3. **Shadows, when present, are long, diagonal and fixed relative to the screen** (toward the bottom-right in Mini Motorways and Outhold). They are either hard and flat (Mini Motorways) or fade with distance (Outhold), and darken the ground by about ×0.75–0.8. Tiny moving units (Outhold enemies, Mini Motorways cars) get **no shadow** in either game.
4. **Glow is used sparingly** and almost always in the **object's own hue**, as a large faint halo. Outhold, Auralux and Eufloria have it. Mini Motorways and Rymdkapsel don't.
5. **The background is a dark, desaturated, slightly tinted neutral** (slate, violet-grey, navy, warm black). Colour lives only on the objects. This matches our anthracite and faction-colour rule.
6. **In-shape state** is shown with stacked pips or layers (Mini Metro, Mini Motorways, rymdkapsel), outline → solid (Outhold, Mini Metro, rymdkapsel), a radial fill that grows (Mini Metro), or a continuous rim hue (Osmos). Of these, the vertical stack in rymdkapsel is the closest match to our height-linear fill.
7. **Readability at small size** relies on silhouette plus hue plus luminance contrast with the floor. Shading detail disappears below about 20 px.

## 9. Babylon.js implementation notes

These apply to every look in section 10.

**ShaderMaterial and thin instances** [source]
- `ShaderMaterial` adds `#define INSTANCES` / `THIN_INSTANCES` when the mesh has thin instances ([shaderMaterial.pure.ts#L789-L796](https://github.com/BabylonJS/Babylon.js/blob/master/packages/dev/core/src/Materials/shaderMaterial.pure.ts#L789-L796)).
- The vertex shader must use `#include<instancesDeclaration>` and `#include<instancesVertex>`, which builds `finalWorld` and applies `world * finalWorld` for thin instances ([instancesVertex.fx](https://github.com/BabylonJS/Babylon.js/blob/master/packages/dev/core/src/Shaders/ShadersInclude/instancesVertex.fx), [instancesDeclaration.fx](https://github.com/BabylonJS/Babylon.js/blob/master/packages/dev/core/src/Shaders/ShadersInclude/instancesDeclaration.fx)), then project with `viewProjection * finalWorld`.
- **The current prototype's vertex shader uses `worldViewProjection * position`, which ignores instance matrices. This has to change before batching.**
- Per-unit fill level and faction colour go in a custom attribute, as in [11](11-research-findings.md). For example, one `vec4 unitData` with rgb = faction colour and a = fill, set through `thinInstanceRegisterAttribute` / `thinInstanceSetBuffer` with `static = false` ([thin instances doc](https://doc.babylonjs.com/features/featuresDeepDive/mesh/copies/thinInstances)).

**Shadows** [source]
- Thin instances are "supported for collisions, picking, rendering and shadows" ([thin instances doc](https://doc.babylonjs.com/features/featuresDeepDive/mesh/copies/thinInstances)). The shadow generator takes the thin-instance path ([shadowGenerator.ts#L1144](https://github.com/BabylonJS/Babylon.js/blob/master/packages/dev/core/src/Lights/Shadows/shadowGenerator.ts#L1144)).
- A non-deforming `ShaderMaterial` caster needs no `ShadowDepthWrapper`. The wrapper is only for custom deformation or alpha ([shadows doc](https://doc.babylonjs.com/features/featuresDeepDive/lights/shadows)).
- Filters:
  - Hard edges: PCF, WebGL2 only (`usePercentageCloserFiltering`, `filteringQuality`).
  - Soft edges that fade with distance: PCSS (`useContactHardeningShadow`, `contactHardeningLightSizeUVRatio` from 0 to 1).
  - `darkness`: 0 is the strongest shadow and 1 is no shadow ([shadowGenerator.ts#L676-L698](https://github.com/BabylonJS/Babylon.js/blob/master/packages/dev/core/src/Lights/Shadows/shadowGenerator.ts#L676-L698)).
- Directional-light frustum: `autoUpdateExtends`, `autoCalcShadowZBounds` ([shadows doc](https://doc.babylonjs.com/features/featuresDeepDive/lights/shadows)).

**Four facings: lock the light to the camera.**
- Every reference keeps its light direction fixed relative to the screen. To get the same look in all 4 facings, rotate the sun azimuth and the face-tone axes by the camera's facing (`lightFollowsCamera = true`).
- Shadows are cosmetic and outside SimCore, so this has no gameplay effect.
- Set it to `false` for a world-fixed sun. Shadows will then point up-screen after a 180° turn.

**Glow** [source]
- GlowLayer normally renders each mesh with **one emissive colour per mesh**: `material.emissiveColor`, or `customEmissiveColorSelector(mesh, …)`. That callback is per mesh, not per instance ([thinGlowLayer.ts#L274-L305](https://github.com/BabylonJS/Babylon.js/blob/master/packages/dev/core/src/Layers/thinGlowLayer.ts#L274-L305)).
  - A `ShaderMaterial` has no `emissiveColor`, so it would glow black.
  - The prototype's selector would give every batched unit the same halo colour.
- **Fix:** `glow.referenceMeshToUseItsOwnMaterial(mesh)`. The mesh is then drawn into the glow texture with its own material, thin instances included ([thinGlowLayer.ts#L387-L411](https://github.com/BabylonJS/Babylon.js/blob/master/packages/dev/core/src/Layers/thinGlowLayer.ts#L387-L411), [thinEffectLayer.ts#L934-L944](https://github.com/BabylonJS/Babylon.js/blob/master/packages/dev/core/src/Layers/thinEffectLayer.ts#L934-L944)).
- To draw only the coloured part into the glow pass, set a `glowPass` uniform in `onBeforeRenderMeshToEffect` and clear it in `onAfterRenderMeshToEffect` ([thinEffectLayer.ts#L216-L221](https://github.com/BabylonJS/Babylon.js/blob/master/packages/dev/core/src/Layers/thinEffectLayer.ts#L216-L221)). This comes from reading the source and is **untested**.
- Options: `intensity`, `blurKernelSize` (default 32), `mainTextureRatio` (default 0.5), `mainTextureSamples` ([glow layer doc](https://doc.babylonjs.com/features/featuresDeepDive/mesh/glowLayer)).
- **Cheaper alternative:** an **additive halo quad**, either a ground disc or a camera-facing quad. It is one extra thin-instanced draw for all units, needs no blur pass, and can be controlled per instance (fill, faction).
- `DefaultRenderingPipeline` bloom also works (`bloomThreshold` 0.9, `bloomWeight` 0.15, `bloomKernel` 64, `bloomScale` 0.5 as the example values) ([pipeline doc](https://doc.babylonjs.com/features/featuresDeepDive/postProcesses/defaultRenderingPipeline)). However, the milky-white empty part would bloom as well.

**Outlines** [source]
- `mesh.renderOutline` supports thin instances ([outlineRenderer.pure.ts#L128-L130](https://github.com/BabylonJS/Babylon.js/blob/master/packages/dev/core/src/Rendering/outlineRenderer.pure.ts#L128-L130)). Its width is `outlineWidth` in object units and its colour is **one `outlineColor` per mesh** ([#L157-L158](https://github.com/BabylonJS/Babylon.js/blob/master/packages/dev/core/src/Rendering/outlineRenderer.pure.ts#L157-L158)). That is fine for a neutral dark or milky outline, but it can't be faction-coloured per instance.
- `EdgesRenderer` also handles thin instances ([edgesRenderer.pure.ts#L870-L872](https://github.com/BabylonJS/Babylon.js/blob/master/packages/dev/core/src/Rendering/edgesRenderer.pure.ts#L870-L872)).

**Facets for spheres** [source]
- `CreateIcoSphere` has `flat` (default `true`), which "gives each side its own normals" ([icoSphereBuilder.pure.ts#L386](https://github.com/BabylonJS/Babylon.js/blob/master/packages/dev/core/src/Meshes/Builders/icoSphereBuilder.pure.ts#L386)).
- `mesh.convertToFlatShadedMesh()` does the same for any mesh ([mesh.pure.ts#L4096-L4103](https://github.com/BabylonJS/Babylon.js/blob/master/packages/dev/core/src/Meshes/mesh.pure.ts#L4096-L4103)).
- Both are code-only, so they fit [29](29-mesh-submesh-customization.md).

**Fill edge**
- In every look below, shading is a multiplier applied **after** the fill mix (`mix(empty, faction, m) * shade`), so the hard `fwidth` fill edge stays the same.
- Readability risk: a yellow or amber faction against milky white has little luminance contrast. Mitigate with `emptyBright` below 0.9, or `fillLine`.

---

## 10. Candidate looks

All looks share the [27](27-fill-rendering-technique.md) fill core:
- Object-space `h = localY / meshHeight` against `fillLevel`, with a hard `fwidth` edge and exact endpoints.
- The empty part is milky white (`emptyColor`, `emptyTint`, `emptyBright`).
- Fill and faction colour come from a per-instance attribute.
- Parameter names reuse the prototype's where they already exist (`bodyBright`, `ambient`, `bands`, `emptyTint`, `emptyBright`, `halo`, `haloSize`, `sunElev`, `sunAz`, `shadowStr`, `shadowSoft`, `pool`). New ones are marked *new*.
- All looks also use `lightFollowsCamera` (*new*, bool, default `true`).

Defaults are starting points to tune in the prototype, not measured values.

### A. Night Motorway: Mini Motorways (night mode)

- **Looks like:** Matte blocks with a bright top and darker, slightly hue-shifted sides. A long, crisp, flat shadow falls toward the bottom-right of the screen. No glow and no outline.
- **Shader:** Per-face tones from the world normal: `top` when `N.y > 0.5`, otherwise `side`. Optional hue shift: `side = hueRotate(c, sideHueShift) * sideTone`, with the hue rotation done in the shader. On a sphere, the same rule gives a top cap and a darker band.
- **Shadow:** A real `ShadowGenerator` on a DirectionalLight, with PCF and no softening. Units are added as casters, which works with thin instances. A low sun gives long shadows.
- **Glow:** None.
- **Params:**

| Param | Default | Range |
|---|---|---|
| `topTone` *new* | 1.0 | 0.8–1.2 |
| `sideTone` *new* | 0.70 | 0.5–0.9 |
| `sideHueShift` *new* (degrees, toward magenta) | 12 | −30–30 |
| `topThreshold` *new* (N.y cut) | 0.5 | 0.3–0.8 |
| `sunElev` | 35° | 20–60 |
| `sunAz` (screen-relative, toward bottom-right) | 270 | 0–360 |
| `shadowStr` | 0.45 | 0.2–0.7 |
| `shadowSoft` | 0 | 0–0.2 |

### B. Rymd Facets: rymdkapsel

- **Looks like:** A strict isometric 3-tone object: light top, mid left face, dark right face. Fully unlit, so it reads as a crisp toy at any zoom. No glow, no shadow except an optional contact sliver.
- **Shader:**
  - Tone is chosen by the dominant face orientation **in camera space**: top if `N.y > topThreshold`, otherwise left or right by the sign of `dot(N, camRight)`. Hard steps, no blending.
  - Spheres become `CreateIcoSphere({flat:true, subdivisions:2})` so each facet takes one of the 3 tones. A smooth sphere would show only 3 large bands.
  - Cube faces line up with the tones directly.
- **Shadow:** None, or a thin-instanced **contact blob**: a ground disc with radial falloff, alpha-blended black, `disableDepthWrite`, sharing the unit transforms.
- **Glow:** None.
- **Params:**

| Param | Default | Range |
|---|---|---|
| `topTone` *new* | 1.0 | 0.8–1.2 |
| `leftTone` *new* | 0.85 | 0.6–1.0 |
| `rightTone` *new* | 0.60 | 0.4–0.85 |
| `topThreshold` *new* | 0.5 | 0.3–0.8 |
| `facetSubdiv` *new* (icosphere subdivisions) | 2 | 1–4 |
| `contactShadow` *new* (blob opacity) | 0.3 | 0–0.6 |
| `contactRadius` *new* (× footprint radius) | 1.1 | 0.8–1.6 |

### C. Outhold Glow: Outhold

- **Looks like:** A near-unlit, very saturated body with one darker side band and a large faint halo in the faction colour. A long shadow toward the bottom-right fades out with distance.
- **Shader:** Like A, but with a higher `ambient` (flatter) and an optional `bodyBright > 1` so the colour pops.
- **Shadow:** `ShadowGenerator` with PCSS (`useContactHardeningShadow`). It is sharp at the base and soft and faint at the tip. Use a low sun for length.
- **Glow:**
  - `GlowLayer` with `referenceMeshToUseItsOwnMaterial` for each unit mesh, so the colour is per instance. Use a large `blurKernelSize` and low `intensity`. In the glow pass, draw only the filled part (`glowPass` uniform), so the halo grows with health.
  - Alternative: an additive halo quad, which is cheaper.
- **Params:**

| Param | Default | Range |
|---|---|---|
| `bodyBright` | 1.1 | 0.9–1.5 |
| `ambient` | 0.85 | 0.6–1.0 |
| `sideTone` *new* | 0.60 | 0.45–0.85 |
| `halo` (glow intensity) | 0.6 | 0–2 |
| `haloSize` (blur kernel px) | 64 | 16–128 |
| `haloFromFillOnly` *new* | true | bool |
| `sunElev` | 30° | 15–50 |
| `shadowStr` | 0.35 | 0.15–0.6 |
| `shadowSoft` (PCSS light size) | 0.12 | 0.02–0.3 |

### D. Metro Outline: Mini Metro (night)

- **Looks like:** A fully flat, unlit silhouette with a thin neutral outline. The empty part is drawn **near-dark**, so a unit reads as a hollow outlined vessel that fills with colour. This follows Mini Metro's outline-only stations and its "fill up, not drain" timer, and is the most graphic and least 3D option.
- **Shader:** `shade = 1` with no lighting. Empty colour: `emptyColor = milky`, `emptyBright ≈ 0.18`. With a milky value that low, the empty part ends up near-dark.
- **Edges:** `mesh.renderOutline = true`, with a single neutral `outlineColor` (milky `#E6E3DC`) and `outlineWidth` in object units. It works with thin instances. One draw per shape is added.
- **Shadow:** None.
- **Glow:** None.
- **Params:**

| Param | Default | Range |
|---|---|---|
| `ambient` | 1.0 (unlit) | — |
| `emptyBright` | 0.18 | 0.05–0.5 |
| `emptyTint` | 0 | 0–0.4 |
| `outlineWidth` *new* (object units) | 0.04 | 0.01–0.1 |
| `outlineColor` *new* | `#E6E3DC` | any neutral |

### E. Swarm Halo: Auralux / Eufloria

- **Looks like:** A bright, nearly emissive body sitting in a soft additive halo of its faction colour. Dense groups glow brighter as a mass, so faction territory reads at a glance even when zoomed far out.
- **Shader:** The body is unlit (`ambient = 1`) with `bodyBright ≈ 1.2`.
- **Glow:**
  - A **thin-instanced additive halo quad** that faces the camera (or lies flat on the ground, like the prototype's `pool`). One mesh serves all units. Its per-instance attribute carries position, radius, colour and fill.
  - Falloff `a = exp(-k r²)`, `alphaMode = ALPHA_ADD`, `disableDepthWrite`.
  - Halo strength scales with `fillLevel`.
  - Overlapping halos add up. That is a feature here, but cap it with `haloClamp`.
- **Shadow:** None, since shadows fight the glow.
- **Params:**

| Param | Default | Range |
|---|---|---|
| `bodyBright` | 1.2 | 1.0–1.6 |
| `halo` (additive strength) | 0.5 | 0–1.5 |
| `haloRadius` *new* (× footprint radius) | 2.0 | 1.2–4 |
| `haloFalloff` *new* (k) | 3.0 | 1–8 |
| `haloByFill` *new* | 1.0 | 0–1 |
| `haloClamp` *new* (cap on how far stacked halos can saturate; leave it at 1.0 to accept saturation) | 1.0 | 0.5–2 |

### F. Rim State: Osmos

- **Looks like:** A flat or softly lit body with a **Fresnel rim** that separates it from the dark floor without post-processing or an extra pass.
- **Shader:** `rim = pow(1 - saturate(dot(N, V)), rimPower) * rimStrength`. `V` is the constant orthographic view direction (a uniform). The rim colour is a lightened faction colour on the filled part and milky white on the empty part, added after the fill mix.
  - Osmos used its rim to show state continuously [dev]. Our analogue is to scale the rim by fill, or to keep it constant for readability.
  - In isometric view every visible cube face sits at the same angle to the view (`dot(N,V) ≈ 0.58`), so a cube gets an even faint tint rather than a rim. The rim really only works on spheres or bevelled shapes.
- **Shadow:** Optional contact blob, as in B.
- **Glow:** None, since the rim replaces it.
- **Params:**

| Param | Default | Range |
|---|---|---|
| `ambient` | 0.75 | 0.5–1.0 |
| `rimStrength` *new* | 0.6 | 0–1.5 |
| `rimPower` *new* | 3.0 | 1–6 |
| `rimLighten` *new* (mix to white) | 0.5 | 0–1 |
| `rimByFill` *new* | 0 | 0–1 |
| `contactShadow` *new* | 0.25 | 0–0.6 |

### G. Headlight: Mini Motorways (Night Lights)

- **Looks like:** Any body look (A or B), plus a faint additive **light wedge on the ground ahead of the unit**, along its heading, in a lightened faction colour. Heading and motion read even on tiny units, which is how cars read in Mini Motorways night mode.
- **Shader:** Use A or B for the body.
- **Glow:** A thin-instanced flat wedge quad at `y ≈ 0.005`, rotated by Heading (the same rotation as the unit's thin-instance matrix). Additive, `disableDepthWrite`. Fragment: angular falloff × radial falloff. Strength is optionally scaled by speed.
- **Shadow:** As in the chosen body look.
- **Params:**

| Param | Default | Range |
|---|---|---|
| `coneLength` *new* (× footprint radius) | 2.5 | 1–5 |
| `coneAngle` *new* (degrees) | 40 | 15–90 |
| `coneStrength` *new* | 0.35 | 0–1 |
| `coneLighten` *new* (mix to white) | 0.6 | 0–1 |
| `coneBySpeed` *new* | 1 | 0–1 |

### Shared optional knob

`fillLine` *new*: a thin, bright line at the fill boundary. Default 0, range 0–1, in units of the fwidth line width. It helps faction colours whose luminance is close to milky white (amber, light mint). It is the same idea as the glass style's `line`.

---

## 11. Gaps

- **No developer source on rendering for any game.**
  - Mini Motorways, Outhold, Mini Metro, rymdkapsel, Auralux and Eufloria: the shading, shadow and glow details above are all **inferred** from Steam screenshots.
  - The Twinfinite Mini Motorways aesthetics interview returned 403. Jamie Churchman's GDC talk on Mini Metro's visual design is [video only](https://gamedeveloper.com/design/video-behind-the-minimalistic-visual-design-of-i-mini-metro-i-) and was not watched.
  - For Outhold, beyond the store page and devlogs, only third-party reviews exist, and none of them cover rendering.
- **Shadow technique unconfirmed.** Whether Mini Motorways and Outhold use shadow maps or projected or sprite shadows can't be told from stills.
- **Outhold glow unconfirmed.** It could be Godot's environment glow or a baked sprite.
- **`glowPass` uniform via `onBeforeRenderMeshToEffect`** comes from reading the source and has not been tried. Check it in the prototype.
- **Hex values** are JPEG samples and only approximate.
