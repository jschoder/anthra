# Research: Babylon.js techniques for a milky-white-to-color "fill" visual

Feeds: [11 - research question](11-research-fluid-fill-techniques.md) → [27 - fill rendering technique decision](27-fill-rendering-technique.md)

## Question

What Babylon.js techniques are viable for rendering a mesh that visually "fills" from a
milky-white base color to a solid player color, driven by a single 0–100% value, for both a
sphere and a cube (and future unit shapes), performant for dozens-to-hundreds of simultaneous
units, as **one reusable component** parameterized by (fill%, baseColor, playerColor)?

---

## 1. Custom `ShaderMaterial` with a fill-level uniform

**Approach:** Hand-written GLSL fragment shader. Pass local-space (object-space) Y position from
vertex → fragment shader, normalize it 0–1 against the mesh's bounding box, then either
`discard` fragments above the fill threshold or `mix()` between `baseColor` and `playerColor`
across a thin band around the threshold (for a soft edge). Uniforms: `fillLevel` (float),
`baseColor` (vec3/vec4), `playerColor` (vec3/vec4).

**API:** `BABYLON.ShaderMaterial` — constructor `new ShaderMaterial(name, scene, route, options)`,
where `route` can point at `Effect.ShadersStore` entries, inline `vertexSource`/`fragmentSource`
strings, script-tag elements, or external `.fx` files. Uniforms are set via typed setters —
`setFloat(name, value)`, `setVector3`, `setColor3`/`setColor4`, `setTexture`. The vertex shader
must declare and use `worldViewProjection` (mat4) since Babylon relies on this to project
positions. `options.attributes`/`options.uniforms`/`options.samplers` must list every
attribute/uniform/sampler name used.
Source: [Shader Material docs](https://doc.babylonjs.com/features/featuresDeepDive/materials/shaders/shaderMaterial) (mirrored at `BabylonJS/Documentation` → `content/features/featuresDeepDive/materials/shaders/shaderMaterial.md`).

**Complexity:** Medium. Requires hand-written GLSL for both vertex and fragment stages, but the
logic itself (normalize Y, compare to threshold, mix/discard) is short (~15–20 lines).

**Performance at scale:** The **material object** is cheap per-mesh, but each unique combination
of `fillLevel`/colors, if implemented as one `ShaderMaterial` instance per unit, means each unit
has its own material → breaks batching and forces a separate uniform bind (and potentially a
separate draw call) per unit. This is the standard `ShaderMaterial` per-mesh pattern; it does
**not** by itself share a draw call across units. For hundreds of units, this is the naive
approach and costs one draw call each unless combined with instancing (see §7 below).

**Generalization:** Fully generalizes — object-space Y works identically on a sphere, cube, or
any convex mesh with `-0.5..0.5` (or normalized) local bounds, since fill is computed purely from
geometry-local Y vs. a threshold. This is the most shape-agnostic of all options.

---

## 2. Clip planes (`clipPlane`/`clipPlane2`…`clipPlane6`)

**Approach:** Babylon.js supports up to 6 simultaneous clip planes, each a `BABYLON.Plane`
(normal + distance). Historically these were **scene-level** (`scene.clipPlane` …
`scene.clipPlane6`), toggled per-mesh via `mesh.onBeforeRenderObservable` /
`onAfterRenderObservable` to set/reset the plane before/after each mesh renders. Since
**Babylon.js v5.33.0**, clip planes are also exposed **per-material**
(`material.clipPlane` … `material.clipPlane6`), which the docs call "the best way to use clip
planes" for per-mesh clipping because it removes the need for the observable dance.
Source: [Using Clipping Planes](https://doc.babylonjs.com/features/featuresDeepDive/scene/clipPlanes) (`BabylonJS/Documentation` → `content/features/featuresDeepDive/scene/clipPlanes.md`).
Hard constraint from the same doc: **max 6 clip planes active in a single render**, and a clip
plane discards geometry entirely rather than color-blending it — no soft "milky white → color"
transition, just a hard cut.

**Complexity:** Low if scene-level (a few lines), low-medium per-material (post-5.33.0).

**Performance at scale:** Poor fit for "hundreds of independently-filling units." If scene-level,
only 6 distinct clip planes exist scene-wide, and using the observable pattern to swap the plane
value before/after each mesh's render reintroduces a serialization point across all units (defeats
batching, and is exactly the "instance-level shader parameter" problem clip planes are not
designed for). If material-level, each unit still effectively needs its own material instance (or
plugin) to hold its own plane — same batching cost as §1, with strictly less visual flexibility
(no color blend, only a hard cut plane) and an extra global cap of 6 planes to worry about if any
other rendering feature in the game also wants clip planes (e.g. fog-of-war reveal, minimap
cutaways).

**Generalization:** Works geometrically for any convex shape (a plane cut looks like a fill line
on both sphere and cube), but doesn't give the soft/milky color blend called for in the brief, and
the 6-plane global ceiling makes it a poor "one technique, many units" primitive.

**Verdict:** Not recommended as the primary mechanism — better suited to one-off effects like a
single "reveal" cutaway, not per-unit continuous fill state.

---

## 3. NodeMaterial

**Approach:** Build the same local-Y vs. fillLevel comparison and color mix visually via the Node
Material Editor (or programmatically via `NodeMaterialBlock` graphs), avoiding hand GLSL.

**API:** `BABYLON.NodeMaterial`. Docs confirm NodeMaterial supports **instance attributes** as
input block sources — position, normal, tangent, uv/uv2, matricesIndices/Weights (and "Extra"
variants) — and includes a "Shader Promotion Optimization" that hoists eligible fragment
computations into the vertex shader for performance. Source:
[Node Material](https://doc.babylonjs.com/features/featuresDeepDive/materials/node_material/nodeMaterial)
(`BabylonJS/Documentation` → `content/features/featuresDeepDive/materials/node_material/nodeMaterial.md`).
Custom **per-thin-instance** attributes (see §7) can be wired into a NodeMaterial graph via a
custom `NodeMaterialBlock` — confirmed by a first-party forum thread with a working proof of
concept: ["Thin instances, node material and custom attribute"](https://forum.babylonjs.com/t/thin-instances-node-material-and-custom-attribute/11110),
which describes building "a custom `NodeMaterialBlock` class... to handle the custom attribute and
inject [values] in the workflow," output tied to Node Material Editor custom blocks (supported
since v5.0).

**Complexity:** Medium — same underlying logic as §1, but expressed as a node graph. Slightly
higher fixed cost to learn the node editor / custom block API; no GLSL needed once set up. Result
is functionally identical to a hand-written shader (NodeMaterial compiles to GLSL/WGSL under the
hood).

**Performance at scale:** Same ceiling as §1 for a single NodeMaterial instance shared by many
meshes. The genuine advantage over §1 is that NodeMaterial has a documented, supported path to
per-thin-instance custom attributes — meaning it can drive fill% differently per unit **while
still batching into one draw call** via thin instances (§7), which plain `ShaderMaterial` can also
do but with more manual wiring.

**Generalization:** Same as §1 — geometry-local Y comparison is shape-agnostic.

---

## 4. `StandardMaterial` with per-vertex colors

**Approach:** Set `VertexBuffer.ColorKind` data per mesh (`mesh.setVerticesData(BABYLON.VertexBuffer.ColorKind, colors)`,
updated via `updateVerticesData()` each tick fill% changes) so each vertex is colored
base-or-player based on its Y position, relying on GPU interpolation across triangles for the
blend band.

**API:** `VertexBuffer.ColorKind` is one of the standard vertex-data "kinds" (alongside
`PositionKind`, `UVKind`, etc.); colors are per-vertex RGBA arrays. `setVerticesData()` is for
first assignment, `updateVerticesData()` for subsequent per-tick updates. Source: search-confirmed
against `BabylonJS/Babylon.js` → `packages/dev/core/src/Meshes/mesh.vertexData.ts` and
`BabylonJS/Documentation` → `content/features/featuresDeepDive/mesh/creation/custom/updatingVertices.md`.
`StandardMaterial` must have vertex colors enabled to actually use this data (the material's color
computation multiplies/uses vertex color when the corresponding flag is set).

**Complexity:** Medium-high for correctness: color must be **recomputed per vertex** every time
fill% changes (CPU-side array rebuild + `updateVerticesData()` call), and — critically — the
result quality depends entirely on **vertex density**. A default `CreateSphere`/`CreateBox` has
few vertices along the fill axis, so the fill edge will look faceted/blocky unless the mesh is
subdivided, which then increases the per-tick CPU cost of rebuilding the color array further.

**Performance at scale:** CPU-bound and doesn't scale well: for N units × M vertices, changing
fill% means rewriting M colors and re-uploading a buffer, every tick, for every changed unit — a
non-trivial amount of CPU + bus traffic compared to a single float uniform update (§1/§3). This
is strictly worse than a shader-uniform approach for a value that changes continuously over time.

**Generalization:** Poor. Sphere vs. cube have very different vertex distributions (a cube's
default 8–24 vertices vs. a tessellated sphere's hundreds), so achieving a visually consistent
"fill line" quality requires per-shape tuning of subdivision — this actively works against the
"one reusable technique across shapes" goal.

**Verdict:** Not recommended — GPU-side threshold/mix (§1/§3) achieves a strictly better result
(perfectly smooth boundary regardless of mesh resolution) for less CPU cost per tick.

---

## 5. UV-based tricks (animated V-offset / baked texture via `DynamicTexture`)

**Approach:** Bake a vertical gradient/fill-bar image into a `BABYLON.DynamicTexture` (or a static
texture), map it via mesh UVs, and shift/scale the UV or redraw the texture to represent fill%.

**API:** `BABYLON.DynamicTexture` provides canvas-like drawing (`drawText`, and general 2D canvas
context access via `getContext()`), with an `update()` step to push canvas changes to the GPU.
Source: [DynamicTexture TypeDoc](https://doc.babylonjs.com/typedoc/classes/BABYLON.DynamicTexture),
[Documentation source](https://github.com/BabylonJS/Documentation/blob/master/content/features/featuresDeepDive/materials/using/dynamicTexture.md).

**Complexity:** Medium, but with a structural problem: **UV unwrapping differs fundamentally
between a sphere (continuous, pole-distorted) and a cube (6 discrete unwrapped faces)**. A
vertical-gradient texture mapped by UV will not produce a visually consistent "horizontal fill
line all the way around" on both shapes without shape-specific UV authoring — the cube's 6 faces
each need their own consistent V-orientation, while the sphere's UV V-coordinate is a reasonable
proxy for latitude/height already. This is the same generalization problem as §4, at the texture
level instead of the vertex level.

**Performance at scale:** A `DynamicTexture` redraw + `update()` per unit per tick is a
CPU (canvas 2D) + texture-upload cost per changed unit — worse than a single float uniform, and
each unit needing its own texture instance (since each has a different fill%) again defeats
texture batching.

**Generalization:** Poor, for the UV-unwrap-mismatch reason above.

**Verdict:** Not recommended for a shape-agnostic reusable component.

---

## 6. Layered mesh: inner "fill mesh" inside a translucent outer shell

**Approach:** Two meshes per unit — an outer shell in a translucent/milky base material (alpha
blend), and an inner mesh in solid player color, whose vertical scale (`mesh.scaling.y`) or a clip
plane is driven by fill%, giving a "liquid rising inside a container" look.

**API:** Mesh scaling is a plain `Vector3` property (`mesh.scaling`); a moving clip plane per
inner mesh could use `material.clipPlane` (§2, same 6-plane ceiling caveat, and same per-mesh
uniform cost as §1 if each inner mesh needs its own plane value).

**Complexity:** Low conceptually (no shaders needed at all if using scaling), but doubles the
scene-graph and material bookkeeping (2 meshes + 2 materials per unit, parenting/alignment logic).

**Performance at scale:** **Doubles draw calls per unit** (outer shell + inner fill), which is the
single biggest scaling cost of any option surveyed — for hundreds of units this is 2× the geometry
submission of a single-mesh shader approach, unless the outer shells can be merged/instanced
separately from inner meshes (outer shell is identical across units and *could* be one instanced
draw call, but the inner fill mesh still needs per-unit scale/color, so it still needs per-unit
uniform data one way or another — back to the same problem §1/§3 solve directly, just with an
extra mesh layered on top for the "container" look).

**Generalization:** Decent for the "liquid" read (translucent shell reads as glass/container more
convincingly than a shader mix does), but scaling non-uniformly on Y **distorts a sphere into an
ellipsoid** and needs clipping (not scaling) to stay spherical — so the two shapes actually need
different implementations (cube: scale works fine; sphere: needs a clip plane instead of scale to
avoid egg-shaping), which breaks the "one technique, all shapes" requirement unless the inner mesh
uses a clip-plane-based fill uniformly (making it a superset of §1 with added draw-call cost).

**Verdict:** Visually the most literally "liquid-in-a-container" of all options, but at 2× the
per-unit rendering cost and with a shape-specific wrinkle (scale-vs-clip) that undermines the
generic-component goal. Worth keeping as a possible visual upgrade for a "hero" unit type later,
not as the default for every unit.

---

## 7. The real scaling question: per-instance shader data (thin instances)

This is the deciding factor for "hundreds of units performantly": **can one shared draw call
carry a different fill% + color pair per unit?**

**Thin instances** (`Mesh.thinInstance*` API, Babylon.js v4.2+): render many copies of one mesh
in a **single draw call**, with no per-instance JS object overhead ("don't create new objects so
you don't incur any penalty on the javascript side"). Custom per-instance data is supported two
ways:
- `mesh.thinInstanceRegisterAttribute(name, size)` + `mesh.thinInstanceSetAttributeAt(name, idx, values)` — simple, per-instance updates.
- `mesh.thinInstanceSetBuffer(name, bufferArray, size)` — bulk/faster path for large counts; requires calling `thinInstanceBufferUpdated(name)` after mutating a buffer (buffers are non-updatable by default for performance).
Source: [Thin Instances docs](https://doc.babylonjs.com/features/featuresDeepDive/mesh/copies/thinInstances)
(`BabylonJS/Documentation` → `content/features/featuresDeepDive/mesh/copies/thinInstances.md`).

Trade-off noted in the same doc: thin instances are **all-or-nothing** for visibility/culling —
you cannot cull or hide individual thin instances cheaply, and adding/removing instances is more
costly than with regular `InstancedMesh`. Good fit for "always-visible, continuously-updating"
units; less good if units need frequent add/remove or per-unit frustum culling independent of the
group.

Wiring custom per-instance attributes (like `fillLevel`, or even packed base/player color) into a
**NodeMaterial** graph is a documented, first-party-forum-demonstrated pattern (custom
`NodeMaterialBlock` reading the instance attribute) — see §3. The same is achievable with a
hand-written `ShaderMaterial` by declaring the custom attribute name in `options.attributes` and
reading it in the vertex shader, then passing it to the fragment shader — this is the standard
mechanism thin-instance custom attributes use regardless of NodeMaterial vs ShaderMaterial.

Alternative for `StandardMaterial`/`PBRMaterial`: **`MaterialPluginBase`** — inject custom
uniforms and fragment code into the built-in materials without forking them. `getUniforms()`
declares uniform buffer entries; `bindForSubMesh()` pushes actual values via the uniform-buffer
API; `getCustomCode()` injects GLSL snippets at fixed insertion points
(`CUSTOM_FRAGMENT_DEFINITIONS`, `CUSTOM_FRAGMENT_MAIN_BEGIN`, `CUSTOM_FRAGMENT_MAIN_END`, plus
regex-based replacement of existing shader chunks). Plugins are **per-material-instance** — each
material instance can have its own plugin with independent uniform values, confirmed by the
documentation's per-instance customization guidance. Source:
`BabylonJS/Documentation` → `content/features/featuresDeepDive/materials/using/materialPlugins.md`.
This is a good option if the team prefers extending `StandardMaterial`/`PBRMaterial` (keeping PBR
lighting, fresnel, etc. "for free") rather than writing a fully custom `ShaderMaterial`/
`NodeMaterial` from scratch — but plugin uniforms are still **per-material**, not
per-thin-instance, so combining `MaterialPluginBase` with thin instances for true single-draw-call
scaling is not a documented/demonstrated first-party pattern (the thin-instance-attribute pattern
is documented specifically for NodeMaterial/ShaderMaterial, §3/§1).

---

## Comparison table

| Technique | Rendering approach | Complexity | Perf at scale (100s of units) | Generalizes across shapes (fill% + 2 colors)? |
|---|---|---|---|---|
| **1. `ShaderMaterial`, per-mesh** | GPU frag shader, local-Y threshold/mix | Medium (hand GLSL) | 1 draw call/unit unless combined with thin instances | Yes — fully shape-agnostic |
| **2. Clip planes** | Hard geometric cut via `Plane` | Low–Medium | Poor: 6-plane global cap; per-mesh swap breaks batching | Geometrically yes, but no soft color blend |
| **3. NodeMaterial** | Same as §1, built via node graph | Medium (node graph, no GLSL) | Same as §1 alone; **documented path to thin-instance custom attributes** = best combo | Yes — shape-agnostic |
| **4. Vertex colors** | CPU rewrites per-vertex color array each tick | Medium–High | Poor: per-tick CPU rebuild + buffer upload per unit | Poor — vertex density differs per shape, needs per-shape tuning |
| **5. UV / `DynamicTexture`** | Baked gradient texture, redrawn/shifted | Medium | Poor: per-unit texture + canvas redraw cost | Poor — sphere vs cube UV unwrap fundamentally differ |
| **6. Layered inner/outer mesh** | Outer translucent shell + inner scaled/clipped mesh | Low–Medium | Poor: 2× draw calls/geometry per unit | Partial — sphere needs clip, cube can scale (shape-specific) |
| **7. Thin instances + custom attribute** | Delivery mechanism for §1/§3's uniform, batched | Medium (attribute wiring) | **Best: 1 draw call for the whole group**, minimal per-tick JS cost via `thinInstanceSetAttributeAt`/`thinInstanceSetBuffer` | Same shape-agnostic geometry logic as §1/§3, now batched |

---

## Recommendation

**Use a custom shader (ShaderMaterial or NodeMaterial) that computes fill purely from
object-space Y vs. a `fillLevel` uniform/attribute, mixing `baseColor` → `playerColor` across a
small threshold band — and deliver the per-unit `fillLevel` (+ colors, if they also vary) via thin
instance custom attributes (`thinInstanceRegisterAttribute`/`thinInstanceSetAttributeAt`, or
`thinInstanceSetBuffer` for bulk updates) so all units of a given mesh shape render in a single
draw call.**

Why this combination and not the alternatives:

- **Shape-agnostic by construction** (§1/§3): object-space Y is defined identically for a sphere,
  a cube, or any future convex unit mesh — no per-shape UV or vertex-density tuning needed, unlike
  vertex colors (§4) or UV/DynamicTexture (§5), both of which hit real, documented structural
  mismatches between sphere and cube (UV unwrap topology, vertex distribution).
- **Cheapest per-tick update path at scale**: updating one float (+ optionally colors) per unit
  via a thin-instance attribute buffer is far cheaper than rewriting a per-vertex color array
  (§4) or redrawing a canvas texture (§5) every time a unit's fill% changes — and it's the only
  option with a **documented, first-party pattern for single-draw-call batching across hundreds of
  instances with independently varying values** (§7, confirmed via Babylon docs on thin instances
  and a first-party forum proof-of-concept wiring custom thin-instance attributes into a
  NodeMaterial graph).
- **Avoids clip planes as the core mechanism** (§2): the 6-plane global ceiling and lack of a soft
  color blend make it unsuitable as the per-unit primitive for potentially hundreds of
  independently-filling units; better reserved for one-off effects elsewhere in the game.
- **Avoids the layered mesh approach as the default** (§6): visually appealing but doubles
  geometry/draw-call cost per unit and forces shape-specific logic (scale for cube, clip for
  sphere) that directly conflicts with the "one reusable technique" requirement. Consider it later
  only for specific hero units if the "liquid in a glass container" look is explicitly wanted and
  the unit count for that type is small.

**Implementation note for whoever builds this:** prefer hand-written `ShaderMaterial` over
NodeMaterial unless the team already has NodeMaterial infrastructure — NodeMaterial's benefit here
is authoring convenience and a documented instance-attribute wiring pattern, but a ~20-line GLSL
fragment shader doing `mix(baseColor, playerColor, smoothstep(fillLevel - edge, fillLevel + edge, localY))`
is simpler to review, version, and unit-test than a node graph, and both compile to equivalent
GPU code. Either way, plan the custom thin-instance attribute (fill level, and colors if they vary
per unit) from the start, since retrofitting batching after shipping a naive per-mesh
`ShaderMaterial` (§1 alone) means migrating every unit spawn path later.
