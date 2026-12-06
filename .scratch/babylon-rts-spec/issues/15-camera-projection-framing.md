# Camera projection & framing parameters

Type: grilling
Blocked by: 13, 12
Status: resolved

## Question

Define the isometric camera's projection parameters (angle, zoom/distance, pan bounds) using findings from [12 - research on Babylon.js camera setup](12-research-babylonjs-camera-headless.md).

## Answer (summary)

`ArcRotateCamera` in orthographic mode, fixed `beta` at the true isometric tilt and fixed `radius`; `alpha` starts facing from the grid's low-index corner toward the high-index corner. The orbit target's X/Z pan (Y stays fixed at `0`); panning is camera-relative, driven by WASD/arrows and edge-of-screen scroll, clamped to the map edge using the current zoom's ortho extent. Zoom is expressed as "cells visible" horizontally, controlled by mouse wheel, bounded by flat (grid-size-independent) `ZOOM_MIN`/`ZOOM_DEFAULT`/`ZOOM_MAX` constants. Vertical ortho extent is derived from the horizontal extent and canvas aspect ratio. All tunable numbers are named constants grouped together, not inlined. Full spec below.

## Problem Statement

Ticket 12's research fixed the camera *type* (`ArcRotateCamera` in orthographic mode) and the mechanics available (`alpha`/`beta`/`radius`, `ortho*` extents) but left open which concrete values and behaviors to use: how steep the isometric tilt is, which direction the camera starts facing, whether/how the camera pans, how zoom is bounded and controlled, and how the view rectangle adapts to screen aspect ratio. Ticket 16 (Q/E rotation) is blocked on this ticket specifically because it needs `beta`/`radius` to be fixed values it can rely on not changing.

## Solution

