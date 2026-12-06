# Movement model

Type: grilling
Status: resolved
Blocked by: 13

## Question

Define how free (non-grid-snapped) unit movement works each tick: how a target/velocity is applied to update a unit's fixed-point `(x, z)` `Position` ([13](13-coordinate-system.md)), and how that interacts with the fixed-tick sim model from [07](07-sim-timestep.md).

## Inherited from 18

- May add movement fields (target, velocity) to the Unit's common field set ([18](18-unit-individual-value-schema.md)).
- `heading` is a sim-relevant binary angle `0–4095`. `0` = +X, increasing toward +Z. Trig only through the fixed-point sine lookup table ([ADR 0006](../docs/adr/0006-binary-angle-heading.md)).

## Answer

**Intent, not velocity.** A Behaviour expresses movement only by writing `unit.moveIntent: { target: Cell, style: PathStyle } | null`. The engine applies all movement. Behaviours never write `position` or `speed`, and never turn `heading` for motion.
- **Only the Behaviour writes it.** Player/AI **Commands** are inputs the Behaviour reads ([22](22-behavior-interface.md)) and turns into a MoveIntent, so a type can refuse or reinterpret one.
- **Target is a `Cell`**, not a `Position`. The cell is the arrival region.
- **`PathStyle`** (e.g. scared / cautious / bold) is picked by the Behaviour per intent, from unit and type state (e.g. `scared` when `health * 10 < maxHealth * 3`). There's no per-type style constant or function. A style change is just a new intent.
- Writing a new intent (target or style changed) triggers a re-path and resets `moveOutcome` to `null`.

**Pathfinding is engine-owned, specified in [34](34-pathfinding.md).** The engine stores the result on the unit as `path: Cell[]` (waypoints, with the final one = target). The **steering point** is `centerOf` the next waypoint cell ([13](13-coordinate-system.md)). An intermediate waypoint is passed once `cellOf(position)` enters it, with no braking for it. This ticket only consumes the path.

**Tick phases.**
1. All Behaviours run, in ascending `UnitId`.
2. Movement phase: each unit's step is applied in ascending `UnitId` and checked against positions **already updated this tick** (sequential, not simultaneous). Lower ids win contested space. This bias is accepted because it's deterministic.
3. Deaths are removed ([18](18-unit-individual-value-schema.md)).

**Inertial steering: move along Heading while turning** ([ADR 0007](../docs/adr/0007-inertial-steering.md)). Per unit, per tick:

1. **Turn.** `delta` = shortest turn from `heading` to the bearing of the steering point (`((a - b + 2048) & 4095) - 2048`). Heading changes by at most `turnRate` toward it. Turning never collides (the footprint is a circle), so it always applies, including at speed 0 and on a rejected step.
2. **Desired speed** = min of:
   - `maxSpeed(unit, faction)`.
   - `brakingLimit(dist)`: the highest speed that can still stop within `dist` at `decel`. `dist` is the distance to `centerOf` the target cell. Applies on the final leg only.
   - `turnLimit(|delta|)`: linear from `maxSpeed` at `|delta| = 0` down to `0` at `stopTurnAngle`, and `0` beyond it. A sharp turn therefore means braking and then turning in place.
   - `obstacleLimit`: `brakingLimit(d)`, where `d` is the distance to the first predicted collision (see **Anticipation**).
3. **Accelerate/brake.** `speed` moves toward desired by at most `accel` (up) or `decel` (down).
4. **Displace.** `dx = speed·cos(heading)`, `dz = speed·sin(heading)` via the lookup table, scaled back to sub-units and **rounded half away from zero**. This is symmetric and stateless, with no remainder accumulator: closed-loop re-aiming every tick absorbs the error. For any `speed ≥ 1` the larger component is `≥ 0.707`, so a moving unit always moves.
5. **Validate.** If the end position collides with a unit ([20](20-collision-unit-vs-unit.md)) or a height-1 cell ([21](21-collision-unit-vs-height1-cell.md)), the step is **rejected**: position unchanged, `speed = 0`, `blockedTicks += 1`. Otherwise the step commits and `blockedTicks = 0`. From speed 0 the next steps start at `accel` size, so a blocked unit creeps up to the obstacle and the gap shrinks to `≤ accel` on its own.

