# Research findings: Babylon.js isometric camera + headless/Node.js capabilities

Type: research
Answers: [12 - research question](12-research-babylonjs-camera-headless.md)
Feeds: [15 - camera projection & framing](15-camera-projection-framing.md), [16 - camera Q/E rotation](16-camera-qe-rotation.md), [30 - sim/render module boundary](30-sim-render-module-boundary.md)

Two questions, investigated against primary Babylon.js sources (official docs at doc.babylonjs.com, doc markdown source in the `BabylonJS/Documentation` GitHub repo, and the `BabylonJS/Babylon.js` engine source on GitHub):

1. What's the standard approach for a true isometric camera in Babylon.js, and what are the mechanics/constraints for Q/E-driven rotation around a fixed vertical axis?
2. Can Babylon.js math/scene-graph classes run headless in Node.js (no renderer/WebGL/DOM), and if so, is that meaningfully different from SimCore just avoiding Babylon.js entirely?

---

## 1. Isometric camera in Babylon.js

### Camera type: `ArcRotateCamera` in orthographic mode

Babylon.js has no dedicated "IsometricCamera" class. The documented pattern is **`ArcRotateCamera`** — described in the official Cameras deep-dive as a camera that "orbit[s] around a target, and always look[s] at that target" (doc.babylonjs.com/features/featuresDeepDive/cameras) — combined with **orthographic projection**, which is a `mode` switch available on all cameras via the `Camera.ORTHOGRAPHIC_CAMERA` constant (source: `ArcRotateCamera` class, doc.babylonjs.com/typedoc/classes/BABYLON.ArcRotateCamera; behavior confirmed against the engine source at `packages/dev/core/src/Cameras/arcRotateCamera.pure.ts` on github.com/BabylonJS/Babylon.js).

`UniversalCamera` is documented as Babylon's general first-person/free camera (doc.babylonjs.com/typedoc/classes/babylon.universalcamera) — it is not the camera the ecosystem uses for orbiting-around-a-target isometric views; it's a poor fit here because it has no built-in "orbit around a point at a fixed angle" concept — you'd have to hand-roll the spherical math that `ArcRotateCamera` already provides via `alpha`/`beta`/`radius`. There is no first-party "isometric camera" doc page or dedicated class; this is a configuration of `ArcRotateCamera`, not a distinct camera type.

### Setting up orthographic projection

From the `ArcRotateCamera` source and typedoc reference:

```js
camera.mode = BABYLON.Camera.ORTHOGRAPHIC_CAMERA;
camera.orthoLeft   = -viewSize;
camera.orthoRight  =  viewSize;
camera.orthoTop    =  viewSize / aspectRatio;
camera.orthoBottom = -viewSize / aspectRatio;
```

When `camera.mode === Camera.ORTHOGRAPHIC_CAMERA`, the four `ortho*` bounds define the orthographic frustum directly (source: `arcRotateCamera.pure.ts`, and typedoc `BABYLON.ArcRotateCamera`). This is also confirmed by community usage threads on forum.babylonjs.com (e.g. "Using orthographic camera mode with ArcRotateCamera") which show the same `mode` + `ortho*` pattern — these are not primary/authoritative sources on their own but corroborate the documented API. There's also a `zoomOn()` helper on `ArcRotateCamera` that derives `ortho*` bounds automatically from a bounding sphere, useful for auto-framing a level/map (source: `arcRotateCamera.pure.ts`).

Zoom/framing in orthographic mode is controlled by shrinking/growing the `ortho*` extents (not by moving the camera closer, since orthographic projection has no perspective falloff) — relevant directly to ticket 15's "zoom" parameter.

### The classic ~35.264° isometric tilt

`ArcRotateCamera` defines position via spherical coordinates around the target:
- **`alpha`** — longitudinal (horizontal orbit) angle, in radians.
- **`beta`** — the angle from the vertical (up) axis; `beta = 0` means camera is directly above the target looking straight down, `beta = Math.PI/2` means camera is level with the target (source: `arcRotateCamera.pure.ts`, property docs on `BABYLON.ArcRotateCamera` typedoc page). Babylon internally clamps `beta` by default to `[0.01, Math.PI - 0.01]` to avoid the degenerate poles.