Lock `beta` to the true isometric tilt and `radius` to an arbitrary fixed constant (orthographic zoom doesn't depend on camera distance). Anchor the initial `alpha` to the coordinate system from [13](13-coordinate-system.md) rather than an arbitrary angle: the camera starts on the low-index `(0,0)` side, looking inward toward increasing X/Z. The orbit target is the pan cursor itself — its X/Z move as the camera pans (camera-relative, WASD/arrows + edge-scroll), its Y is permanently `0`. Zoom is a "cells visible" quantity (1 cell = 1 world unit, per [13](13-coordinate-system.md)), controlled by mouse wheel and bounded by flat constants independent of the loaded level's actual size. Pan is bounded dynamically from the real grid dimensions and current zoom, so the camera can reach the map edge but not scroll past it into empty space.

## User Stories

1. As the Renderer setting up the scene, I want the isometric tilt and camera distance defined as named constants, so that the "true isometric" look is documented in one place and can be retuned later without hunting through camera-setup code.
2. As the Q/E rotation feature ([16](16-camera-qe-rotation.md)), I want `beta`/`radius` fixed once here and never touched by rotation, so that rotating the view never breaks the isometric tilt or framing.
3. As a player, I want to pan the camera with WASD/arrow keys and by moving my mouse to the screen edge, so that camera movement matches standard RTS conventions I already know.
4. As a player, I want panning to move relative to the camera's current facing, so that "forward" still means "away from me on screen" after I've rotated the view with Q/E.
5. As a player, I want to zoom with the mouse wheel between a fixed near and far limit, so that I can inspect detail or get a wider view without the camera ever showing empty space beyond the map or zooming in absurdly close.
6. As a player, I want panning to stop at the map edge rather than scroll into empty void beyond it, so that the camera always feels anchored to the playable area regardless of current zoom.
7. As the Renderer handling window resize, I want the vertical view extent derived from the horizontal "cells visible" value and the canvas aspect ratio, so that resizing the window changes how much vertical space is shown without changing the horizontal framing the player has zoomed to.
8. As a future engineer tuning game feel, I want every camera parameter (tilt, initial facing, pan speed, zoom min/default/max/step) expressed as a named constant grouped in one place, so that adjusting the feel of the camera never requires touching the framing math itself.

## Implementation Decisions

- **Camera/projection**: `ArcRotateCamera` with `camera.mode = Camera.ORTHOGRAPHIC_CAMERA`, per [12](12-research-babylonjs-camera-headless.md).
- **Tilt (`beta`)**: fixed at the true isometric angle, `π/2 − atan(1/√2)` (≈54.74° from vertical). Named constant (e.g. `ISOMETRIC_TILT_BETA`), never mutated after setup — this is what [16](16-camera-qe-rotation.md) relies on staying constant.
- **Distance (`radius`)**: fixed, arbitrary positive constant. Orthographic projection means apparent size is controlled entirely by the `ortho*` extents (zoom), not by camera distance — `radius` only needs to be large enough to keep the camera outside the scene geometry.
- **Initial facing (`alpha`)**: anchored to the coordinate system rather than an arbitrary angle — the camera starts positioned on the low-index `(0,0)` side of the target, looking inward toward increasing X and Z, so the grid appears to recede away from the viewer toward the far `(W,D)` corner. Concretely, given Babylon's `ArcRotateCamera` position formula (`x = target.x + radius·cos(alpha)·sin(beta)`, `z = target.z + radius·sin(alpha)·sin(beta)`), this requires both `cos(alpha)` and `sin(alpha)` negative, i.e. `alpha = −3π/4` (equivalently `5π/4`). Named constant (e.g. `CAMERA_INITIAL_ALPHA`).
- **Orbit target**: `target.x`/`target.z` are the live pan position, not fixed to grid center — they move as the camera pans. `target.y` is a fixed constant, `0` (the ground plane), and never changes; there is no terrain-height-following.
- **Pan input**: in scope for this ticket (no other ticket owns camera input). WASD/arrow keys and edge-of-screen mouse scroll both drive the same underlying translation of `target.x`/`target.z`. Movement is camera-relative (relative to current `alpha`), not world-axis-locked, so panning direction stays intuitive across the fixed facings [16](16-camera-qe-rotation.md) will introduce. Speed is a named constant (e.g. `PAN_SPEED`).
- **Pan bounds**: zoom-aware clamp, not a flat grid-coordinate clamp. Computed from the real loaded `Grid`'s `width`/`depth` ([14](14-grid-cell-data-structure.md)) and the current ortho view extent, so `target.x`/`target.z` can bring the map edge flush with the viewport edge but never scroll past it into empty space. Recomputed whenever zoom changes; uses the current facing's effective on-screen width/depth for the small, fixed set of rotation facings [16](16-camera-qe-rotation.md) defines.
- **Zoom unit**: "cells visible" — the number of grid cells spanning the horizontal ortho extent. Since 1 cell = 1 world unit ([13](13-coordinate-system.md)), this value is used directly as the horizontal ortho half-extent (`orthoLeft`/`orthoRight = ∓cellsVisible/2`).
- **Zoom bounds**: three flat named constants — `ZOOM_MIN`, `ZOOM_DEFAULT`, `ZOOM_MAX` (example illustrative values: `5`/`20`/`40` cells) — deliberately independent of the loaded level's actual `width`/`depth`. No auto-fit-to-grid coupling: since level size is also hardcoded for the first version, `ZOOM_DEFAULT` and the level's dimensions can simply be chosen to coincide, rather than building dynamic fit-to-grid logic for a requirement (varying, data-driven level sizes at runtime) that doesn't exist yet.
- **Initial zoom**: `ZOOM_DEFAULT`, unconditionally — no clamping against grid size.
- **Zoom control**: mouse wheel, continuous, stepped by a named constant (e.g. `ZOOM_STEP`) per scroll tick, clamped to `[ZOOM_MIN, ZOOM_MAX]`.
- **Vertical ortho extent / aspect ratio**: horizontal extent is the authority (fixed to the current cells-visible zoom value); vertical extent is derived from it and the canvas aspect ratio: `orthoTop/orthoBottom = ∓(cellsVisible/2) / aspectRatio`. Resizing the canvas changes vertical framing, never the horizontal cells-visible value the player zoomed to.
- **Constant grouping**: every tunable camera parameter (`ISOMETRIC_TILT_BETA`, `CAMERA_INITIAL_ALPHA`, `PAN_SPEED`, `ZOOM_MIN`, `ZOOM_DEFAULT`, `ZOOM_MAX`, `ZOOM_STEP`) is a named constant grouped together in one place in the Renderer, not inlined at point of use — so retuning game feel never requires touching the framing/clamping logic itself.

## Testing Decisions

Moved to [33](33-testing-strategy-scope.md#catalogue) as `T15.*`.

## Out of Scope

- Q/E rotation mechanics themselves (speed, snap-vs-continuous, the eventual finer-than-90°-facing behavior) — [16](16-camera-qe-rotation.md), which this ticket unblocks by fixing `beta`/`radius`.
- Auto-fit-to-grid zoom (computing `ZOOM_DEFAULT`/`ZOOM_MAX` dynamically from the loaded level's actual size) — deferred until level size is no longer hardcoded; flagged as a likely future ticket once dynamic level loading exists.
- Exact numeric constant values — the ones given here are illustrative placeholders; final tuning is an implementation-time game-feel pass, not a spec decision.
- Any non-RTS-standard pan/zoom input (click-drag, pinch-zoom, +/- keys) — mouse wheel + WASD/arrows + edge-scroll was chosen as the standard convention; alternates aren't precluded but aren't designed here.

## Further Notes

- The research in [12](12-research-babylonjs-camera-headless.md)/[12-research-findings](12-research-findings.md) suggested an arbitrary `alpha = −π/4` as "classic isometric framing." This ticket deliberately picks a different, coordinate-anchored value (`−3π/4`) instead, since the grid's origin/axes are already fixed by [13](13-coordinate-system.md) and an arbitrary angle would place the camera on an unpredictable diagonal relative to that contract.
- New vocabulary from this ticket ("cells visible" as the canonical zoom unit) has been added to [CONTEXT.md](../CONTEXT.md).
