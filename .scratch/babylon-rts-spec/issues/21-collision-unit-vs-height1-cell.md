# Collision algorithm: unit-vs-height-1-cell

Type: grilling
Status: resolved
Blocked by: 19, 14

## Question

Define the exact algorithm for detecting and blocking a move that would let a unit's collision circle reach into a height-1 cell, per the block/reject policy in [10](10-collision-resolution-policy.md) and the grid data structure in [14](14-grid-cell-data-structure.md).

## Inherited from 19

- The required output is a boolean: "does this end position collide". It's used both for step validation and for anticipation probes ([19](19-movement-model.md)).
- Curved tracks ([ADR 0007](../docs/adr/0007-inertial-steering.md)) can clip wall corners the path avoided, so the corner case matters.
- A step is a straight segment along `Heading` of length `speed`. Decide whether an end-point test is enough or tunnelling at high speed needs a swept test.

## Inherited from 20

- An engine-wide `MAX_STEP` caps every step, with `MAX_STEP < 4 · min(collisionRadius)` ([ADR 0008](../docs/adr/0008-endpoint-collision-global-step-cap.md)). Wall pass-through needs `L ≥ 1000 + 2r`. The cap rules this out only while `min(collisionRadius) ≤ 500` (since `4r ≤ 1000 + 2r` iff `r ≤ 500`). Decide whether to add a wall-side assert or accept that condition, plus corner and edge grazing.
- `collisionRadius ≥ 1`, with no upper bound yet. Whether a unit wider than a cell can enter one-cell gaps is open here and in [34](34-pathfinding.md).
- Strict-inequality convention from 20: touching is legal, and only penetration collides.

## Answer

**Blocking cell.** A cell blocks iff `height ≥ 1`. That includes the off-map sentinel ([ADR 0002](../docs/adr/0002-out-of-bounds-cell-sentinel.md)), so the map edge is an ordinary wall. Heights above 1 are not planned. If they ever appear, they block too.

**Predicate: exact circle vs square.** A unit at `(x, z)` with radius `r` (sub-units) collides with Blocking cell `(i, j)` iff:
- `px = clamp(x, 1000i, 1000(i+1))` and `pz = clamp(z, 1000j, 1000(j+1))` (the closest point of the cell square), and
- `(x − px)² + (z − pz)² < r²`.
- The test is **strict**, the same as [20](20-collision-unit-vs-unit.md): touching a face or corner is legal.
- Candidates are the cells overlapping the circle's bounding box, `cellOf` of the box corners `(x ± r, z ± r)` (floor toward −∞, [13](13-coordinate-system.md)), at most 3×3 because `r ≤ 500`. Each candidate is read through `Grid.cellAt`, with no bounds checks.
- Corners need no special case, because the closest point becomes the corner. This covers curved tracks clipping a corner the path avoided.
- Closed and half-open cell bounds are equivalent under strict `<`.
- Plain JS integers are exact here (values ≤ `500²`).
- Anticipation probes ([19](19-movement-model.md)) use the same predicate, and walls are static.

**`1 ≤ collisionRadius ≤ 500`, asserted at load** (amends [17](17-unittype-config-schema.md) and [20](20-collision-unit-vs-unit.md)). A unit is never wider than one cell. One consequence: a circle at its current cell's center never penetrates a Blocking cell, because a unit's center is never inside one.

**Tunnelling: end-point test only, with a tighter global cap** (amends [ADR 0008](../docs/adr/0008-endpoint-collision-global-step-cap.md)).
- The `4r` cap from 0008 is not enough against walls:
  - **Diagonal seam.** Two Blocking cells meeting only at a corner. A slow unit can never pass, because any route goes through the shared corner point. But a step from `(−r, −r)` to `(r, r)` relative to that corner has both end points merely touching the walls, so both are legal. Its length is `2√2·r < 4r`, so speed alone would decide whether a seam is passable.
  - **Thin wall.** Pass-through needs `L ≥ 1000 + 2r`.
- **New assert:** `MAX_STEP + 1 < 2 · min(collisionRadius)`. It replaces `4r`. `2r` is below both `2√2·r` and `1000 + 2r`, and it is stricter than the unit-pair bound, so one invariant covers unit pairs, seams and thin walls.
- The `+1` is slack for the rounding of [19](19-movement-model.md)'s displacement, which can exceed `speed` by up to ~1 sub-unit.
- In cells/tick, the cap is just under the smallest unit's diameter (`min(r) / 500`).
- Shallow corner grazes are accepted. Their depth is at most `r − √(r² − (L/2)²)`, the same as 20.

**No unit ever overlaps a Blocking cell** ([ADR 0009](../docs/adr/0009-units-never-overlap.md)).
- **Load:** a starting placement that penetrates a Blocking cell throws.
- **Movement** can't create overlap, because a colliding step is rejected.
- **Runtime spawns** (morph, later production) must fit against Blocking cells *and* units, or the spawn is refused. The full rules are in [35](35-morph-runtime-spawn.md).
- So there is no "already inside a wall" escape rule. This also removes 20's separating rule (see the amendment there).

**`MoveIntent.fitRadius`** (amends [19](19-movement-model.md)). This is an optional integer radius on a MoveIntent. When it is set, `Arrived` also requires that a circle of `fitRadius` at the unit's position penetrates no Blocking cell.
- It only affects the arrival test. Collision and rendering still use the unit's own `collisionRadius`.
- It checks walls only. Waiting for other units to clear is the caller's logic.
- Use: a morph blocked by a wall targets its own current cell with `fitRadius` = the new type's radius. Steering aims at the cell center, and the center always fits, so the unit converges with no search and no ping-pong ([35](35-morph-runtime-spawn.md)).

## Testing Decisions

Moved to [33](33-testing-strategy-scope.md#catalogue) as `T21.*`.

## Out of Scope

- Morph and runtime-spawn rules (fit check before despawn, waiting for units): [35](35-morph-runtime-spawn.md).
- Path clearance: [34](34-pathfinding.md). The pathfinder must not route through diagonal seams. A unit with `r` near 500 needs near-perfect alignment to get through a 1-wide corridor.
- Sim tick rate (what the speed cap means in cells/s): not yet ticketed. _(Resolved by [45](45-sim-tick-rate.md): 10 ticks/s, so the cap is ≈ `(2·minR − 2) × 10 / 1000` cells/s.)_
- Values of `MAX_STEP` and `PROBE_STEP`: implementation tuning, subject to the asserts.

## Amended by 34

[34](34-pathfinding.md):
- The cap is now `1 ≤ collisionRadius ≤ MAX_RADIUS = 450` (90% of a cell), replacing `≤ 500`. Everything that relied on `r ≤ 500` (the 3×3 candidates, a cell centre always fits) still holds.
- Path clearance (this ticket's Out of Scope) is resolved by a per-type alignment assert, `accel · ALIGN_SAFETY ≤ 500 − collisionRadius`, and by 34's sweep-based waypoint advance. Paths need no clearance map.

## Amended by 35

[35](35-morph-runtime-spawn.md): the fit rules are final. A morph blocked by units is refused per tick, with no engine state and no yield, and the Behaviour retries. A Spawn Effect is placed at an exact position, with one fit check and no search. A morph keeps its `UnitId`, so it no longer despawns at all.