A "true" isometric view requires the camera elevated so the three visible cube axes appear at equal 120° angles on screen — geometrically that's a camera tilt of `arctan(1/√2) ≈ 35.264°` above the horizon. In `ArcRotateCamera`'s `beta`-from-vertical convention, that's:

```js
camera.beta = Math.PI / 2 - Math.atan(1 / Math.sqrt(2)); // ≈ 0.9553 rad ≈ 54.7356°
// equivalently: camera.beta = Math.acos(1 / Math.sqrt(3));
camera.alpha = -Math.PI / 4; // orient to view a "corner" of the world, classic isometric framing
```

This derivation is standard isometric-projection geometry (not Babylon-specific), applied to Babylon's documented `alpha`/`beta` convention. No official Babylon doc page hard-codes "the isometric angle" as a named constant — you compute it and assign `alpha`/`beta` yourself. A forum thread specifically about isometric/orthographic `ArcRotateCamera` framing (forum.babylonjs.com/t/how-to-manipulate-isometric-orthographic-camera-to-keep-content-onscreen-and-optimally-scaled/35269) confirms this is a known, common setup pattern in the community, corroborating (not defining) the API-level facts above.

### Rotating around a fixed vertical axis via key input (Q/E)

This is the mechanically important part for ticket 16.

- `alpha` is exactly "rotation around the fixed vertical axis" in isometric-camera terms — as long as **`beta` and `radius` are held constant**, changing only `alpha` rotates the camera around the target while preserving the isometric tilt and framing. This is the correct lever for Q/E rotation; **do not** use `setPosition`/free look, which would require recomputing `alpha`/`beta`/`radius` from an arbitrary position.
- Babylon ships a built-in `ArcRotateCameraKeyboardMoveInput` (`packages/dev/core/src/Cameras/Inputs/arcRotateCameraKeyboardMoveInput.ts` on github.com/BabylonJS/Babylon.js) that is wired into `camera.inputs` by default and maps arrow keys to camera orbit/pan/zoom, with configurable key-code arrays (`keysUp`/`keysDown`/`keysLeft`/`keysRight`, default arrow-key codes `[38,40,37,39]`), zoom keys, and an `angularSpeed` sensitivity property (default `0.01`). This class demonstrates Babylon's own idiom for "keypress → increment `alpha`/`beta` by `angularSpeed` per input frame," which is the pattern to imitate (or extend) for custom Q/E rotation rather than reinventing key-state handling from scratch. It is not a drop-in fit for Q/E-rotate-only-around-vertical-axis, since by default it also drives `beta` and zoom from other keys — for an RTS isometric camera you'd want a custom `ICameraInput<ArcRotateCamera>` (or simpler: directly mutate `camera.alpha` in the render loop) that only touches `alpha`, leaving `beta`/`radius` fixed.
- **Angle wrapping/continuity**: the engine source shows `alpha` updates are normalized to stay numerically closest to the previous value across ±2π boundaries (comments in `arcRotateCamera.pure.ts` around `rebuildAnglesAndRadius()`), rather than naive modulo wrapping. If ticket 16 wants discrete 90°-style snap rotation (common for RTS-style Q/E "rotate view by 45°/90° increments") vs. continuous free rotation, that's a product decision layered on top of `alpha` — Babylon does not itself provide snap-rotation; you'd animate/tween `camera.alpha` toward `alpha + increment` yourself (e.g. via `Animation` or a manual lerp each frame), which is straightforward since `alpha` is a plain numeric property.
- `camera.attachControl()` binds pointer/keyboard input to the canvas element and therefore requires a DOM element — irrelevant to SimCore, but relevant confirmation that camera *input handling* is a Renderer-layer concern, not something that belongs in headless simulation code.

### Recommendation — Question 1 (feeds tickets 15 & 16)

