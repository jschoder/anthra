# Fog of war: visibility computation

Type: grilling
Status: resolved
Blocked by: 14

## Question

Define how a faction's currently-visible area is computed each tick: sight radius source (per-unit? per-UnitType?), simple-radius vs. line-of-sight against height-1 cells, and how this ties into the per-faction fog decision in [04](04-fog-scope.md).

## Inherited from 18

- May read `Unit.heading` (e.g. vision cones) through the fixed-point trig lookup table ([ADR 0006](../docs/adr/0006-binary-angle-heading.md)). _(Resolved below: sight does not read `heading`.)_

## Inherited from 22

- The visibility predicate filters each Behaviour's view: own-faction units plus the other units the faction currently sees ([22](22-behavior-interface.md)). It's evaluated on start-of-tick positions.

## Answer

**Cell-based.** A faction's **visible set** is a set of Cells: the union of what each of its observers sees. Another faction's unit is visible iff the Cell holding its `Position` is in the visible set.

**Observers.** Every own-faction unit present at the start of the tick. Neutral's units see like any other faction's. Non-unit observers (future game elements) are deferred until such elements exist.

**Sight range.** `UnitType.sightRange(unit, faction) → integer` cells, the same shape as `maxSpeed(unit, faction)`. Tech state or UnitState can therefore change it.
- It must be a whole number `≥ 0`. Anything else (negative, fractional, NaN) throws.
- `0` means the unit sees only its own cell.
- There is no upper bound. A cap is a tuning question.

**Origin.** Sight starts at the centre of the observer's Cell, not its exact `Position`. Every observer in the same cell with the same range sees the same set, so they can share one computation.

**Range shape.** A target cell at offset `(di, dj)` from the origin cell is in range iff `di² + dj² ≤ R²`. This is a Euclidean disc, inclusive and pure integer. `R = 1` reaches the four neighbouring cells. There are no vision cones: `Heading` is not read.

**Line of sight (minimal).** An in-range cell is visible iff the segment from the origin cell's centre to the target cell's centre touches no Blocking cell's **closed** square, edges and corners included.
- The origin cell and the target cell are excluded from the test, so a Blocking cell's face is visible.
- This strict rule also closes diagonal wall seams, with no special case.
- Integer evaluation: double all coordinates so cell centres become integers.
- Height has one tier: any Blocking cell (`height ≥ 1`, off-map included) stops sight. There are no high-ground rules.
- Units never block sight.

**Contract.** The brute-force predicate above *is* the spec, the same way [20](20-collision-unit-vs-unit.md)'s broad phase is specified. Any faster algorithm (e.g. shadowcasting) must produce exactly the same visible set.

**Derived, never stored.** The visible set is a pure function of the faction's units' Cells, their `sightRange`, and the current Grid.
- It is not part of sim state and is not saved or replayed, like `Cell` ([13](13-coordinate-system.md)).
- It is evaluated on start-of-tick state, so every Behaviour in tick N sees the same set ([22](22-behavior-interface.md)).
- The Faction view handed to a Player after tick N applies the same function to end-of-tick state, which equals the start of tick N+1.
- It is recomputed every tick against the current Grid, because terrain will change over time (map.md).

Explored memory, unlike the visible set, is stored and updated from the visible set: [26](26-fog-state-representation.md).

**New CONTEXT terms:** **Sight range**, **Visible set**, **Line of sight**. **UnitType** gains `sightRange(unit, faction)`.

## Testing Decisions

Moved to [33](33-testing-strategy-scope.md#catalogue) as `T25.*`.

## Out of Scope

- The explored/remembered state, its staleness and its representation: [26](26-fog-state-representation.md).
- Concrete `sightRange` values per UnitType, and any cap.
- Height tiers above 1, and high-ground sight.
- Vision cones.
- Non-unit observers.
- Mechanisms that change terrain at runtime (map.md).
- How the Renderer draws fog: [30](30-sim-render-module-boundary.md).