**Why turnLimit is required (orbit).** A Cell target alone does **not** stop orbiting. Turn radius is about `speed / ω`. For example, speed 100 sub-units/tick with turnRate 32 (ω ≈ 0.049 rad/tick) gives r ≈ 2040 sub-units, far more than the 500 sub-units from a cell's center to its edge, so a fast heavy unit could circle the target cell forever. turnLimit drives speed toward 0 as `|delta|` grows, so the radius shrinks toward 0 and the unit always converges.

**Anticipation.** A unit slows *before* contact: it probes points along its current Heading every `PROBE_STEP` sub-units, out to its braking distance plus a margin. Each probe uses the same boolean collision check as step 5, with other units treated as static at their current positions. The first hit at distance `d` sets `obstacleLimit = brakingLimit(d)`. The prediction doesn't have to be perfect, only consistent. The reject rule in step 5 is the hard guarantee.

**Ending an intent.**
- **Arrived**: `speed = 0` and `cellOf(position) = target`. The engine clears `moveIntent` and sets `moveOutcome = Arrived`. The resting point is near the center, not exact (several units can share a target cell).
- **Unreachable**: the pathfinder finds no path, for example because the target cell is overcrowded ([34](34-pathfinding.md)). The unit brakes, the intent is cleared, and `moveOutcome = Unreachable`. This can stop the unit early, before the target.
- **Stuck**: when `blockedTicks` reaches `BLOCKED_REPATH_TICKS`, the engine re-paths with current unit positions as obstacles. If that finds no path, the outcome is Unreachable.
- **Cancelled**: the Behaviour writes `null`. The unit decelerates to a stop, still with anticipation and validation, and `moveOutcome` stays `null`.
- A Behaviour reads `moveOutcome` on the next tick.

**UnitType changes** (amends [17](17-unittype-config-schema.md)):
- `baseMoveSpeed` is replaced by `maxSpeed(unit, faction) => int` sub-units/tick. It's pure, derived and never stored, mirroring `maxHealth(faction)`. Each type writes its own integer-math modifiers, e.g. `health * 10 < maxHealth(faction) * 3 ? base / 2 : base`. `0` = immobile.
- New `weight: int ≥ 1`, a fixed per-type constant validated at load. Engine-wide inverse formulas, using integer division and named engine constants:
  - `turnRate = max(1, TURN_K / weight)` (Heading steps/tick)
  - `accel = max(1, ACCEL_K / weight)`, `decel = max(1, DECEL_K / weight)` (sub-units/tick²)
  - `stopTurnAngle = clamp(STOP_K / weight, 1, 2048)` (Heading steps). Heavier units brake earlier for turns, and `2048` = never stops for a turn.
  - The `max(1, …)` floors guarantee every unit can eventually turn and stop.

**Unit common fields added** (amends [18](18-unit-individual-value-schema.md)). All comply with 18's value rule:

| Field | Type | Written by | Notes |
|---|---|---|---|
| `moveIntent` | `{ target: Cell, style: PathStyle } \| null` | Behaviour | Spawns as `null`. |
| `moveOutcome` | `Arrived \| Unreachable \| null` (string enum) | Engine | Reset to `null` by a new intent. |
| `speed` | int sub-units/tick, `≥ 0` | Engine | Spawns at `0`. |
| `blockedTicks` | int `≥ 0` | Engine | Consecutive rejected steps. |
| `path` | `Cell[]` | Engine | Contents are defined in [34](34-pathfinding.md). Empty when there's no intent. |

**Determinism.** Integer-only: distances use integer `isqrt`, and trig uses the lookup table (ADR 0006). There's no `Math.sqrt`/`Math.sin` in SimCore.