Use `ArcRotateCamera` with `camera.mode = Camera.ORTHOGRAPHIC_CAMERA` and `orthoLeft/Right/Top/Bottom` for framing/zoom (ticket 15). Set the isometric tilt once via `beta = Math.PI/2 - Math.atan(1/Math.sqrt(2))` (~54.74° from vertical) and treat `beta`/`radius` as fixed thereafter. For ticket 16, drive Q/E rotation purely by mutating `camera.alpha` (increment/decrement by a per-frame or per-press amount) — this is the one property that rotates the camera around the fixed vertical axis without disturbing the isometric tilt or the orthographic framing. Don't reuse Babylon's default `ArcRotateCameraKeyboardMoveInput` as-is (it also touches `beta`/zoom on other keys); either write a minimal custom camera input or just set `camera.alpha` directly from your own input-handling code — both are lightweight since `alpha` is a plain radian float with Babylon-managed wraparound. Decide explicitly whether Q/E should be continuous or snap-to-increment (e.g. 45°/90°); Babylon provides no built-in snap behavior, so this is pure product/game-feel decision to make in ticket 16, implementable via a simple tween of `alpha`.

---

## 2. Headless Babylon.js in Node.js (NullEngine) vs. Babylon-free SimCore

### NullEngine is official and documented

`NullEngine` is a first-party, documented headless engine. The official doc page "Running Babylon.js on a Server" (doc.babylonjs.com/setup/support/serverSide; source markdown at github.com/BabylonJS/Documentation, `content/setup/support/serverSide.md`) states:

> "Starting with Babylon.js v3.1, we introduced the NullEngine which is a version of the main Babylon.js engine but with no need for a WebGL capable device."

Documented use cases, verbatim from that page: **running test suites, running server-side game/application logic, and using Babylon.js utilities (e.g. glTF loaders) without a display.** This directly matches the "SimCore with no rendering" scenario in ticket 30 — headless server-authoritative simulation is an explicitly blessed use case, not an incidental hack.

Basic usage (from the doc, and matching `BABYLON.NullEngine` typedoc at doc.babylonjs.com/typedoc/classes/babylon.nullengine):

```js
var engine = new BABYLON.NullEngine();
var scene = new BABYLON.Scene(engine);
```

Node.js setup per the doc: `npm install babylonjs babylonjs-loaders`, then provide a polyfill for `XMLHttpRequest` (`global.XMLHttpRequest = require("xhr2").XMLHttpRequest`) since Babylon's asset-loading code paths expect it. `NullEngineOptions` let you configure a virtual `renderWidth`/`renderHeight`/`textureSize` (all default to small values, e.g. 512×256) purely to satisfy code that expects viewport dimensions — no real GPU/canvas is touched. Source-level confirmation (`packages/dev/core/src/Engines/nullEngine.pure.ts` on github.com/BabylonJS/Babylon.js): the constructor calls `super(null)` (no WebGL context), and rendering methods (`draw()`, `clear()`, texture upload paths) are no-ops. The engine also supports `deterministicLockstep`/`lockstepMaxSteps` options, aimed at reproducible fixed-timestep stepping — directly relevant if SimCore wants deterministic tick-based simulation.

The doc's own "Known Limitations" section: camera **input attachment** (`attachControl`) requires real HTML elements, and dynamic textures depend on browser canvas APIs — both are Renderer-layer concerns anyway and don't affect a NullEngine-based SimCore that only touches math/scene-graph, not textures or camera input.

### Math/scene-graph classes are engine-independent by construction

This is the more load-bearing finding for ticket 30. Inspecting the actual source (github.com/BabylonJS/Babylon.js):

- `packages/dev/core/src/Maths/math.vector.pure.ts` (defines `Vector3`, `Matrix`, `Quaternion`, etc.) imports only from math/type modules: `math.constants`, `math.viewport`, `types`, `arrayTools`, `math.plane`, `math.scalar.functions`, `ThinMaths/thinMath.matrix.functions`, `typeStore`, plus **type-only** imports of `TransformNode` and two `Engines/*` modules (`PerformanceConfigurator`, `EngineStore`). None of these pull in WebGL, canvas, or DOM — `EngineStore`/`PerformanceConfigurator` are lightweight static registries/config toggles (e.g. for optional 64-bit matrix precision), not runtime engine instances. **`Vector3`/`Matrix`/`Quaternion` do not require an `Engine` or `Scene` object to exist or to be used** — they're plain computational classes.
- `packages/dev/core/src/Meshes/transformNode.pure.ts` (`TransformNode`) has constructor signature `constructor(name: string, scene: Nullable<Scene> = null, isPure = true)` — the `scene` parameter is optional and defaults to `null`. Its imports are `Quaternion`/`Matrix`/`Vector3`/`TmpVectors` from the pure math module, `Node`, and otherwise only type-only references to `Scene`/`Camera`/`AbstractMesh`/`Bone`. So a `TransformNode` hierarchy (position/rotation/scale, `getWorldMatrix()`, parent/child relationships) is usable with `scene = null`, i.e. with **no engine and no scene at all**, not merely with a `NullEngine`-backed scene.

