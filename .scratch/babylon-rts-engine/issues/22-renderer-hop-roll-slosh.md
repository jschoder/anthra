# 22 — Renderer: Hop, Roll & Slosh

**What to build:** Moving units read physically. Hop types hop with a height set by their weight and a fixed stride, Roll types slide upright, and every unit's fill line tilts (Slosh) as it speeds up, brakes, turns or lands.

**Blocked by:** 09

**Status:** done

Reference: [spec](../spec.md) § Renderer (Motion visuals). Map decision 39.

- [x] `hopHeight = clamp(HOP_K / weight, HOP_MIN, HOP_MAX)`; the phase advances by interpolated distance / `HOP_STRIDE`; a stopping unit finishes its hop and rests at y = 0
- [x] Slosh tilt never exceeds `min(f, 1−f)`; Roll types get no landing kick
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T39.1–T39.8

## Implementation notes

- **Decisions made here (open to the user's review):**
  1. **Tuning values.** Decision 39 leaves them to a prototype pass, so these are provisional and have not been seen moving in the app:
     - `HOP_K` = 3 (weight 20 hops 0.15), `HOP_MIN` = 0.05, `HOP_MAX` = 0.2;
     - `HOP_STRIDE` = 0.6 cells, so 2.5 hops/s at `MAX_STEP`;
     - `HOP_FINISH_RATE` = 2 hops/s;
     - Slosh spring: stiffness 80 /s², damping 4 /s (about 1.4 Hz, ζ ≈ 0.22), gain 4, kick 4 per cell of hop height.
  2. **Spring input as impulses.** Each frame, the change of the drawn velocity (cells/s), turned into the unit's frame by the drawn Heading, goes into the spring's rate against it (`−GAIN·Δv`). A landing adds `KICK·height` forward. This is the acceleration input integrated over the frame, with no division by a short frame's dt. The spring steps by semi-implicit Euler.
  3. **`SLOSH_MAX_STEP_S` = 50 ms**, an extra rule beyond decision 39's four constants. A longer frame steps the spring only 50 ms, so it runs in slow motion. Without the cap, Euler blows up past about 0.2 s, for example on returning to a backgrounded tab.
  4. **Only the drawn tilt is clamped** to `min(f, 1−f)`, not the spring. A unit that heals mid-Slosh can show tilt that the clamp was hiding. Decision 39 fits either reading.
  5. **"Stopped"** means a frame in which the drawn position didn't move. That includes the hold frames while a view is late.
  6. **A hop of no height isn't a hop.** A Roll type stays at phase 0, so it never lands and is never kicked. After Roll → Hop, the unit hops at its next move. After Hop → Roll mid-hop, it finishes the hop at the old height, then rolls (T39.4).
  7. **State starts when the unit enters a view** (`receive`), not at its first draw. The two differ only if no frame is drawn during the unit's first Tick.
  8. `HOP_*` constants are exported and read by the tests. The Slosh constants are private to `motion.ts`.
- **Structure:**
  - `src/renderer/motion.ts` (pure):
    - the constants, and `hopHeight(weight, motion)`;
    - `MotionState`, and `restingAt(x, z, now)`;
    - `stepMotion(state, unit, now, height)`, which returns `{ y, tiltX, tiltZ }`.
  - `viewIntake.ts`:
    - `createViewIntake(unitTypes, visuals, colourOf)`;
    - per-unit state gains `motionState`;
    - each `drawnAt` call is now a frame: it moves every unit's Hop and Slosh on to `now`.
  - `DrawnUnit.tiltX/tiltZ`: the fill plane `h = fill + tiltX·x + tiltZ·z`, in the mesh's own normalised coordinates (front +X).
  - `writeInstance` fills a third thin-instance buffer, `unitTilt` (`INSTANCE_TILT_STRIDE` = 2).
  - `units.ts` shader:
    - `h` is measured from the tilted plane;
    - the fill surface is shaded with the plane's normal (`vSurfaceW`) instead of straight up;
    - with no tilt, the look is the same as before.
- **Tests:**
  - Renderer-node, `viewIntake.test.ts` › "Hop, Roll and Slosh":
    - **T39.1–T39.7**: T39.4 covers Hop → Hop, Hop → Roll, Roll → Hop, and Hop → Roll landing on the move → Hop. T39.5 is a property over random paths, fills, types and frame gaps.
    - Speeding up tilts the fill line back and braking tilts it forward, in the unit's own frame, at 3 Headings.
    - Turning puts the outer side higher.
  - Chromium, `units.test.ts`: **T39.8**.
    - A ball speeds up toward screen-right through the real intake.
    - The fill line is measured on the front surface, half a radius either side of the axis.
    - At rest (the control) it is level. While speeding up, the rear is higher by more than 0.05.
  - `drawnUnit.test.ts`: the tilt buffer joins the untouched-slot check.
  - Mutation checks run by hand, each caught:
    - no tilt clamp;
    - height refreshed every frame;
    - a stopped hop snapping, never finishing, or finishing faster than `HOP_FINISH_RATE`;
    - a fresh unit's spring not at rest;
    - gain sign; side sign; Slosh in the world frame;
    - phase ×2; Roll hopping; no `HOP_MAX` clamp;
    - rollers landing and kicked;
    - in the shader: tilt dropped, its sign flipped, the tilt buffer ignored.
  - Full suite passes.
    - One run hit a pre-existing flake in `test/scenario/run.test.ts`, "act may return a Promise…". Its order depends on a 1 ms timer firing before a 2 ms one under load. It passed 5/5 alone and in the rerun.
- **Limitations and follow-ups:**
  - **Game speed and pause** (09's note): interpolation runs over a fixed `TICK_MS` of wall-clock.
    - At 0.5× a unit holds for half of each gap, and at 2× it jumps. Slosh shows both as braking and starting pulses. A review probe measured settled tilt of ±0.15–0.18, against ±0.001 at 1×.
    - The holds also take the finish-hop path. On pause, every hopper finishes its hop in wall-clock time.
    - The fix belongs with speed controls: pass the Tick's wall-clock length. The finish rate should probably scale with it.
  - Late views at 1× (Worker jitter) probably give a small braking pulse each. This is inferred, not measured.
  - **Named constants:** spec.md's list doesn't name `HOP_FINISH_RATE`. It was not amended, as 21 didn't add `FLAG_*` there either.
  - The fill surface's shading by the plane's normal has no pixel test, only compiling (T27.9).
  - The demo has no units (26), so none of this has been seen on screen.
  - **Review leftovers:**
    - the Heading → radians formula is now in both `drawnUnit.ts` and `motion.ts`;
    - `writeInstance` takes three buffers (a data clump), and `units.ts` repeats allocate / set / update for each;
    - the T39 tests sample the arc `4t(1−t)`, which decision 39 fixes, so it is not a tuning curve;
    - T39.8's 0.05 margin depends on the spring constants and the acceleration the test chose;
    - the Node "no mesh" visual is written twice (`viewIntake.test.ts`, `rendererView.test.ts`);
    - `motion.ts` imports `HEADING_STEPS` at runtime, as `drawnUnit.ts` and `viewIntake.ts` already do.
