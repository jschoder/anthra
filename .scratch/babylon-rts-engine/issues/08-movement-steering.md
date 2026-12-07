# 08 — Movement & steering

**What to build:** A unit whose Behaviour sets a MoveIntent on an open Grid steers there, moving while it turns, accelerating and braking by its weight, and ends `Arrived` inside the target cell without orbiting. Until Pathing lands (14), the Path is the target cell alone.

**Blocked by:** 07

**Status:** done (f45df02)

Reference: [spec](../spec.md) § Movement and collision, § Determinism rules. Map decisions 19, 20; ADR 0006, 0007, 0008.

- [x] `MoveIntent { target, style, fitRadius? }`, `MoveOutcome`, `speed` and `path` on the Unit; a new intent resets `moveOutcome`
- [x] Heading as a 4096-step binary angle with a fixed-point trig lookup table; displacement rounds half away from zero
- [x] turnRate, accel, decel and stopTurnAngle derived as `K / weight`; speed approaches min(maxSpeed, braking, turnLimit)
- [x] Global `MAX_STEP` cap; movement applied in ascending UnitId
- [x] A scripted fixture mover reaches any reachable open-field target
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T19.1, T19.2, T19.3, T20.5

## Implementation notes

- **Deviation from [19] and spec.md (user decision):**
  - `stopTurnAngle = clamp(STOP_K / weight, 1, QUARTER_TURN)`. The cap is 1024, not 2048.
  - A simulation found an orbit whenever `stopTurnAngle > 1024`. Example: weight 6, maxSpeed 71, start (488, 453), heading 0, target Cell (0, 0) — the unit circles the centre at about 70 sub-units with |delta| ≈ 1280.
  - A regular-polygon orbit always needs a pre-turn |delta| > 90°, and `turnLimit` is 0 there. So "2048 = never stops for a turn" can't hold together with "units never orbit".
  - The pinned property example fails if the cap is put back to 2048.
  - spec.md and Map ticket 19 still say 2048.
- **Trig** (`src/sim/angle.ts`):
  - `SINE` is a quarter-wave table at `SIN_SCALE` = 2^16. It is built at load from a Taylor series in IEEE + − × ÷ only, which every engine rounds identically, then rounded once to integers. There is no `Math.sin` (user decision).
  - `sin`/`cos` fold the quadrant and never return −0.
  - `turnDelta(from, to)` = `((to − from + 2048) & 4095) − 2048`.
  - `bearing(dx, dz)`: folds into the first octant, binary-searches the table by cross product, rounds to the nearest step by comparing |cross|, then unfolds. Mirrored vectors give mirrored bearings.
  - `displacement(speed, heading)` = `roundHalfAwayFromZero(speed · sin / 2^16)` per component. The division is exact, so the existing coords helper is reused.
  - `HEADING_STEPS` and `Heading` stay in unit.ts.
- **Steering** (`moveUnits` in `src/sim/movement.ts`, run as the Movement phase). Per unit, in `Map` order (ascending UnitId):
  1. **With an intent:**
     - The steering point is `centerOf(path[0])`.
     - At exactly that point `delta` = 0 and Heading is kept; otherwise `delta = turnDelta(heading, bearing)`.
     - Heading turns by `clamp(delta, ±turnRate)`.
     - `cap = min(maxSpeed, MAX_STEP)`; desired = `min(brakingLimit, turnLimit(|delta|))`, both of which are ≤ cap.
  2. **Without an intent:** desired = 0, so the unit coasts along its Heading.
  3. Speed moves toward desired by at most `accel` up or `decel` down.
  4. The unit is displaced.
  5. If it has an intent, speed is 0 and `cellOf(position)` is the target: `moveIntent = null`, `path = []`, `moveOutcome = Arrived`.
- **Speed limits:**
  - `brakingLimit` is the largest `v ≤ cap` with `S(v)² ≤ dx² + dz²`, where `S(v) = n·v − decel·n(n−1)/2`, `n = ⌈v/decel⌉`. That is the exact discrete stopping distance, this Tick's step included. Comparing squares avoids `isqrt`.
  - `turnLimit` reads the **pre-turn** |delta| (the literal reading of [19]; the no-orbit argument needs it). It falls linearly from `cap`, not raw `maxSpeed`, to 0 at `stopTurnAngle`.
