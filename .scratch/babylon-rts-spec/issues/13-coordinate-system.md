# Coordinate system & spatial units

Type: grilling
Status: ready-for-agent

## Question

Define the coordinate system: world-space units vs. grid-space, how a grid cell size maps to world units, and how unit positions (which are free/non-grid-snapped) are expressed relative to the grid. This underpins the grid data structure, camera framing, movement, and collision math.

## Answer (summary)

1 grid cell = 1 world unit; cells are corner-indexed with the grid origin at world `(0, 0)` (non-negative bounds only); the ground plane is X/Z with Y reserved for vertical/render-only motion; unit positions are true fixed-point integers ("sub-units," 1000 per world unit) rather than floats, so SimCore movement and collision math never accumulates floating-point drift across long deterministic runs. Full spec below.

## Problem Statement

Without a single, precisely defined coordinate system, every downstream system — the grid/level data structure, camera framing, movement, collision, fog of war, and rendering — would each need to independently decide how grid cells relate to world space and how a unit's continuous position relates to discrete cells. Built independently, these systems would drift into inconsistent conventions and constant conversion errors between them. Worse, if positions are represented as ordinary floating-point numbers, small per-tick rounding errors accumulate over the thousands of deterministic ticks a single match runs, and compound further across the many matches the headless training harness is meant to replay — silently corrupting replay determinism in a way that's hard to trace back to its source.

## Solution

A single canonical coordinate system, defined once and reused by every other system in the map: one grid cell equals exactly one world unit; cells are corner-indexed; the grid origin sits at world `(0, 0)` with non-negative bounds; the ground plane is X/Z, with Y reserved for vertical motion that never affects sim or collision logic; and unit positions are stored as true fixed-point integers (1000 "sub-units" per world unit) rather than floats, eliminating cross-tick precision drift by construction. Every other system builds on this shared contract instead of inventing its own.

## User Stories

1. As the SimCore module, I want unit positions stored as fixed-point integers, so that deterministic simulation ticks never accumulate floating-point drift across long batch-training runs.
2. As the collision system, I want a unit's grid cell derivable directly from its position via integer floor-division, so that I can look up cell height/occupancy without maintaining a redundant cached cell index that could desync from the true position.
3. As the grid/level data structure (ticket 14), I want cell `(i, j)` to map onto world space via a fixed, simple corner-indexed convention, so that level data arrays can be authored and loaded with zero translation math.
4. As the camera system (tickets 15/16), I want a well-defined ground plane (X/Z) and grid origin, so that framing and orbit-rotation calculations have an unambiguous coordinate reference.
5. As the Renderer, I want to convert SimCore's fixed-point `(x, z)` into Babylon.js float `Vector3` positions only at the sim/render boundary, so that SimCore itself never depends on floating-point rendering types.
6. As a unit-type author (e.g. defining a rolling boulder or a jumping unit), I want Y-axis motion to be a purely visual/animation concern, so that different movement "feels" can be implemented without touching sim or collision logic.
7. As the fog-of-war system (tickets 25/26), I want unit-to-cell resolution to use the same coordinate contract as collision, so that visibility computation and collision checks never disagree about which cell a unit occupies.
8. As the headless/CLI training harness, I want positions serialized as integers, so that replay logs and saved game states are exact and diff-friendly across runs.
9. As a developer debugging or writing tests, I want sub-unit values to be human-legible (1000 sub-units = 1 world unit), so that debug output and test assertions read naturally (e.g. "moved 250 sub-units" = 0.25 world units).
10. As the movement system (ticket 19, not yet resolved), I want a stable, precise position representation to build velocity/speed calculations on, so that movement doesn't need to be redesigned once that system is specified.
11. As a level author supplying grid data (ticket 08), I want the grid's origin and indexing convention fixed and non-negative, so that level data can be expressed as a plain nested array (outer index = X) with no offset math.

## Implementation Decisions

