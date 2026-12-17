# Testing strategy & scope

Type: grilling
Status: resolved

## Question

Define what "fully unit tested" means for this spec at each level: per-class unit tests (e.g. a single Behavior, the collision algorithm), system/integration tests (e.g. a full tick of the sim with multiple units), and the test framework/tooling choice for a TypeScript + headless-Babylon.js project.

## Decided (2026-11-30, user)

1. **Central catalogue.** Every test case in the spec lives here. Other tickets' `## Testing Decisions` sections only point here.
2. **Five layers:** Unit, Scenario, Property, Harness, Renderer.
3. **Tooling:** Vitest 4, in one config split into projects, with Browser Mode (Playwright, Chromium) for the GPU checks and fast-check for properties.
4. **Done bar:** every catalogue entry has a passing test that names its ID, and SimCore has 100% line and branch coverage.
5. **IDs:** `T<ticket>.<n>`, never renumbered or reused. A superseded entry is deleted, with no tombstone.
6. **Principles:** five rules that every layer obeys. They replace the style notes that were repeated across tickets.
7. **The UnitType registry is injected** into `createMatch` ([ADR 0013](../docs/adr/0013-unittype-registry-injected.md)). This amends [17](17-unittype-config-schema.md) and [31](31-headless-cli-harness.md).
8. **Harness fixtures** come from a test-only CLI entry. No test code ships, and there is no registry flag.
9. **Cross-environment determinism:** one test checks Node against a Chromium Worker. There are no cross-build goldens.
10. **GPU checks** sample pixels and assert relations. There are no screenshot goldens.
11. **Single-Behaviour tests** take their view from the real view-construction function, fed a fixture world.
12. **A Behaviour contract suite** runs over every UnitType in the game registry.
13. **One `npm test`** runs everything on every push, with no tiers.
14. ADR only for item 7.

## Answer

The question's "headless-Babylon.js" is out of date. SimCore has no Babylon dependency ([02](02-sim-render-split.md), [12](12-research-babylonjs-camera-headless.md)), so Babylon appears only in Renderer tests, and those run in a real browser, not NullEngine.

### Layers

1. **Unit.** One pure function or class on its own: Cell derivation, the collision predicates, Line of sight, view construction, one `Behaviour.update`. No Match.
2. **Scenario.** `createMatch` on a tiny fixture level with fixture UnitTypes, stepped N ticks, asserting on the Observer view or a Faction view. This covers tick order, Recruitment, Effects, multi-unit movement and in-process determinism.
3. **Property.** Seeded random scenes. A fast path must equal its brute-force oracle, and invariants must hold on every tick.
4. **Harness.** The `run`, `replay` and `batch` programs ([31](31-headless-cli-harness.md), [32](32-batch-execution-training.md)). Anything about exit codes, signals, files or child processes spawns the test CLI entry as a real process.
5. **Renderer.** *Node:* pure Renderer logic such as camera math, Facing arithmetic, the colour table and tweens. *Chromium:* anything that needs a real WebGL2 context (SwiftShader), such as shader compilation, draw calls and pixels.

Placement rule: an entry goes in the lowest layer that can express it. Spawning a process puts it in Harness. Stepping a Match in-process puts it in Scenario.

### Tooling

