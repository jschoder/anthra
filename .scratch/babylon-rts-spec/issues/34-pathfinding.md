# Pathfinding

Type: grilling
Status: resolved

## Question

Define the engine-owned pathfinder that turns a `MoveIntent` (`{ target: Cell, style: PathStyle }`) into the unit's `path: Cell[]`. This covers:
- the algorithm (e.g. grid A*)
- what each `PathStyle` (scared / cautious / bold) weighs
- how unit footprint (`collisionRadius`) and height-1 cells constrain the path
- when the target counts as unreachable, including overcrowded target cells
- re-pathing with current unit positions as obstacles after `BLOCKED_REPATH_TICKS`.

## Inherited from 19

- The engine owns pathfinding. Behaviours only pick the target and style ([19](19-movement-model.md)).
- `path` is plain data on the Unit (18's value rule). Its final waypoint is the target. The steering point is `centerOf` the next waypoint ([13](13-coordinate-system.md)), and an intermediate waypoint is passed when `cellOf(position)` enters it.
- Triggers: a new MoveIntent (target or style changed), and the stuck threshold.
- "No path" means `moveOutcome = Unreachable`. The unit brakes and the intent is cleared, which can stop it early.
- Units move along curves (move-while-turning, [ADR 0007](../docs/adr/0007-inertial-steering.md)), so the actual track deviates from the cell polyline. It's worth deciding whether paths keep a clearance margin from height-1 cells.
- Open: whether the styles read danger (enemy units) or fog state, which would add [25](25-fog-visibility-computation.md)/[26](26-fog-state-representation.md) as blockers.

## Inherited from 21

- A Blocking cell is `height ≥ 1`. The predicate is exact circle vs square, and touching is legal ([21](21-collision-unit-vs-height1-cell.md)).
- Two Blocking cells meeting only at a corner (a diagonal seam) are never passable. The pathfinder must not route a diagonal step through one.
- `collisionRadius ≤ 500`. A unit with `r` near 500 fits a 1-wide corridor only at near-perfect alignment. Decide whether paths require a clearance, e.g. disallow 1-wide gaps above some radius.
- `MoveIntent.fitRadius` affects arrival only, not routing.

## Inherited from 22

- Behaviours see only explored terrain ([22](22-behavior-interface.md)). **Open:** does the pathfinder route on full terrain, or on the faction's explored terrain? A perfect route through unexplored terrain leaks the map. Routing on explored terrain only would add [26](26-fog-state-representation.md) as a blocker.

## Inherited from 26

- Each faction's explored terrain is its **Terrain memory**, which can go stale. The accessor is `cellAt(cell): CellData | null`: null = in-bounds and unexplored, off-map = the Blocking sentinel. Bounds are public ([26](26-fog-state-representation.md)).
- 22's open question stays open here: route on live terrain or on Terrain memory, and if on memory, how to cost null (unexplored) cells.

## Answer

**Routing terrain: the faction's Terrain memory** ([ADR 0014](../docs/adr/0014-pathfinder-routes-on-terrain-memory.md)). The pathfinder never reads the live Grid. `path` is an own-unit field, and own units show every field in the Faction view ([37](37-faction-view-observer-view.md)), so a path over live terrain would leak unexplored layout ([ADR 0011](../docs/adr/0011-players-receive-only-faction-view.md)). This resolves the open question inherited from 22 and 26.
- Known Blocking cells (and off-map) are impassable. Known walkable cells cost normally.
- Unexplored (`null`) cells are **passable, at the PathStyle's `fogCost`**. Units prefer known territory but can still head into fog.
- Stale memory is accepted. Cells are rarely re-blocked, and unblocking (e.g. digging) is the common change.
- `Unreachable` means unreachable as far as the faction knows.

**Graph and cost.** Grid A* over cells, 8-connected.
- A diagonal step is allowed only if **both** orthogonal neighbours are walkable. The centre-to-centre diagonal passes through the shared corner, so any `r ≥ 1` would collide. This subsumes 21's diagonal-seam rule.
- The cost of a step into cell `c`, with `b = 1000` (orthogonal) or `1414` (diagonal):
  `floor(b · m(c) / 1000) + dangerCost · danger(c) + crowdCost · crowd(c)`
  - `m(c)` = `fogCost` if `c` is unexplored, else `1000`.
  - `danger(c)` = the number of **hostile** units in the Faction view whose Cell lies in the disc `di² + dj² ≤ R²` around `c`, with `R = dangerRadius(unit, faction)`. Hostile = units of other player factions. For a Neutral unit, every player faction's unit. Neutral units are never hostile ([23](23-faction-ownership-model.md)).
  - `crowd(c)` = the number of units in the Faction view (own included, moving or not, the pathing unit excluded) whose Cell lies in the 3×3 block around `c`.
  - Danger and crowd are sampled once, at the Pathing phase (below). Enemy or crowd movement is **not** a re-path trigger. A Behaviour that wants to react issues a new intent.
  - Both fields can be built once per faction per Pathing phase and shared by all its queries.
- `dangerRadius(unit, faction)` is an engine function that, for now, returns `sightRange(unit, faction)` ([25](25-fog-visibility-computation.md)). It exists so a later change (e.g. hostile weapon ranges, from the Effect catalogue) has one place to land. _([49](49-effect-catalogue-combat.md) added no engine weapon range, so it stays at `sightRange`.)_ The enemy's own `sightRange` was rejected: it depends on the enemy's Tech state, so it would leak it.

**PathStyle is an integer gradient, not an enum** (amends [19](19-movement-model.md)). `PathStyle = { fogCost, dangerCost, crowdCost }`, all integers, computed by the unit's Behaviour per MoveIntent from several factors (health, UnitState, Doctrine…). For now each UnitType has its own preset values. Attribute-driven values are [42](42-behaviour-attributes.md).
- `fogCost ≥ 1`, a per-mille multiplier. Below `1000` is allowed: a scout may *prefer* fog.
- `dangerCost ≥ 0`, `crowdCost ≥ 0`. A crowd cost of about half a cell (≈ 500) means a route 1–2 cells longer that brushes a few units fewer wins.
- A violation is a malformed `BehaviourResult` and throws ([22](22-behavior-interface.md), contract suite T33.2).

**Path contract, not algorithm** (the same style as [20](20-collision-unit-vs-unit.md)'s broad phase and [25](25-fog-visibility-computation.md)'s line of sight).
1. The pre-pull cell route has **minimum cost** under the cost model above. A brute-force Dijkstra is the oracle, and tests compare costs, not cells.
2. The implementation is deterministic: integer-only, no hash-order iteration. The tie-break among equal-cost routes is up to the implementation. Replays are build-locked ([31](31-headless-cli-harness.md)).
3. The heuristic must be consistent, e.g. octile distance on the cheapest possible per-step costs (`floor(b · min(1000, fogCost) / 1000)`, with danger and crowd taken as 0).
4. **Termination:** each cell is expanded at most once, so a query expands at most `width × depth` cells. The implementation asserts this, and a violation throws (it's a bug). There is no expansion cap: Unreachable keeps its honest meaning.

**String-pulling.** `path` is the route reduced to turning points. Starting from the unit's cell, greedily keep the **farthest** later route cell whose straight segment from the current kept point is clear. Its final waypoint is the target.
- **Sweep-clear** = a circle of the unit's own `collisionRadius` moved along the segment touches no **known** Blocking cell in Terrain memory, using 21's circle-vs-square predicate (strict, touching is legal). Unexplored cells count as clear. Exact integer/rational math, no floats.
- There is no extra wall margin. A curve that clips a wall is caught by step rejection ([19](19-movement-model.md)) and by the waypoint advance rule below.

**Waypoint advance** (amends [19](19-movement-model.md)). An intermediate waypoint is passed when the sweep from the unit's **current position** to the waypoint after it is clear, not when `cellOf(position)` enters it. The unit keeps aiming at a corner's centre until it actually has room to turn. Without this, a wide unit cutting the inner corner of a 1-wide L-corridor is rejected forever. The final waypoint is unchanged: arrival is 19's rule.

**Size cap and alignment** (amends [21](21-collision-unit-vs-height1-cell.md)).
- `1 ≤ collisionRadius ≤ MAX_RADIUS`, `MAX_RADIUS = 450` (90% of a cell's width). Mostly visual, and it leaves slack in 1-wide gaps.
- To pass a 1-wide gap or corner, the advance rule makes a unit align within `500 − r` of the axis. It closes in by creeping, and its residual error is under one `accel` step. If `accel` is larger than the slack, it hunts forever and ends Unreachable.
- **Load assert, per UnitType:** `alignOk(radius, weight)` ⇔ `accel · ALIGN_SAFETY ≤ 500 − collisionRadius`, with `accel = max(1, ACCEL_K / weight)` ([19](19-movement-model.md)). `ALIGN_SAFETY` is a tunable engine constant `> 1` (the margin). It's written as a pure predicate so a later tech ticket can evaluate it per Tech state.
- Consequence: **giants must be heavy**. A heavy giant is slow in tight spots, by design.
- Only breaking conditions are checked. Ratios like "small units can't be too heavy" are game design, not engine rules.

**Unreachable and overcrowding.**
- **Known-Blocking target:** Unreachable immediately, with no nearest-walkable fallback. Choosing a substitute is the Behaviour's job. A target in fog is optimistic and resolves later through the terrain trigger.
- **Stuck re-path** ([19](19-movement-model.md)): for that one query, a cell also blocks if it holds the centre of a **stationary** (`speed = 0`) other unit in the Faction view. Moving units are ignored. The unit's own cell is exempt. These obstacles aren't remembered in `path`.
- **Overcrowded** = a stuck re-path whose target cell is blocked by that rule → Unreachable. A squad heading for one cell fills it until a unit stalls at its edge.
- Stationary units block routes, full stop. A "make way" behaviour is not yet specified (map.md). _(Resolved by [50](50-make-way-behaviour.md): make way is an optional Behaviour pattern, and the engine is unchanged.)_

**Re-path triggers.** A new Unit field `repathPending: boolean` (engine-written, spawns `false`, amends [18](18-unit-individual-value-schema.md)/[19](19-movement-model.md)) is set by:
- **commit**, when the returned MoveIntent differs from the current one (target or any PathStyle field). An omitted intent is unchanged. Avoiding churn (e.g. by bucketing a gradient) is the Behaviour's job. The contract suite checks it.
- **Movement**, when `blockedTicks` reaches `BLOCKED_REPATH_TICKS` (stuck).
- **Terrain memory refresh**, when a cell within `REPATH_RADIUS` cells (tunable) of the unit's remaining path changes: unexplored→Blocking, walkable→Blocking or Blocking→walkable. The remaining path is the polyline from the unit's position through its waypoints. **Unexplored→walkable doesn't count**: the path only got cheaper, and missing a better fog route is accepted. There's no probabilistic throttle.
- **Conversion**, because the unit now routes on another faction's Terrain memory.

**Pathing phase** (amends the tick order of [22](22-behavior-interface.md) / [30](30-sim-render-module-boundary.md)): **Inputs → Recruitment → Behaviours → commit → Effects → Pathing → Movement → Deaths → Terrain memory refresh.** Pathing paths every unit with `repathPending`, in ascending `UnitId`, then clears the flag and resets `blockedTicks`. A unit with no intent just has the flag cleared. Stuck and terrain re-paths lag one tick, which is accepted. The gain is one site, one consistent snapshot, and room for shared searches later.

## Testing Decisions

Moved to [33](33-testing-strategy-scope.md#catalogue) as `T34.*`.

## Out of Scope

- Tech-modified `weight` or radius (map.md, not yet specified): growth into overlap ([ADR 0009](../docs/adr/0009-units-never-overlap.md)), and the `MAX_STEP`, alignment and size bounds over every Tech state.
- Behaviour attributes that drive PathStyle: [42](42-behaviour-attributes.md).
- A "make way" behaviour for blocking units (map.md). _(Resolved by [50](50-make-way-behaviour.md).)_
- Values of `ALIGN_SAFETY`, `REPATH_RADIUS`, `BLOCKED_REPATH_TICKS` and the per-type PathStyle presets: tuning.
- Performance work (caching reachability, shared searches): only once profiling asks for it.
- Group movement and formations ([19](19-movement-model.md)).

## Amended by 42

[42](42-behaviour-attributes.md), [ADR 0016](../docs/adr/0016-traits-common-unit-field.md): the per-type PathStyle presets become base values that the Behaviour combines with the unit's `traits` (`courage` → `fogCost` and `dangerCost`, `sociability` → `crowdCost`), Doctrine and situation, in its own integer math. Raising courage never raises `fogCost` or `dangerCost`, and raising sociability never raises `crowdCost` (T42.7).