**Resolves [10](10-collision-resolution-policy.md)'s "rejected/clamped"** as **reject** (no clamp-to-contact), plus anticipatory slowing.

## Testing Decisions

Moved to [33](33-testing-strategy-scope.md#catalogue) as `T19.*`.

## Out of Scope

- The pathfinding algorithm, PathStyle semantics, crowding and unreachable rules: [34](34-pathfinding.md).
- The exact collision geometry tests (circle vs circle, circle vs height-1 cell): [20](20-collision-unit-vs-unit.md) and [21](21-collision-unit-vs-height1-cell.md). This ticket only needs a boolean "does this end position collide".
- How Commands reach a Behaviour, and its read/write interface: [22](22-behavior-interface.md).
- Values for the engine constants (`TURN_K`, `ACCEL_K`, `DECEL_K`, `STOP_K`, `PROBE_STEP`, `BLOCKED_REPATH_TICKS`, the probe margin): implementation tuning.
- Reversing, strafing, formations and group movement.
- Renderer interpolation between ticks: [30](30-sim-render-module-boundary.md).

## Amended by 20

[20](20-collision-unit-vs-unit.md) / [ADR 0008](../docs/adr/0008-endpoint-collision-global-step-cap.md):
- Desired speed gains a fifth bound, the engine constant `MAX_STEP`: effective speed is `min(maxSpeed(unit, faction), MAX_STEP, …)`. Load time asserts `MAX_STEP < 4 · min(collisionRadius)`, so an end-point test can't tunnel through another unit.
- Load time asserts `PROBE_STEP ≤ MAX_STEP`, so probes never skip a unit.
- Collision is between all units regardless of faction. Units at `health = 0` still move and block until the end-of-tick removal.
- A unit that already overlaps another (from a runtime spawn) may step only to increase its distance from it.

## Amended by 21

[21](21-collision-unit-vs-height1-cell.md):
- The `MAX_STEP` assert is now `MAX_STEP + 1 < 2 · min(collisionRadius)`, replacing `4r`, and `collisionRadius ≤ 500`.
- `moveIntent` gains an optional `fitRadius: int`, so it becomes `{ target: Cell, style: PathStyle, fitRadius? }`. When it is set, **Arrived** also requires that a circle of `fitRadius` at the unit's position penetrates no Blocking cell. It affects only the arrival test, never collision or rendering, and it checks walls only. Use: a blocked morph steers to its own cell center ([35](35-morph-runtime-spawn.md)).
- The "already overlapping another unit" line from the 20 amendment is void: units never overlap ([ADR 0009](../docs/adr/0009-units-never-overlap.md)).

## Amended by 22

[22](22-behavior-interface.md):
- **Command is retired.** Players never instruct units. A Behaviour picks its `MoveIntent` from Doctrine, its Flag assignment and what it sees.
- A Behaviour returns `moveIntent` in its result: omitted = unchanged, `null` = cancel. The engine commits it after all Behaviours have run.
- Tick phases are now: Recruitment → Behaviours → commit results → Effects → Movement → Deaths.

## Amended by 34

[34](34-pathfinding.md):
- **PathStyle** is a record of integer gradients `{ fogCost, dangerCost, crowdCost }`, not a named style. The Behaviour computes it per intent (per-type presets for now).
- **Waypoint advance:** an intermediate waypoint is passed when the `collisionRadius` sweep from the current position to the waypoint after it is clear (against Terrain memory). This replaces "once `cellOf(position)` enters it". The final waypoint and arrival are unchanged.
- **Re-path** iff the returned intent differs from the current one (target or any PathStyle field). It is run in a new **Pathing** phase before Movement, via the new engine field `repathPending: boolean`, which is also set at the stuck threshold, on nearby Terrain memory changes and on Conversion. Pathing resets `blockedTicks`. Stuck re-paths therefore run one tick after the threshold is reached.
- Load assert per UnitType: `accel · ALIGN_SAFETY ≤ 500 − collisionRadius` (giants must be heavy).
