# 10 — Collision

**What to build:** Units never overlap each other or Blocking cells while moving. A step that would collide is rejected and the unit's speed drops to 0, probes slow units before contact, and the lower UnitId wins a contested gap. Fast, small units can't tunnel or slip through diagonal seams.

**Blocked by:** 08

**Status:** done (c25a60d)

Reference: [spec](../spec.md) § Movement and collision. Map decisions 10, 19, 20, 21; ADR 0008, 0009.

- [x] End-point test only, plus probes along Heading in `PROBE_STEP` increments
- [x] A rejected step keeps the Position, sets speed to 0, increments `blockedTicks` and still applies the turn
- [x] Broad phase is contract-only: equal to brute force and reflecting each committed step immediately
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T19.4, T19.5, T20.4, T20.6, T20.8, T20.9, T21.4, T21.5, T21.9, T21.10

## Implementation notes

- **Step validation** (`moveUnit` in `src/sim/movement.ts`):
  - One check serves steps and probes: `hitsBlocking(grid, p, r) || index.overlapsUnit(p, r, unit.id)`.
  - After the speed update, the end point is tested. If it collides, the step is rejected: Position is kept, `speed = 0` and `blockedTicks++`. The turn from step 1 stands.
  - Otherwise `index.move(unit, end)` commits it and `blockedTicks = 0`.
  - A speed-0 step ends where the unit stands, which never collides, so it commits and resets `blockedTicks`. A unit turning in place (turnLimit 0) is therefore not "blocked". This may delay 14's stuck detection.
  - The arrival check is unchanged and also runs after a rejected step: speed 0 inside the target cell is `Arrived` ([19]'s definition).
- **Anticipation** (`obstacleLimit`):
  - Only with an intent. Without one, desired is already 0, so probes could change nothing.
  - Probes sit along the **post-turn** Heading (the one the step is taken along), at `displacement(k·PROBE_STEP)` from the Position.
  - They run while `k·PROBE_STEP < stoppingDistance(desired, decel)`.
  - The first hit at distance `d` (nominal, `k·PROBE_STEP`) gives `brakingLimit(d², decel, desired)`.
  - **Deviation from [19]'s wording:** there is no probe margin constant. A hit at `d ≥ stoppingDistance(desired)` gives `brakingLimit(d) ≥ desired`, so a margin can never change the result.
  - Since `d` is the colliding probe's distance, the unit plans to stop on a colliding point. A typical approach therefore ends in one rejection, then a creep up to the obstacle, finishing less than `accel` short of it. The reject rule is the hard guarantee.
- **Broad phase** (`createUnitIndex` in `src/sim/collision.ts`, user decision over brute force):
  - `Map<number, Unit[]>` keyed by Cell. A query reads the 3×3 Cells around its point, since `2·MAX_RADIUS < 1000`.
  - `move(unit, to)` sets the Position and re-files the unit, so a step can't be committed without the index seeing it.
  - It is rebuilt at the start of every Movement phase. It is not sim state, so the state hash is unchanged.
  - The key `i·65536 + j` can map two far-apart Cells to one key (negative or huge coordinates). That only adds candidates, which the exact predicate filters out.
  - `placeUnits`' load-time overlap check stays brute force.
- **Unit:** `blockedTicks` (spawns at 0). Own units see it; it is not an Observable field.
- **Tests:**
  - Scenario (`test/scenario/collision.test.ts`):
    - T19.4: wall face, off-axis target, a two-Tick turn while rejected.
    - T19.5: both id orders, plus a replay compared Tick by Tick.
    - T20.4: all 9 faction pairs, Neutral included.
    - T20.6 and T21.5: every phase 0..MAX_STEP−1.
    - T20.8: precondition asserts, plus a control where unit 1 stands still.
    - T21.4: a staircase barrier of diagonal seams. 24 bearings × every phase drive straight at one seam corner. 3600 Matches take about 3 s, so the test has a 30 s timeout.
    - An anticipation test with no catalogue ID: a weight-20 unit facing a wall or a unit falls behind an open-corridor run before any rejection, then rests less than `accel` short.
  - Property (`test/property/collision.test.ts`):
    - T20.9 calls the index directly against brute force, with random moves (off-map included) and queries, many right next to a unit.
    - T21.9 and T21.10 run random ≤ 6×6 walled grids with up to 8 units, each its own type, for 40 Ticks.
  - The "at MAX_STEP" tests use `SMALLEST_RADIUS` at `lightestWeight`. Its decel is ≥ MAX_STEP, so probes never slow it.
    - Each run asserts a step was rejected while the unit moved at `MAX_STEP − 1` or faster.
    - The `− 1` is there because a one-step re-aim's turnLimit trims a sub-unit.
    - As a result, probes are covered only by the anticipation test and the properties.
  - Mutation checks run by hand:
    - no reject: every new test fails except T20.9;
    - walls-only check: the unit-vs-unit tests and the probe test fail;
    - `move` never re-files: T20.9 fails;
    - query reads only its own column: T19.5, T20.9 and T21.10 fail;
    - no probes: the anticipation test fails.
- **Limitations and follow-ups:**
  - `BLOCKED_REPATH_TICKS`, `repathPending` and the stuck re-path are left to 14. T20.7 is left to 15.
  - Review leftovers:
    - `human()` is now exported from `test/fixtures/world.ts`, but the local copies in `test/scenario/{units,movement,behaviours}.test.ts` are still there;
    - `SMALLEST_RADIUS` repeats `smallestRadius` in `test/unit/registry.test.ts`;
    - `createUnitIndex`'s `radiusOf` callback has the same registry lookup at both call sites.
