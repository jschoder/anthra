# 04 — Camera Q/E rotation

**What to build:** The Player rotates the view in 90° snaps with Q and E between the four Facings. Each step eases in and out, rapid presses queue as chained steps, and panning is frozen until the Facing settles.

**Blocked by:** 03

**Status:** done (9a0a82a)

Reference: [spec](../spec.md) § Renderer (Camera). Map decision 16; ADR 0003.

- [x] Facing index 0–3 wraps freely; each step changes `alpha` only, ±90° the short way, over `ROTATE_DURATION_MS`
- [x] Edge-triggered input (one step per key-down, no auto-repeat); E spins the world clockwise, Q mirrors it
- [x] The pan clamp (T15.1) holds at all four Facings
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T16.1–T16.3

## Implementation notes

- **Pan clamp across a turn (user decision: snap on landing):** the target stays put during a turn, and the clamp is evaluated at the Facing being left. On the frame a step lands, the new Facing's clamp pulls the target in. If the Player is panned hard to a map edge, that is a jump of up to 2 · `BLOCK_HEIGHT` cells on one axis, because 03's clamp box shifts with the Facing. Accepted as a limitation.
  - Zoom stays live during a turn. Zooming out mid-turn therefore re-clamps at the Facing being left, so the target can still move then.
- **Core:** `updateCamera(state, input, dtMs, map, aspect)` in `src/renderer/camera.ts` is the render loop's per-frame body, moved out so that Node can test it.
  - `CameraState` now lives in camera.ts and gains `turns` (the queued steps; `turns[0]` is in flight) and `turnMs`. `cameraAlpha(state)` gives the alpha to draw.
  - Every press is its own step: E then Q mid-turn plays both steps. When a step lands, the frame's leftover time carries into the next queued step.
  - Pan is ignored in any frame that starts or ends with a step in flight.
  - Facing stays 0–3, and alpha is never normalised: a wrap landing shifts alpha by 2π, which is the same view. Babylon leaves alpha alone when no alpha limits are set.
- **Constants:**
  - `ROTATE_DURATION_MS` = 250.
  - `ROTATE_STEP` = π/2.
  - `ROTATE_EASE` is a hand-written cubic in-out, so that camera.ts stays free of Babylon.
  - `E_TURN` = 1: alpha grows, so the camera orbits counterclockwise as seen from above and the world spins clockwise.
- **Input:** `controls.takeTurns()` reads `KeyE` / `KeyQ` by `e.code` and skips events with `e.repeat`.
- **Lights (03 follow-up):** every frame, the sun's azimuth and the side light turn with `camera.alpha`, through the ease too (`onBeforeRenderObservable`). Shadows and T27.8 remain with 06.
- **Tests:**
  - T16.1, T16.2 and the pan half of T16.3 run in Node against `updateCamera`.
  - The beta/radius half of T16.3 runs in Chromium, although the catalogue lists T16 under Node: it needs a real `ArcRotateCamera`. In that test, `beta` and `radius` are redefined as throwing setters and driven with fast-check input sequences.
  - The Chromium T15.1 test now runs at all four Facings, and ties each binding corner to its own side edge.
  - A Chromium check of the lights: a scene with fourfold rotational symmetry renders the same at every Facing. Fewer than 50 px may differ. Edge rounding gives about 12; unturned lights gave about 750.
  - Mutations the tests catch: re-planning on a press, a dropped press, no leftover carry, taking the long way at a wrap, E flipped, and pan not frozen.
- **Follow-ups:**
  - CONTEXT.md lists "turn" and "step" under _Avoid_ for Tick, but the code uses `Turn` / `turns` for Q/E steps. Add a glossary entry, or rename them if this confuses.
  - Review smells left as they are:
    - The settled-state literal (`turns: [], turnMs: 0`) is repeated in four places.
    - The side light works out `groundAxes`' right axis from alpha again.