- **Coordinate contract**: 1 grid cell = 1 world unit; ground plane = X/Z; Y = vertical axis, render-only, never present in SimCore unit state.
- **Cell indexing**: corner-indexed. Cell `(i, j)` spans world `[i, i+1) × [j, j+1)`; its center is `centerOf(Cell)` (below).
- **Grid origin/bounds**: origin at world `(0, 0)`. A grid of width `W` × depth `D` spans X∈`[0, W)`, Z∈`[0, D)`. An entity's `Position` is never negative. Derived points (a collision bounding box `x − r`, an anticipation probe) may be negative or past `W·1000`, and map to off-map Cells.
- **Grid size cap**: `1 ≤ width ≤ 4096` and `1 ≤ depth ≤ 4096` cells, checked per side; the level loader throws outside it. Every entity `Position` component then stays below 4,096,000 sub-units and a squared distance below about 3.4e13, about 250× under 2^53, so later tickets can check their integer arithmetic against one fixed bound. The cap is per side, not a total: a total cap would let a long strip through, and a strip breaks exactness just as well. Memory limits a square map to roughly 10k per side whatever the sub-unit scale, so the cap costs nothing real.
- **Grid text orientation**: any text form of a grid nests the same way as `Cell(i, j)`: outer index = X (`i`), inner index = Z (`j`). This covers the JSON `cells` array ([14](14-grid-cell-data-structure.md)) and the test world builder's strings ([33](33-testing-strategy-scope.md#fixtures)): string `k` is X = `k`, and its characters step along Z. It looks transposed next to a top-down map picture, but the corner-on isometric camera has no fixed screen "up" for any layout to match.
- **Integer enforcement**: `Position` and `Cell` components are nominal types, like `Height` ([14](14-grid-cell-data-structure.md)). The only way to make one is its constructor, `position(x, z)` or `cell(i, j)`, and each throws on a component that isn't a safe integer (fractional, `NaN`, `±Infinity`, beyond `±(2^53 − 1)`). TypeScript then rejects a raw arithmetic result (`p.x / 2` is a plain `number`) where a `Position` or `Cell` is expected, so every value entering SimCore — Behaviour result, Player input, level load — passes the check. A non-integer means a bug and always throws; it is never rounded. Negative and off-map values are valid here: fit and Blocking-cell rules handle them.
- **Position type**: SimCore represents any positioned entity's location — a unit, or a future non-unit element (e.g. a treasure box) — as a `Position`: two fixed-point integers `(x, z)` in "sub-units," where 1 world unit = 1000 sub-units. It identifies a single point (the entity's center) and carries no radius/footprint information. This is the canonical, source-of-truth representation for all sim and collision logic — never a float.
- **World↔cell primitives**: this ticket defines exactly two.
  - `cellOf(Position) → Cell` maps a single point to the one cell containing it: floor division by 1000 toward −∞, never truncation. It takes any integer point, negative included (`−1 → −1`, `−1000 → −1`, `−1001 → −2`).
  - `centerOf(Cell) → Position` = `(1000i + 500, 1000j + 500)`, exact because the scale is even.
  - An entity's own current cell is never stored or cached as a separate field, which would risk desyncing from the true position. It is always `cellOf(position)`.
- **Sim/Render boundary conversion**: the Renderer converts SimCore's fixed-point `(x, z)` to floating-point world-unit coordinates (dividing by 1000) only when constructing Babylon.js `Vector3`/`TransformNode` positions. This conversion happens exactly at the module boundary defined in [02](02-sim-render-split.md) — SimCore itself performs no floating-point position math and has no Babylon.js dependency.
- **Float→sim direction**: floats live only in Babylon-facing Renderer code. A float that feeds logic (e.g. a mouse pick point for Flag placement) is rounded to a `Position` at once: `round(x · 1000)`, half away from zero (as [19](19-movement-model.md); JS `Math.round` rounds half toward +∞, so it needs sign handling). Its Cell is then `cellOf` of that Position. There is no float floor.
- **Y-axis / vertical motion**: Y is never part of SimCore unit state. Any vertical motion (jump arcs, rolling-boulder bob, etc.) is computed and applied entirely within the Renderer, parameterized by unit type/movement style; it has zero effect on collision or sim logic.
- **Naming/vocabulary**: two distinct types, to prevent accidental mixing — `Cell` (integer pair identifying a grid cell) and `Position` (fixed-point integer pair in sub-units, for any positioned entity). See the project's domain glossary ([CONTEXT.md](../CONTEXT.md)).
- **Precision rationale**: 1000 sub-units per world unit was chosen over a power-of-two scale (e.g. 1024) for debug/log readability — there is no measurable performance difference between the two for integer division, so readability was prioritized over a bit-shift micro-optimization.

## Testing Decisions

Moved to [33](33-testing-strategy-scope.md#catalogue) as `T13.*`.

## Out of Scope

- Multi-cell footprint derivation: `cellOf` maps a single point to a single cell. Which cells a radius-bearing unit currently overlaps (center + radius vs. cell boundaries) is not defined here — that rule belongs to collision ([20](20-collision-unit-vs-unit.md), [21](21-collision-unit-vs-height1-cell.md)), built on top of this ticket's single-point primitive.
- The concrete grid/cell data structure and level-input file format ([14](14-grid-cell-data-structure.md)) — this ticket defines only the coordinate math grid/cells rely on, not the data structure itself.
- Camera projection/framing specifics ([15](15-camera-projection-framing.md)) and Q/E rotation behavior ([16](16-camera-qe-rotation.md)) — this ticket only guarantees the ground-plane/origin facts those tickets depend on.
- Movement model/velocity mechanics ([19](19-movement-model.md)) and both collision algorithms ([20](20-collision-unit-vs-unit.md), [21](21-collision-unit-vs-height1-cell.md)) — this ticket defines the position representation they're built on, not the movement or collision rules themselves.
- Any actual Y-axis animation curve/easing design (e.g. the exact shape of a jump arc) — that's a Renderer/animation implementation detail, not a coordinate-system concern.
- Fog-of-war visibility computation ([25](25-fog-visibility-computation.md), [26](26-fog-state-representation.md)) — this ticket only guarantees a consistent world→cell derivation those systems can rely on.

## Further Notes

- The fixed-point decision was driven directly by a stated concern about past float-drift bugs; if a future performance profile ever shows integer division as a bottleneck, switching the sub-unit scale to a power of two (e.g. 1024) is a contained, mechanical change isolated to the sim/render conversion layer. Recorded as [ADR 0001](../docs/adr/0001-fixed-point-sim-positions.md).

## Amends

- [14](14-grid-cell-data-structure.md): the loader throws on `width` or `depth` outside `1–4096`, and `Cell` is a nominal type built only through `cell(i, j)`.
- [33](33-testing-strategy-scope.md): the world builder's string `k` is X = `k`, characters step along Z. New tests T13.6–T13.8.