- **Vitest 4**, in one config split into projects: `unit`, `scenario`, `property`, `harness` and `renderer-node` run in Node, and `renderer-browser` runs in Browser Mode ([stable since 4.0](https://vitest.dev/guide/browser/)) through `@vitest/browser-playwright`, Chromium only.
- **fast-check** through `@fast-check/vitest` (`test.prop`). A failure prints its seed, and passing that seed back replays the run.
- Harness tests run the built test CLI entry with `child_process`.

### Done bar ("fully unit tested")

- Every catalogue entry below has at least one passing test whose name contains its ID (e.g. `T22.3 recruitment: decline moves on`).
- SimCore has **100% line and branch coverage**, enforced in CI by Vitest's v8 coverage thresholds. Any exclusion is an inline `/* v8 ignore */` comment with a reason.
- The Renderer has no coverage gate: GPU and input code would make the number noise.

### Principles

1. SimCore assertions use exact integers. No float comparisons, since SimCore never stores floats ([13](13-coordinate-system.md)).
2. A test never asserts the literal value of a tunable constant (zoom bounds, `ROTATE_DURATION_MS`, `MAX_STEP`…) or samples of an easing curve. Tests read the constant.
3. Test our contract, not Babylon's or Vitest's internals.
4. Where a brute-force predicate is the spec (broad phase [20](20-collision-unit-vs-unit.md), Line of sight [25](25-fog-visibility-computation.md)), it is the test oracle.
5. Every random input is seeded, and a failing test prints its seed.

### Fixtures

- **Fixture UnitType registry.** It holds test-only types (an inert blocker, a scripted mover, and types with configurable radius, weight and sight). Tests pass it to `createMatch(registry, level, config, seed)` ([ADR 0013](../docs/adr/0013-unittype-registry-injected.md)), so test ids never appear in the game's `UnitTypeId` enum.
- **World builder.** A world is described as plain sim-state data: grid rows as strings (`'..#.'`), units, factions. Single-Behaviour tests feed it to the engine's real view-construction function and then call `behaviour.update`. That makes every view valid by construction, with no hand-written view literals.
- **Test CLI entry.** The CLI's main is `runCli(argv, registries)`. The shipped bin passes the game registries. `test/fixtures/cli.ts` passes the fixture registries: the fixture UnitTypes, AIs that throw, reject, hang, resolve out of order or crash natively, and test Recorders. Harness tests spawn this entry.

### Run policy

One `npm test` runs every project and the coverage gate, locally and in CI on every push. fast-check uses its default 100 runs. No tiers, nightly or soak profile until the suite is slow enough to hurt.

### How tickets add tests

A ticket resolved later adds its test cases here as `T<its number>.<n>`, under the right layer, and its own `## Testing Decisions` holds only the pointer. When a ticket amends another, it edits or deletes the affected entries here.

### Dropped or merged while moving

- [20](20-collision-unit-vs-unit.md)'s three separating-rule tests: deleted, because the rule was removed by [21](21-collision-unit-vs-height1-cell.md) ([ADR 0009](../docs/adr/0009-units-never-overlap.md)).
- [20](20-collision-unit-vs-unit.md)'s `MAX_STEP ≥ 4·min(collisionRadius)` load check: replaced by T21.6. Its `collisionRadius < 1` check is also in T21.6.
- [27](27-fill-rendering-technique.md)'s "conversion blends over `CONVERSION_TWEEN_MS`, per instance": merged into T24.6.
- [37](37-faction-view-observer-view.md)'s amendment tests: `maxHealth` merged into T29.3, `deaths` merged into T30.5.
- Style notes from [13](13-coordinate-system.md), [14](14-grid-cell-data-structure.md), [15](15-camera-projection-framing.md), [16](16-camera-qe-rotation.md), [19](19-movement-model.md), [20](20-collision-unit-vs-unit.md) and [21](21-collision-unit-vs-height1-cell.md) ("exact integers only", "don't assert tunable values", "not Babylon internals"): moved into Principles. [13](13-coordinate-system.md)'s "prior art" note: dropped.

## Catalogue

### 1. Unit

**Coordinates ([13](13-coordinate-system.md))**
- T13.1 World→Cell derivation is right at every boundary: sub-unit `999` → cell `0`, `1000` → cell `1`, and floors toward −∞ for negatives: `−1` → `−1`, `−1000` → `−1`, `−1001` → `−2`.
- T13.2 Converting a fixed-point Position to a Renderer float and back loses nothing at the 1/1000 resolution.
- T13.3 `cellOf(W·1000)` is Cell `W`, which `Grid.cellAt` reads as the off-map sentinel.
- T13.4 `centerOf(i, j)` = `(1000i + 500, 1000j + 500)`, and `cellOf(centerOf(c)) = c`.
- T13.5 Float→sub-unit rounding is half away from zero on the scaled value: `−0.5` → `−1`, `0.5` → `1`, `2.5` → `3`. Test the scaled value, since `0.0005·1000` isn't exact in binary.
- T13.6 The world builder reads string `k` as X = `k` and character `m` as Z = `m`: `['..#.', '....']` puts the only Blocking cell at Cell `(0, 2)`.
- T13.7 The level loader throws on `width` or `depth` of `0` or `4097`, and accepts `4096`.
- T13.8 `position` and `cell` throw on a component of `1500.5`, `NaN`, `Infinity` or `2^53`, and accept negatives (`−1`) and off-map values.

**Grid ([14](14-grid-cell-data-structure.md))**
- T14.1 A valid JSON level loads with exactly the declared `width`/`depth`, and `cellAt` returns the right `height` at known interior cells.
- T14.2 `cellAt` at `i = 0`, `i = width − 1` (and likewise for `j`) returns the edge cell's data, and one step beyond in each direction returns `height = 1`. The test asserts the height only, not the sentinel's object identity.
- T14.3 Each malformation throws at load and is never coerced: a ragged row, a row or column count that doesn't match the declared size, a negative height, a non-integer height, a missing field. One test per case.
- T46.1 Each starting-unit malformation throws at load: an unknown field, a unit `factionId` above `playerFactions`, a `startingState` entry outside `0..playerFactions`, two `startingState` entries for one faction. One test per case.
- T46.2 A Match config that binds fewer or more player factions than `1..playerFactions`, or other ids, is a load error.

**Movement ([19](19-movement-model.md))**
- T19.1 Weight formulas hold their floors at `weight = 1` and at a huge weight.
- T19.2 At speed 1 and every Heading, a step moves at least 1 sub-unit, and mirrored Headings give mirrored displacements.

**Collision ([20](20-collision-unit-vs-unit.md), [21](21-collision-unit-vs-height1-cell.md))**
- T20.1 Unit-vs-unit predicate boundary: `dist² = (rA+rB)²` is legal, and `(rA+rB)² − 1` collides.
- T20.2 Level load throws on overlapping placements.
- T20.3 Load fails when `PROBE_STEP > MAX_STEP`.
- T21.1 Unit-vs-cell predicate boundary at a face: `dist² = r²` is legal, and `r² − 1` collides.
- T21.2 The same boundary on a diagonal approach to a corner.
- T21.3 Off-map: a unit at the map edge is blocked exactly as at an interior wall.
- T21.6 Load fails when `collisionRadius < 1` or `> MAX_RADIUS` (450, amended by [34](34-pathfinding.md)), when `MAX_STEP + 1 ≥ 2·min(collisionRadius)`, or when a placement penetrates a Blocking cell.

**Behaviour and view ([22](22-behavior-interface.md), [29](29-mesh-submesh-customization.md), [30](30-sim-render-module-boundary.md), [37](37-faction-view-observer-view.md))**
- T22.2 A Behaviour's inputs are unchanged after `update` (deep-frozen in tests).
- T22.6 Keyed RNG: adding an unrelated unit leaves every other unit's rolls unchanged.
- T22.8 A fogged enemy is absent from the view, and a visible enemy has no `state` or `moveIntent`.
- T29.3 A visible other-faction unit carries `maxHealth` equal to its `UnitType.maxHealth(owner faction)`, and no other faction's Tech state is in the view.
- T30.1 Inserting a unit whose `UnitId` isn't greater than the last inserted id throws.
- T30.7 A view survives a structured-clone round trip unchanged.
- T37.1 A Faction view contains none of another faction's Flags.
- T37.2 Other-faction units in a Faction view carry no `flagAssignment`, `state`, `traits`, `moveIntent`, `path` or `moveOutcome`.
- T37.3 An own Flag in the Faction view shows its kind, its volume and an assigned count equal to the number of own units assigned to it. It shows no quota.
- T37.5 The Observer view contains every faction's Flags. Binding it to a Player in match config is rejected.
- T58.1 A `moveIntent` whose `useMaxSpeed` is present and not a boolean is a malformed result and throws ([58](58-roam-when-idle.md)).

**Fog ([25](25-fog-visibility-computation.md), [26](26-fog-state-representation.md))**
- T25.1 A `sightRange` that returns a negative, fractional or NaN value throws. Range `0` gives exactly the origin cell.
- T25.2 On an open Grid the visible set for range `R` is `{ (di, dj) : di² + dj² ≤ R² }` around the origin cell, and `R = 1` gives exactly 5 cells.
- T25.3 A Blocking cell in range is visible, and the cell directly behind it on the same row is not.
- T25.4 Two Blocking cells that touch only at a corner block a diagonal ray through that corner.
- T25.5 A ray that grazes a single Blocking cell's corner is blocked.
- T25.6 Units never block sight: adding units changes no visible set.
- T25.7 An enemy unit is visible iff the Cell holding its Position is in the visible set.
- T25.8 Two observers in the same cell with the same range give identical sets, whatever their sub-unit Positions or Headings.
- T26.4 `cellAt` of an in-bounds unexplored cell returns null, and off-map returns the Blocking sentinel for every faction.

**Pathfinding ([34](34-pathfinding.md))**
- T34.1 Step cost: a known walkable cell costs `b`, an unexplored cell costs `floor(b · fogCost / 1000)`, and a known Blocking or off-map cell is impassable.
- T34.2 A diagonal step is refused when either orthogonal neighbour is Blocking (a diagonal seam included), and allowed when both are walkable.
- T34.3 Sweep boundary: a segment whose closest approach to a known Blocking cell is exactly `r` is clear, and `r − 1` isn't. Unexplored cells are always clear.
- T34.4 Load fails when a UnitType breaks `accel · ALIGN_SAFETY ≤ 500 − collisionRadius`, and passes exactly at the bound. The game registry loads.
- T34.5 A PathStyle with `fogCost < 1`, `dangerCost < 0` or `crowdCost < 0` throws.
- T34.6 `danger(c)` counts only hostile units in the Faction view within the `dangerRadius` disc (= `sightRange`): fogged enemies and Neutral units don't count, and for a Neutral pathing unit every visible player unit counts.
- T34.7 `crowd(c)` counts own and visible other units in the 3×3 block, moving or not, and never the pathing unit.

**Registry ([ADR 0013](../docs/adr/0013-unittype-registry-injected.md))**
- T33.3 `createMatch` throws when the level places a `UnitTypeId` that the passed registry doesn't contain.

**Traits ([42](42-behaviour-attributes.md))**
- T42.1 The trait roll with fixed draws gives `min + floor((max − min) · (d1 + d2 + d3) / 3000)`: all-zero draws give `min`, all-1000 draws give `max`, and `min = max` always gives that value.
- T42.2 Registry load throws for a UnitType whose `traitRanges` misses a catalogue trait, has `min > max`, or leaves `0–1000`. One test per case.
- T42.3 A Spawn Effect whose `traits` misses a trait, holds a non-integer, or leaves `0–1000` is a malformed result and throws.

**The Crown ([59](59-crown-prototype.md))**
- T59.1 With a crown type in the registry, a Level in which a player faction places no crown or two, or Neutral places one, is a load error. One test per case. With no crown type in the registry, a Level needs no crown.
- T59.2 A crown's Behaviour result holding a `moveIntent` (`null` included), `convertToNeutral` or `morph` is malformed and throws. So is a Spawn Effect of a crown type, from any unit. One test per case.

### 2. Scenario

**Movement ([19](19-movement-model.md))**
- T19.3 For each sample weight and speed, a unit with a target directly behind or beside it reaches `Arrived` within a bounded tick count (no orbiting).
- T19.4 A blocked step leaves the position unchanged, sets speed to 0, increments `blockedTicks`, and still applies the turn.
- T19.5 When two units contest a gap in one tick, the lower `UnitId` wins, reproducibly.
- T19.6 Lifecycle: Arrived, Unreachable, stuck → re-path → Unreachable, cancel → coast to a stop, and a new intent resets `moveOutcome`.
- T58.2 Roam speed ([58](58-roam-when-idle.md)): a unit whose intent has `useMaxSpeed: false` never exceeds `min(ROAM_SPEED, MaxSpeed, MAX_STEP)`, also for a type whose `MaxSpeed` is below `ROAM_SPEED`. Without the field, or with `true`, the cap stays `min(MaxSpeed, MAX_STEP)`.
- T58.3 Changing only `useMaxSpeed` on a held intent doesn't re-path, and the new cap applies from that Tick ([58](58-roam-when-idle.md)).

**Collision ([20](20-collision-unit-vs-unit.md), [21](21-collision-unit-vs-height1-cell.md))**
- T20.4 Every faction pair collides, same faction included.
- T20.5 A unit with `maxSpeed > MAX_STEP` steps at most `MAX_STEP`.
- T20.6 No tunnelling: a smallest-radius pair moving head-on at `MAX_STEP` never ends a tick past each other.
- T20.7 A unit at `health = 0` blocks a mover in the same tick and is gone the next.
- T20.8 Sequential visibility: when unit 1 moves into a gap, unit 2's step into the same space is rejected in that same tick.
- T21.4 At `MAX_STEP` with the smallest radius, no Heading ever crosses a diagonal seam.
- T21.5 At `MAX_STEP` with the smallest radius, a head-on unit never crosses a one-cell wall.
- T21.7 With `fitRadius` set, `Arrived` is withheld until the fit holds.
- T21.8 A unit with `r = MAX_RADIUS` in a cell whose 8 neighbours all block, with `fitRadius` set, converges to the exact cell centre and arrives within a bounded tick count.

**Pathfinding ([34](34-pathfinding.md))**
- T34.8 Routing uses Terrain memory: a corridor that is open live but remembered as Blocking is not used, and an unexplored live wall is routed through, then re-pathed once seen.
- T34.9 A known-Blocking target gives `Unreachable` in that tick's Pathing phase and clears the intent.
- T34.10 With a fog shortcut and a longer known route, a high `fogCost` takes the known route and `fogCost = 1000` takes the shortcut.
- T34.11 Of two equally long routes, `crowdCost > 0` picks the one that brushes fewer units, and `dangerCost > 0` the one farther from visible hostiles.
- T34.12 Terrain trigger: Blocking→walkable within `REPATH_RADIUS` of the remaining path re-paths the next tick, the same change outside it doesn't, and unexplored→walkable never does.
- T34.13 Re-issuing an identical intent doesn't re-path. Changing the target or any PathStyle field does.
- T34.14 A stationary unit in the only 1-wide corridor makes a stuck unit behind it `Unreachable`. A moving unit there is no obstacle.
- T34.15 Overcrowded target: units fill the target cell until one stalls at its edge, and that one ends `Unreachable` while the rest end `Arrived`.
- T34.16 A `MAX_RADIUS` type at the alignment bound traverses a 1-wide L-corridor and reaches `Arrived` within a bounded tick count.
- T34.17 Pathing clears `repathPending` and resets `blockedTicks`. A Conversion sets `repathPending`.

**Behaviours, Flags, Effects ([22](22-behavior-interface.md), [44](44-flag-look-prototype.md))**
- T22.1 Snapshot isolation: the same scene with its UnitIds permuted gives the same Behaviour results.
- T22.3 Recruitment adds at most one recruit per flag per tick. A decline moves on to the next candidate, unassigned units are asked before assigned ones, and an over-quota flag recruits nobody.
- T22.4 `leaveFlag` clears the assignment at commit.
- T22.5 When a Flag dies (its anchor dies or changes faction), all its assignees are cleared. A morph keeps the flag, its anchor and its assignees, since the `UnitId` is unchanged.
- T22.7 Effects: an Effect whose target is gone is dropped, damage adds up, and when two spawns contest the same space the lower emitter id wins.
- T44.1 Placing a non-Guard Flag on a `UnitId`, or a Guard Flag on another faction's unit, is dropped in the Inputs phase.
- T44.2 Placing a Flag on an anchor the faction already flags kills the old Flag, clears its assignees and adds a new Flag with a fresh `FlagId`. Another faction's Flag on the same Cell is untouched.
- T44.3 `completeFlag` at commit kills the unit's assigned Flag and clears all its assignees. Two assignees completing in one tick kill it once. An unassigned unit's `completeFlag` changes nothing.
- T44.4 Behaviour contract, every kind, while no visible non-Neutral unit is within `CHASE_RANGE` of the unit ([56](56-engage-visible-enemies.md)): a unit serving a Flag moves toward its anchor until Arrived or Unreachable. After that, every move target lies within `FLAG_ROAM_RANGE` (4 cells) of the anchor, and targets keep changing. An Explore assignee completes its Flag instead.
- T58.7 Nobody stands for long ([58](58-roam-when-idle.md)): in the demo Match, seed 1, every Neutral unit and every Pyramid alive at Tick 300 has changed Position by then.

**Factions ([23](23-faction-ownership-model.md), [24](24-faction-color-config.md))**
- T23.1 A hostile Effect from a Neutral emitter is dropped, including one emitted in the same tick its unit converts.
- T49.1 A heal adds its amount, clamped to `MaxHealth`.
- T49.2 Damage to 0 from a lower emitter id, then a heal from a higher one, in the same tick: the unit survives Deaths. In the reverse order it dies.
- T49.3 Damage or heal to a `UnitId` that died in an earlier tick is dropped and changes nothing. One aimed at an id above the highest assigned, or with an `amount` that isn't an integer ≥ 1, throws.
- T49.4 A Neutral emitter's heal, Spawn and terrain Effects apply. Only its damage is dropped (T23.1).
- T49.5 Movement never changes `health`, including a step rejected against a hostile unit.
- T23.2 A to-Neutral Conversion at commit clamps health to Neutral's max, clears `flagAssignment` and kills any flags anchored to the unit. The `UnitId` is unchanged.
- T23.3 Placing a Flag for Neutral is rejected.
- T23.4 Neutral's explored state covers the full Grid at tick 0, while other factions' units stay fog-filtered for it.
- T23.5 A tech change that lowers `maxHealth` clamps that faction's units, and only theirs.
- T23.6 FactionIds and FlagIds are never reused.
- T24.2 A Match whose config has no colours loads and runs.

**Fog ([25](25-fog-visibility-computation.md), [26](26-fog-state-representation.md))**
- T25.10 Changing a cell's `height` between ticks changes the next tick's visible set. Nothing is cached across ticks.
- T25.11 The visible set doesn't appear in saved or replayed sim state.
- T26.2 A cell whose `height` changes out of sight keeps its old entry until it is visible again, then updates at that tick's end refresh.
- T26.3 Neutral's memory equals the full Grid at tick 0, and after an unseen change it holds the old data.
- T26.5 A unit spawned in the Effects phase contributes to that tick's refresh. A unit removed in Deaths doesn't.
- T26.6 A faction that loses all its units keeps its Terrain memory.
- T26.8 Terrain memory appears in saved sim state, and a replay from seed and inputs reproduces it exactly.

**Tick, inputs, views ([30](30-sim-render-module-boundary.md))**
- T48.1 A terrain Effect setting a visible cell to 1 makes it Blocking in the Grid that tick and in the emitter's Terrain memory at the end-of-tick refresh. Setting it to 0 makes it walkable.
- T48.2 A raise is refused, with nothing changed, when any unit's circle penetrates the cell (any faction, also at health 0). It succeeds when a unit only touches the cell.
- T48.3 A raise is refused when a Spawn earlier in the same Effects phase penetrates the cell.
- T48.4 Two terrain Effects on one cell in one tick: the later one in (emitter id, index) order wins.
- T48.5 A terrain Effect with a height other than 0 or 1, or an off-map cell, throws as a malformed result.
- T46.3 The k-th entry of a level's `units` gets `UnitId` k, its type's `initialState()`, full health, and heading `0` when none is given.
- T46.4 With a fixture registry whose `maxHealth` reads Tech state, a unit placed for a faction with a raised starting Tech starts at the raised `maxHealth`. The same holds for faction `0`.
- T46.5 A level with `playerFactions: 0` loads with a config that binds no factions and steps.
- T30.2 Iterating the unit container yields ascending `UnitId` across spawns, morphs, Conversions and Deaths. A morph doesn't reinsert.
- T30.3 An input posted during tick N is applied in tick N+1's Inputs phase, and its stamp is N+1.
- T30.4 In the browser loop, an invalid input is dropped in the Inputs phase and changes nothing. Headless aborts instead (T31.8).
- T30.5 A Faction view's `deaths` lists a unit killed in a cell that is in the faction's end-of-tick Visible set, and leaves out one killed outside it.
- T30.8 Replaying the seed, the level and the stamped inputs reproduces the Observer view of every tick.
- T35.1 A morph keeps `UnitId`, `factionId`, `position`, `heading`, `flagAssignment`, `moveIntent`, `traits` and any Flag anchored to the unit, sets `typeId`, and replaces `state` with the new type's `initialState()` plus the copied shared fields (T42.4).
- T35.2 A morph clamps `health` to the new `maxHealth(faction)` and never raises it. It clamps `speed` to the new `maxSpeed` and sets `repathPending`, and the path re-planned in that tick's Pathing uses the new `collisionRadius`.
- T35.3 A morph blocked by a unit is refused: the unit is unchanged. It succeeds on the first tick the Behaviour requests it after the space clears.
- T35.4 A morph blocked only by a wall succeeds after the unit arrives at its own cell centre via a `fitRadius` intent.
- T35.5 A spawn and a morph contesting the same space: the lower emitter id wins, and the other is refused.
- T35.6 A refused Spawn Effect leaves the Match state unchanged (state hash equal to the same tick without the Effect).
- T35.7 A Spawn Effect creates a unit of the emitter's faction at the exact position, with a fresh highest `UnitId`, full health, `initialState()`, rolled `traits` (or exactly the handed-over ones), no `moveIntent` and no `flagAssignment`.
- T35.8 A unit at health 0 that morphs is still removed at Deaths.
- T35.9 A Conversion and a morph in the same tick: health is clamped against the new faction's `maxHealth` for the new type.
- T42.4 A morph between two fixture types sharing one top-level `UnitState` field copies that field's value. Every other field comes from the new type's `initialState()`. `traits` are unchanged, including a trait outside the new type's `traitRanges`.
- T42.5 A Conversion leaves `traits` unchanged.
- T42.6 Level-placed units get rolled traits within their type's ranges. The same seed gives the same traits, and adding another unit's draws (a different `UnitId`) doesn't change them.

**The Crown ([59](59-crown-prototype.md))**
- T59.3 A `moveCrown` input is invalid unless its faction has a living crown and its target is an on-map Cell that faction has explored. One test per case.
- T59.4 A valid `moveCrown` sets the crown's `moveIntent` to its target with `CROWN_PATH_STYLE` at full speed, and empties `moveOutcome`. The crown then arrives in that Cell. A later `moveCrown` replaces the intent. Without one, a crown with no enemy in reach keeps its Position for 300 Ticks.
- T59.5 Recruitment never asks a crown: a Flag under its Quota whose only unassigned own unit is a crown recruits nobody, and the crown's `considerFlag` is never called.
- T59.6 In the Tick a crown dies, its faction's Flags all die in the Deaths phase, releasing their units, and every other unit of that faction keeps its faction. From the next Tick, every input of that faction is invalid.
- T59.7 The end: with crowns in play, `outcome` is `null` in every view until the Tick a crown's death leaves one faction with a living crown. Then every view's `outcome` names that faction as the winner. When the last crowns die in the same Tick, it is a draw (`winner: null`). Once `outcome` is set, `step` throws. With no crown type in the registry, `outcome` stays `null`.

### 3. Property

- T20.9 Broad-phase equivalence: on random scenes, the index returns the same result as brute force for every query.
- T21.9 On random scenes, no tick ever ends with a unit penetrating a Blocking cell.
- T21.10 On random scenes, no tick ever ends with an overlapping pair of units.
- T25.9 Any optimised visibility algorithm equals the brute-force predicate on random Grids and observer placements.
- T26.1 After the load refresh and after every tick, every visible cell is explored and its entry equals the live `CellData`.
- T26.7 `isVisible` agrees with 25's visible set for the same state.
- T30.6 No unit in any view has `health = 0`.
- T34.18 On random memories, PathStyles and unit placements, the pre-pull route cost equals a brute-force Dijkstra's.
- T34.19 On random maps, no query expands more than `width × depth` cells.
- T34.20 Every consecutive waypoint pair of a stored path is sweep-clear against the memory it was built on.
- T34.21 No leak: changing a faction's unexplored live cells arbitrarily never changes its units' paths.
- T34.22 No style churn: for every game UnitType, when a unit's `moveIntent` is already what its Behaviour returned, a second `update` on the same view returns that intent unchanged or omits it.
- T33.2 Behaviour contract suite. For every UnitType in the game registry, on random fixture worlds with deep-frozen inputs, `update` doesn't throw, the same input gives a deep-equal result, and the result is well-formed: `state` matches the type's UnitState shape, a `moveIntent` target is in bounds, and Effects have valid kinds. A new UnitType is covered automatically.
- T35.10 On random scenes with random morph and spawn requests, no tick ever ends with an overlapping pair or a unit penetrating a Blocking cell (brute-force oracle).
- T35.11 Tech-forced morph: for every game UnitType whose Behaviour reads a forced morph from Tech state, `update` returns `morph` whenever the given Tech state demands it.
- T42.7 Trait directions: for every game UnitType, on random fixture worlds, raising one trait (or the anchor's `charisma` for `considerFlag`) while keeping everything else equal moves each decision in its fixed direction or leaves it unchanged: `courage` (`fogCost`, `dangerCost` and `leaveFlag` don't rise), `sociability` (`crowdCost` doesn't rise, `considerFlag` doesn't turn to decline), `loyalty` (Conversion to Neutral and `leaveFlag` don't rise).
- T42.8 Doctrine directions: for every game UnitType, on random fixture worlds, moving one Doctrine parameter while keeping everything else equal moves each decision only in the direction the parameter declares, or leaves it unchanged.
- T42.9 For every pair of game UnitTypes, top-level `UnitState` fields with the same name have the same shape.
- T56.1 Engage ([56](56-engage-visible-enemies.md)): for every game UnitType but the Crown ([59](59-crown-prototype.md)), on random fixture worlds, a player unit that is not due to morph and not leaving its Flag, with a visible non-Neutral unit of another faction within `CHASE_RANGE` (10 cells), returns a `moveIntent` toward the nearest such unit's Cell, or keeps it if it already holds that intent. This holds with or without a Flag assignment, and the assignment is kept. Neutral units never count as foes, and a Neutral unit never engages.
- T56.2 Strike ([56](56-engage-visible-enemies.md)): for every game UnitType, a player unit emits one damage Effect on the nearest visible non-Neutral unit of another faction within its type's reach, every Tick. A Neutral unit never does.
- T58.4 Roam ([58](58-roam-when-idle.md)): for every game UnitType but the Crown ([59](59-crown-prototype.md)), on random fixture worlds, a unit not due to morph, not leaving its Flag, with no visible non-Neutral unit of another faction within `CHASE_RANGE`, and serving no Flag or already within `FLAG_ROAM_RANGE` of its anchor, Neutral units included: every new `moveIntent` it returns has `useMaxSpeed: false` and a target within `FLAG_ROAM_RANGE` of its centre (the anchor's Cell, or its own Cell with no Flag), on the map, not its own Cell and not known to block. A chase, an approach to the anchor and a morph fit never set `useMaxSpeed: false`.
- T58.5 Roam bias ([58](58-roam-when-idle.md)): for a fixed scene and every game UnitType but the Crown ([59](59-crown-prototype.md)), over many Ticks of draws, the mean distance of roam targets from the centre is below the mean over all candidate Cells.
- T58.6 Re-pick ([58](58-roam-when-idle.md)): for every game UnitType but the Crown ([59](59-crown-prototype.md)), a unit as in T58.4 standing at speed 0, with no intent or holding one, returns a new roam on some Ticks' draws and nothing on others, at a share near 1 in 15. Moving (speed above 0) on a held intent, it keeps that intent.

**The Crown ([59](59-crown-prototype.md))**
- T59.8 On random fixture worlds, whatever it sees, a Crown's result never holds a `moveIntent`, `leaveFlag`, `completeFlag`, `convertToNeutral`, `morph` or Spawn Effect. T56.2's strike holds for it too, with its own damage and reach.

### 4. Harness

**Run and replay ([31](31-headless-cli-harness.md))**
- T31.1 The same seed, Match config and AI code run twice give identical checkpoint hashes.
- T31.2 Replaying a Replay reproduces every checkpoint.
- T31.3 A Replay from a different build id is refused.
- T31.4 Altered state makes a replay throw at the first divergent checkpoint, naming its tick.
- T31.5 A run without `--seed` records the drawn seed, and re-running with it reproduces the run.
- T31.6 `maxTicks` stops the run at exactly that tick. A predicate stop is recorded as such.
- T31.7 An AI that throws, or whose Promise rejects, gives a partial Replay with end reason `error` and a non-zero exit.
- T31.8 An invalid input in a headless run aborts it.
- T31.9 Headless, a missing faction binding, an unknown `AiPlayerId`, a `'human'` Player or a missing `maxTicks` is a load error.
- T31.10 An AI with `decisionInterval` k is called only on multiples of k.
- T31.11 Inputs reach `step` in (factionId, index) order, whatever order the AI Promises resolve in.

**Batch ([32](32-batch-execution-training.md))**
- T32.1 The same base seed and config give identical per-game checkpoint hashes for any K.
- T32.2 Game i has seed base + i, and the manifest lists the seeds.
- T32.3 A config that sets `seed` is a batch load error, and so is an unknown `RecorderId`.
- T32.4 When one game fails, no new games start, in-flight games finish, the rest are `skipped` and the exit is non-zero.
- T32.5 A `--timeout` expiry gives `timeout`, and a child killed by a signal gives `crash`.
- T32.6 A batch killed mid-run leaves a parseable manifest.
- T32.7 A Recorder's calls during `run` and during `replay` of that run's Replay are identical.
- T32.8 A Recorder that throws fails the game with end reason `error`.

**Headless build ([29](29-mesh-submesh-customization.md))**
- T29.5 A headless run builds no `UnitTypeVisual` meshes.

**The Crown ([59](59-crown-prototype.md))**
- T59.9 With crowns in play, `run` stops at the Tick the Match ends, before `maxTicks`, with an end reason naming the winner or a draw. Its Replay replays to the same final Tick and checkpoints. A fallen faction's AI is not called after its crown's death Tick.

### 5. Renderer

**Node**
- T15.1 Given `width`, `depth`, zoom and Facing, the pan clamp gives the expected `[min, max]` for `target.x`/`target.z`, and the ortho extent gives the expected `orthoTop/Bottom` for a given cells-visible value and aspect ratio.
- T15.2 Zoom exactly at `ZOOM_MIN`/`ZOOM_MAX` clamps and never exceeds it. A pan at the exact computed bound holds and doesn't overshoot.
- T16.1 A Q/E step changes the Facing index by ±1 mod 4, including the `3→0` and `0→3` wraps, and the `alpha` delta always takes the short ±90° way.
- T16.2 Two presses within one animation window reach a target two Facings away as two chained steps: not a dropped press, and not a single 180° re-plan.
- T16.3 The rotation code never writes `beta` or `radius` for any sequence of Q/E inputs, and pan input during a rotation is a no-op until the Facing settles.
- T24.1 Renderer startup throws if a player faction has no colour in the match config.
- T24.3 Duplicate colours across player factions load without error.
- T24.4 Neutral always renders `NEUTRAL_COLOUR`, whatever the match config says.
- T24.5 The colour passed to the fill component follows the unit's current `factionId` through the table.
- T24.6 On Conversion the colour tweens over `CONVERSION_TWEEN_MS`, per instance.
- T24.7 A second Conversion mid-tween restarts the tween from the colour currently shown.
- T24.8 A newly spawned unit, or one coming out of fog, shows its current colour with no tween.
- T24.9 A Flag is drawn in its faction's colour.
- T29.2 A unit's drawn X/Z scale equals `collisionRadius / 1000`.
- T29.4 Everything the Renderer needs to draw a visible enemy comes from the Faction view alone.
- T39.1 A Hop type's `hopHeight` is `clamp(HOP_K / weight, HOP_MIN, HOP_MAX)`, and a Roll type's is `0`.
- T39.2 The hop phase advances by the interpolated distance moved divided by `HOP_STRIDE`. A unit standing still at a whole phase is at y = 0.
- T39.3 A unit that stops mid-hop finishes the hop and then rests at y = 0.
- T39.4 A morph mid-hop finishes the hop at the old height, then uses the new type's `motion` and `hopHeight`.
- T39.5 The Slosh tilt never exceeds `min(f, 1−f)`, so it is `0` at fill 0 and fill 1.
- T39.6 A Roll unit stays at y = 0 and gets no landing kick.
- T39.7 A unit drawn for the first time starts at phase 0 with its Slosh at rest.
- T41.1 A block gets a side face toward each neighbour that is explored floor, unexplored or off-map, and none toward an explored Blocking neighbour. Unexplored and off-map cells get no floor and no block.
- T41.2 Every terrain vertex X/Z is an exact integer, and no face lies between two drawn blocks.
- T41.3 Changing a cell in Terrain memory dirties exactly its own chunk, plus the neighbouring chunk(s) when the cell lies on a chunk border.
- T41.4 The fog amount `k` is `1` for an unexplored cell, `DIM` for an explored cell outside the visible mask, and `0` for a visible cell.
- T41.5 A chunk's fog texture border texels equal the edge cells of the neighbouring chunks, and `1` (unexplored) beyond the map edge.
- T41.6 Right after a tick, the drawn `k` equals the `k` shown just before it, and one fade time later it equals the newest view's value. A cell still fading when the next tick arrives continues from the shade it shows at that moment.

- T59.10 A Float unit is drawn `FLOAT_HOVER` above its Position, at rest and moving, and never hops. Its turn advances one full turn per `FLOAT_TURN_MS` of sim time, whatever its Heading, from a phase that depends only on its UnitId. It leans toward its interpolated motion by `FLOAT_LEAN × speed / MaxSpeed`.
- T59.11 A Float unit's Corpse starts rising from its hover height.

**Chromium.** Each test renders a fixed tiny scene, reads pixels at computed screen points, and asserts relations rather than exact RGB values. No screenshot goldens.
- T27.1 At fill 1 a unit shows no empty part, and at fill 0 no faction colour.
- T27.2 For every shape (ball, cube, pyramid, d20) at rest, the fill boundary is at `fill × meshHeight`: the pixel just below the projected boundary has the faction colour, and the one just above is milky.
- T27.3 Two units at rest at the same fill level have their boundary at the same relative height.
- T27.4 Each UnitType draws as two groups, the solid and the see-through, in a fixed number of draw calls whatever its unit count: one for the solid group, two for the see-through group (back faces, then front faces).
- T27.5 Changing one unit's fill or colour changes only that instance.
- T27.6 The empty part's colour doesn't depend on the faction.
- T27.7 A unit's shadow is its full silhouette at every fill level: its pixel count is the same at fill 0 and fill 1.
- T27.8 At every camera Facing, faces turned toward screen-left are lighter than faces turned toward screen-right.
- T27.9 Every unit material compiles for every shape, including the see-through group (WebGL2, SwiftShader).
- T29.1 Renderer startup throws when any `UnitTypeVisual` mesh has a vertex with `X² + Z² > 1`.
- T37.4 For the same faction and tick, the AI observation and the Renderer's input are the same Faction view.
- T33.1 Cross-environment determinism: a fixed Match config and seed run for ~1000 ticks in a Chromium Worker give the same checkpoint hashes as a Node run on the same build.
- T45.1 Game speed and pause never reach the sim: the same browser Match run at 1×, at 2× and with a pause mid-run gives the same checkpoint hashes and the same stamped inputs.
- T35.12 On a morph, the drawn scale tweens from the old to the new `collisionRadius / 1000` over `MORPH_TWEEN_MS` and hits both endpoints exactly. A second morph mid-tween restarts from the scale shown.
- T35.13 A unit drawn for the first time mid-morph (new, or out of fog) shows its current type and scale with no tween.
- T39.8 While a unit speeds up, its fill line is higher on its rear side than on its front side.
- T48.6 A cell whose memory changed tweens only if it is visible in both the previous and the current view. Otherwise it swaps at once.
- T48.7 The tweened block top hits floor level and full block height exactly at the tween's ends.
- T41.7 A unit placed at Y = −0.5 next to a void edge draws no pixels.
- T41.8 Along a lit run of block faces, pixels sampled at cell boundaries match their neighbours (no seams).
- T41.9 An explored cell outside the visible mask is darker than a visible one and lighter than the void, and an unexplored cell equals the void.
- T41.10 Every terrain material compiles (WebGL2, SwiftShader).
- T48.8 A sinking block at Y = −0.5 next to a void edge draws no pixels.
- T41.11 Seen from above, a unit standing on the floor at fill below 1 shows its fill-surface colour through its empty part, with no floor pixels (no z-fighting with its base face).
- T55.1 A Corpse shows fill 0 from its death Tick, starts rising after its own wait and is dropped after its own rise, in sim time. The wait lies in `max(0, CORPSE_WAIT_MS ± 200)` and the rise in `CORPSE_RISE_MS × (1 ± 0.2)`.
- T55.2 A Corpse's per-unit values depend only on its UnitId: the same UnitId gives the same values in every run, and over a range of UnitIds they are not all equal.
- T55.3 At rise progress k a Corpse's base is at `h + H·k²` (h its hop height at death) and it is drawn `1 + S·k²` times its mesh height, with H and S within their per-unit ranges.
- T55.4 Mid-rise a Corpse's shell shows eroded holes: it covers fewer pixels than at k = 0 at the same stretch. At its end it draws nothing.
- T55.5 Mid-rise a Corpse's shadow on the floor lies farther from its death position than at k = 0, and it is fainter. At its end there is none.

- T59.12 Selection ([59](59-crown-prototype.md)): a left-click on the human faction's crown selects it and shows its ground ring. A left-click elsewhere clears it. With the crown selected, a right-click posts one `moveCrown` input with the Cell under the cursor; with nothing selected it posts nothing. The canvas shows no context menu. The selection clears when the crown dies.
- T59.13 End screen ([59](59-crown-prototype.md)): an `outcome` naming the human's faction shows Victory, another faction Defeat, and `winner: null` a Draw. A human whose crown has died while the Match goes on sees Defeat, and right-clicks post nothing.

## Out of Scope

- Test file layout, naming beyond the ID rule, and helper APIs: implementation.
- Performance and throughput benchmarks: [32](32-batch-execution-training.md) if batch throughput ever needs them.
- Tests for tickets not yet resolved ([39](39-unit-motion-visual-hop-roll.md), [40](40-death-visual-sink.md)…). Each adds its own entries here when it resolves.

## Amends

- [17](17-unittype-config-schema.md): `UnitTypeId` is an enum per registry, and the registry is passed to `createMatch` ([ADR 0013](../docs/adr/0013-unittype-registry-injected.md)).
- [31](31-headless-cli-harness.md): `createMatch(registry, level, config, seed)`, and the CLI's main is `runCli(argv, registries)`.
- Testing Decisions moved here from [13](13-coordinate-system.md), [14](14-grid-cell-data-structure.md), [15](15-camera-projection-framing.md), [16](16-camera-qe-rotation.md), [19](19-movement-model.md), [20](20-collision-unit-vs-unit.md), [21](21-collision-unit-vs-height1-cell.md), [22](22-behavior-interface.md), [23](23-faction-ownership-model.md), [24](24-faction-color-config.md), [25](25-fog-visibility-computation.md), [26](26-fog-state-representation.md), [27](27-fill-rendering-technique.md), [29](29-mesh-submesh-customization.md), [30](30-sim-render-module-boundary.md), [31](31-headless-cli-harness.md), [32](32-batch-execution-training.md), [35](35-morph-runtime-spawn.md), [37](37-faction-view-observer-view.md), [41](41-terrain-rendering-prototype.md), [42](42-behaviour-attributes.md).

## Amended by 13

[13](13-coordinate-system.md): the world builder's grid strings nest like `Cell(i, j)`: string `k` is X = `k`, and its characters step along Z, the same as the JSON `cells` array. New tests T13.6–T13.8.