Practical implication: `@babylonjs/core`'s math and transform primitives don't strictly need `NullEngine` — they need nothing (or `null`) for a scene. `NullEngine` becomes necessary only once you touch things that generically expect a `Scene`/`Engine` (e.g. running the actual scene graph's `render()` loop, using `Animation`/`AnimationGroup` machinery tied to a scene, loading assets via loaders, or anything that internally reaches for the active engine through `EngineStore`). For a SimCore that just wants `Vector3` math and a `TransformNode`-style hierarchy for unit transforms, that's importable directly from `@babylonjs/core`'s math/mesh modules without instantiating any engine.

### Package footprint

`@babylonjs/core` ships as tree-shakeable ES modules; deep-import style (`import { Vector3 } from "@babylonjs/core/Maths/math.vector"`) lets a bundler exclude unrelated engine/rendering code (confirmed by npm package listing at npmjs.com/package/@babylonjs/core, and Babylon's own ES6/npm-support doc emphasizing subpath imports; doc.babylonjs.com/setup/frameworkPackages/npmSupport). Whole-package tree-shaken size is roughly 700KB (per Babylon's own ES6-support materials) — not huge, but non-trivial for a "SimCore should be a thin, engine-agnostic module" design goal, and it's a real dependency to pin/version/audit either way (NullEngine path or math-only-import path — both pull from the same `@babylonjs/core` package).

### Recommendation — Question 2 (feeds ticket 30)

**Both paths are viable and documented; they are not equally minimal.** NullEngine is officially blessed for exactly this ("server-side game/application logic," per doc.babylonjs.com/setup/support/serverSide) and gives SimCore access to the *entire* scene-graph/animation machinery if the sim ever wants it (e.g. reusing `Animation`, `AnimationGroup`, or full `Scene.render()`-driven update ordering) — at the cost of carrying engine/scene machinery designed around a render loop that SimCore doesn't need.

The source inspection shows a third, narrower option that the ticket framing didn't originally consider as distinct from "use NullEngine": **SimCore can import only `@babylonjs/core`'s math classes (`Vector3`, `Matrix`, `Quaternion`) and `TransformNode` directly, with `scene = null`, using zero engine and zero `NullEngine`.** These classes have no hard Engine/Scene runtime dependency — only type-only references. This gets SimCore the exact same math/scene-graph vocabulary the Renderer uses (so data crossing the sim/render boundary, per ticket 30, doesn't need conversion), without pulling in `NullEngine`, `xhr2` polyfills, or any engine-lifecycle concerns (deterministic-lockstep config, render-loop semantics, `EngineStore` global state) that don't map cleanly onto a pure simulation tick function.

Given that: prefer **plain `@babylonjs/core` math/TransformNode imports with no engine at all** over `NullEngine` for SimCore, unless SimCore specifically needs scene-graph features that only work through an attached `Scene` (bones/skeletons, `AnimationGroup` playback, scene-relative queries like picking/bounding-info culling) — in which case NullEngine is the documented, low-cost way to get a real `Scene` without a display. A SimCore that avoids Babylon.js entirely and hand-rolls its own `Vector3`/`Matrix` is not meaningfully safer or lighter than importing Babylon's math module directly — it trades a small, dependency-free, well-tested primitive set for reimplementation risk, while still requiring some translation layer at the Renderer boundary. The one legitimate reason to go fully Babylon-free in SimCore is if the project wants SimCore to have literally zero dependency on any rendering-adjacent package for portability (e.g. running sim logic in a non-JS host, or in an environment where even `@babylonjs/core`'s ~700KB tree-shaken footprint is unacceptable) — that's a footprint/portability tradeoff, not a technical-capability one, since the capability (headless math + transforms) is confirmed to exist either way.
