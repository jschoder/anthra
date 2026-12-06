# Research: Babylon.js techniques for a milky-white-to-color fluid-fill visual

Type: research
Status: resolved

## Question

What Babylon.js techniques (shaders, clip planes, vertex colors, sub-meshes, materials) are viable for rendering a mesh that visually "fills" from milky-white to a faction colour based on a 0-100% value, for both a sphere and a cube mesh, cheaply enough to run for many units at once? Surface the realistic options and their tradeoffs (perf, complexity, visual quality) so [27 - Fill rendering technique](27-fill-rendering-technique.md) can decide between them.

## Answer

Full findings with primary-source citations: [11-research-findings.md](11-research-findings.md).

Recommended direction (for [27](27-fill-rendering-technique.md) to formally decide): a custom shader (ShaderMaterial or NodeMaterial) that computes fill purely from object-space Y vs. a `fillLevel` uniform, mixing base→faction colour across a threshold band via `mix()`/`smoothstep()`. Deliver per-unit fill level (and colors) through thin-instance custom attributes (`thinInstanceRegisterAttribute`/`thinInstanceSetAttributeAt`, or `thinInstanceSetBuffer` for bulk), so all units of a shape render in a single draw call — the only option with a documented first-party pattern for single-draw-call batching with independently varying per-unit values.

This approach is shape-agnostic (object-space Y works identically for sphere/cube/future shapes), unlike vertex-color (per-shape vertex density issues) or UV/DynamicTexture (sphere vs. cube UV-unwrap topology differs) approaches. Clip planes are ruled out as the core mechanism (hard 6-plane global cap, no soft color blend). A layered inner/outer "fill mesh" looks more literally liquid but doubles draw calls per unit and needs shape-specific logic, undermining the "one reusable technique" requirement — worth reconsidering only for a small set of hero units later.
