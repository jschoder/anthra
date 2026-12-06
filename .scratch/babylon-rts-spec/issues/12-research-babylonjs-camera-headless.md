# Research: Babylon.js isometric camera setup and headless/Node capabilities

Type: research
Status: resolved

## Question

What's the standard Babylon.js approach for a true isometric (or isometric-like) camera, and what are the constraints on rotating it around a fixed axis via key input? Separately: can Babylon.js math/scene-graph utilities run in Node without a renderer/window (relevant to confirming the SimCore/Renderer split from [02](02-sim-render-split.md) is practical, or whether SimCore should avoid Babylon.js types entirely)? Surface findings for [15 - Camera projection & framing](15-camera-projection-framing.md) and [16 - Camera Q/E rotation](16-camera-qe-rotation.md).

## Answer

Full findings with primary-source citations (Babylon.js engine source + official docs): [12-research-findings.md](12-research-findings.md).

**Camera (feeds [15](15-camera-projection-framing.md)/[16](16-camera-qe-rotation.md)):** Use `ArcRotateCamera` with `camera.mode = Camera.ORTHOGRAPHIC_CAMERA` and `orthoLeft/Right/Top/Bottom` for framing/zoom. Set the isometric tilt once via `beta = Math.PI/2 - Math.atan(1/√2)` (~54.74° from vertical) and hold `beta`/`radius` fixed. Drive Q/E rotation purely by mutating `camera.alpha`, which Babylon keeps continuous across ±2π (no naive wrap needed). Don't reuse Babylon's default `ArcRotateCameraKeyboardMoveInput` as-is — it also touches `beta`/zoom; write minimal custom input or mutate `alpha` directly. Snap-vs-continuous rotation speed/step is a game-feel decision Babylon doesn't dictate, left to [16](16-camera-qe-rotation.md).

**Headless/SimCore (feeds [30](30-sim-render-module-boundary.md)):** `NullEngine` is officially documented for server-side game logic. But source inspection shows something narrower and more useful: `Vector3`/`Matrix`/`Quaternion` and `TransformNode` (with `scene=null`) have no hard Engine/Scene runtime dependency — only type-only references. So SimCore can import Babylon's math/transform primitives directly with **zero engine at all**, avoiding NullEngine's render-loop/lifecycle baggage while still sharing vocabulary with the Renderer. A fully Babylon-free SimCore (reimplementing math) trades this well-tested, dependency-light primitive set for reimplementation risk — only justified if zero rendering-adjacent dependency is a hard portability requirement.