- **Commit:**
  - Any `moveIntent` written, `null` (a cancel) included, sets `moveIntent` (a `structuredClone`), sets `path` to `[target]` or `[]`, and empties `moveOutcome`.
  - There is no equality check: it is unobservable in 08. Ticket 14 adds re-path-on-change.
  - `path[0]` is the same (immutable) Cell object as `moveIntent.target`.
- **Constants** (tuning): `TURN_K` = 4096, `DECEL_K` = 500, `STOP_K` = 4·`TURN_K`, with `ACCEL_K` = 250 unchanged. At weight 20 that gives turnRate 204 (18°/Tick), accel 12, decel 25 and stopTurnAngle 819 (72°). `QUARTER_TURN` and `HALF_TURN` live in angle.ts.
- **Unit and UnitType:**
  - Unit gains `moveIntent`, `moveOutcome` (`MoveOutcome.Arrived | Unreachable`, a string enum), `speed` and `path`. They spawn as null, null, 0 and [].
  - `UnitType.maxSpeed(unit, faction)`: a result that isn't a safe integer ≥ 0 throws `unitTypes.<id>.maxSpeed: expected an integer ≥ 0, got …`.
  - `speed` joins the Observable fields in Faction views.
  - `blockedTicks` and `repathPending` are left to 10 and 14.
- **Fixtures:**
  - `fixtureType` defaults to `maxSpeed: () => MAX_STEP`.
  - `mover(target)` asks for its intent while it holds neither an intent nor an outcome. `FixtureUnitTypeId.Mover` goes to Cell (0, 0), so the T33.2 contract suite covers it.
  - `test/fixtures/movement.ts` holds `firstUnit`, `ticksToOutcome`, `arrivalBudget` and `lightestWeight`. `arrivalBudget` is twice (half turn + speed up + brake + distance at cap), from the engine's formulas; `lightestWeight` is the lightest weight `alignOk` allows.
- **Tests:**
  - Unit: T19.1, T19.2.
  - Scenario: T19.3 (weights `lightestWeight(250)`, 7, 20, 100, 1000 × maxSpeed 1, 40, MAX_STEP; target 2 cells behind, left, right); T20.5 (on axis, and off axis where a rounded step exceeds MAX_STEP but stays under MAX_STEP + 1); commit, cancel and coast, at-centre arrival, re-issue after Arrived, immobile units, maxSpeed validation, Observable speed.
  - Property: the fixture mover reaches any open-field target on grids up to 6×6.
  - Mutation checks run by hand: dropping the MAX_STEP cap fails T20.5; a 2048 cap fails T19.1 and the property.
  - Existing tests got the new fields (the T46.3, view and drawnUnit literals). The "every field well-formed" result test now expects the committed intent.
- **Deliberate exception to the test rules:** the unit layer keeps two oracle tests that the catalogue doesn't list. The table matches `Math.sin`/`Math.cos` at every Heading, and `bearing` is within one step of `atan2`. No Match-seam test can check the table's precision. Drop them if the rule should be strict.
- **Limitations and follow-ups:**
  - No collision yet: units pass through units and walls. An off-map target walks off the map (10 blocks it at the wall, 14 makes it Unreachable).
  - The ascending-UnitId order is structural only, until collision makes it observable (T19.5, T20.8 in 10).
  - A unit with `maxSpeed` 0 and an intent elsewhere turns forever and never gets an outcome. It has no rejected steps, so 14's stuck rule won't fire either.
  - A unit already in its target cell that must turn ≥ stopTurnAngle arrives where it stands, anywhere in the cell (spec: "near the center, not exact"). 14's `fitRadius` covers the case that needs the centre.
  - Review leftovers:
    - the binary-search shape appears twice (bearing, brakingLimit);
    - `max(1, floor(K / weight))` appears four times;
    - Heading wrapping (`& (HEADING_STEPS − 1)`) is also done in movement.ts;
    - the `human` test helper is now in a third file;
    - tests build Unit literals by hand in four places (no shared Unit fixture).
