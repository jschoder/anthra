# 09 — Renderer interpolation

**What to build:** Moving units glide smoothly at 10 Ticks per second. The Renderer draws one Tick behind, interpolating Position and Heading between the last two views. Per-unit Renderer state lives in a `Map<UnitId, …>` that drops a unit's entry when the unit vanishes from view.

**Blocked by:** 06, 08

**Status:** done (e0dd0a7)

Reference: [spec](../spec.md) § Renderer (View intake). Map decision 30.

- [x] Interpolation factor from wall-clock time within the current Tick; no extrapolation
- [x] Heading interpolates the short way around the 4096-step circle
- [x] A unit appearing in a view is drawn at its current state; a vanished unit's Renderer state is dropped
- [x] Renderer-node tests: drawn Position and Heading equal the earlier view at the start of a Tick and the later view at its end, and never leave the segment between them

## Implementation notes

- **View intake** (`src/renderer/viewIntake.ts`): `createViewIntake(unitTypes, colourOf)` returns `receive(units, now)` and `drawnAt(now)`. It has no Babylon, so it is tested in Renderer-node.
  - State is a `Map<UnitId, { from, to }>`, the unit in the last two views. On `receive`, entries for units missing from the view are deleted. A unit already known shifts `to` into `from`; a new one gets `from = to`.
  - `t = min(1, (now − arrived) / TICK_MS)`, where `arrived` is when the newest view came in. Past 1 the unit holds on the newest view.
  - Position is lerped in **integer sub-units**, then divided by `SUB_UNITS`. That makes both ends exact, keeps a still unit exactly still, and keeps every value on the segment. Lerping float world units would give none of these.
  - Heading is `from + turnDelta(from, to)·t`, wrapped into [0, 4096) with a double `%`. A single `floor` wrap returned 4096 (or −5e-324) a hair into a turn back across 0. A test pins this.
- **Choice: everything but Position and Heading comes from the newest view.** Fill, colour, type and scale switch when a view arrives, and a vanished unit disappears then, a Tick before its position would have caught up. [30] specifies only Position and Heading, plus appear and vanish.
- **Wiring** (`src/renderer/renderer.ts`): `show` feeds each view to the intake at `performance.now()`. The render loop calls `units.draw(intake.drawnAt(performance.now()))` every frame, so `units.draw` now runs per frame (O(units), buffers reused).
- **Tests** (`test/renderer-node/viewIntake.test.ts`):
  - Examples: appear; linear in wall-clock time; late Tick holds; short way across 0 in both directions; Heading range a hair into a turn; vanish and return.
  - The property covers the ticket's "equal at start and end, never leave the segment". It checks inside the box and collinear for x/z, and on the short arc for Heading. Elapsed time is drawn as uniform microseconds: `fc.double` in [0, 1] mostly draws t ≈ 0 and missed a t² mutant.
  - Mutation checks run by hand, each caught by the property alone: float world-unit lerp, long-way Heading, t² on one axis.
  - No catalogue ID: [30] has no interpolation entry in the catalogue, and this ticket names none.
- **Limitations and follow-ups:**
  - **Game speed:** a Tick is always `TICK_MS` of wall-clock. Nothing sends `speed` yet, and no ticket owns its controls (03 note). At 2× units would jump half a step every Tick; at 0.5× they would glide, then freeze. Whoever adds speed controls must pass the Tick's wall-clock length (`TICK_MS / speed`) to the intake. 23's Corpse sink, timed in sim time, needs the same in-Tick fraction.
  - **Early view:** if a view arrives before t reaches 1 (message jitter, Worker catch-up bursts), the unit jumps the rest of the way, because the lerp restarts from the earlier view as [30] says. Units have no continue-from-shown rule; only fog does (T41.6).
  - **Not seen in the app:** the demo has no UnitTypes or units (26), so nothing moves on screen yet. A smoke run of the web build in headless Chrome shows the terrain with no console errors.
  - Review leftovers:
    - the test's `viewUnit` literal helper copies drawnUnit.test.ts (no shared Unit fixture: now five places);
    - main-thread runtime imports of SimCore constants and helpers (`TICK_MS`, `turnDelta`). This goes against spec "the Renderer depends on SimCore types only for the view shape", which drawnUnit.ts already breaks. The web bundle was checked: no SimCore code beyond these is pulled in;
    - the x/z world-unit conversion now lives both in `drawnUnit` and in the intake's override.
