# Collision algorithm: unit-vs-unit

Type: grilling
Status: resolved
Blocked by: 19

## Question

Define the exact algorithm for detecting and blocking a move that would cause two units' collision circles to overlap, per the block/reject policy in [10](10-collision-resolution-policy.md).

## Inherited from 19

- The required output is a boolean: "does this end position collide". It's used both for step validation and for anticipation probes ([19](19-movement-model.md)).
- The check runs against positions already updated this tick, because units move sequentially in ascending `UnitId`.
- A step is a straight segment along `Heading` of length `speed`. Decide whether an end-point test is enough or tunnelling at high speed needs a swept test.

## Answer

**Pairs.** Every unit blocks every other unit, whatever the faction. There is no friendly pass-through and no per-type collision flag. This fits arbitrary-N factions ([03](03-faction-cardinality.md)) and mutable `factionId` ([18](18-unit-individual-value-schema.md)). Allied crowds can jam at chokepoints. The stuck → re-path rule from [19](19-movement-model.md) mitigates this, and the cost is accepted.

**Overlap predicate.** Units A and B overlap iff `dx² + dz² < (rA + rB)²`, in integer sub-units. The comparison is **strict**, so touching circles are legal, and with the creep rule from 19 a blocked unit closes the gap toward 0. Plain JS numbers are exact here: on a 1024-cell map, values stay near 1e12, well under 2^53. That holds up to about 94k cells per side, so no BigInt is needed.

**Already-overlapping units.** Movement can't create an overlap, but spawns can (a morph is a respawn in place, per [18](18-unit-individual-value-schema.md)).
- **Level load:** overlapping starting placements are a hard validation error. They throw, matching [14](14-grid-cell-data-structure.md)'s strict load.
- **Runtime (separating rule):** if the mover already overlaps unit B at the start of the step, the step is rejected against B only when it does **not** increase `dist²` to B. Moving apart is allowed, and holding or closing distance is not. Against any unit the mover did not already overlap, the normal predicate applies. A step that separates from B but newly overlaps C is rejected.
- Overlapping idle units stay overlapped until something moves them. Nothing breaks.

**Tunnelling: end-point test plus a global step cap** ([ADR 0008](../docs/adr/0008-endpoint-collision-global-step-cap.md)).
- Validation tests only the step's end position. There is no swept test.
- An engine constant `MAX_STEP` caps each step: effective speed is `min(maxSpeed(unit, faction), MAX_STEP)` (amends [19](19-movement-model.md)).
- At load, assert `MAX_STEP < 4 · min(collisionRadius)` across the `UnitType` registry. With step length `L < 2(rA + rB)` for the smallest pair, full pass-through is impossible by construction.
- Shallow edge grazes are accepted. Their depth is at most `R − √(R² − (L/2)²)`, with `R = rA + rB`.

**Units at health 0.** No special case. A unit with `health = 0` moves and blocks like any other until death removal at the end of the tick ([18](18-unit-individual-value-schema.md)), so the result doesn't depend on when within the tick it died. A dying unit occupies space for at most one extra tick.

**Broad phase: contract only.** The spec fixes no data structure. Any index must:
- return exactly what a brute-force scan over all present units returns;
- reflect each committed step immediately, because movement is sequential in ascending `UnitId` ([19](19-movement-model.md)). Indexing positions from the start of the tick is wrong.

The result is a pure boolean, so candidate visit order has no effect on determinism.

**`collisionRadius ≥ 1`**, validated at load (amends [17](17-unittype-config-schema.md)). Every unit is solid, and there's no "radius 0 = non-colliding" mode. No upper bound is set here: whether wide units fit one-cell gaps belongs to [21](21-collision-unit-vs-height1-cell.md) and [34](34-pathfinding.md).

**Anticipation probes** ([19](19-movement-model.md)) use the same check:
- The separating rule's "start" is the mover's **current** position, so a probe moving away from an already-overlapping unit is not a hit.
- Probes see all present units, including those at `health = 0`, through the same exact index.
- At load, assert `PROBE_STEP ≤ MAX_STEP`, so probes inherit the no-pass-through invariant and never skip a unit.

## Testing Decisions

Moved to [33](33-testing-strategy-scope.md#catalogue) as `T20.*`.

## Out of Scope

- Unit-vs-height-1-cell geometry: [21](21-collision-unit-vs-height1-cell.md). 21 needs `L < 1000 + 2r` against walls. This ticket's cap implies that only while `min(collisionRadius) ≤ 500`, so 21 decides whether it needs its own assert.
- Upper bounds on `collisionRadius` and gap traversal: [21](21-collision-unit-vs-height1-cell.md), [34](34-pathfinding.md).
- Broad-phase data structure and performance targets: implementation, or [32](32-batch-execution-training.md) if batch throughput requires it.
- Values of `MAX_STEP` and `PROBE_STEP`: implementation tuning, subject to the asserts above.
- Push-apart or physical resolution: rejected by [10](10-collision-resolution-policy.md).

## Amended by 21

[21](21-collision-unit-vs-height1-cell.md) / [ADR 0009](../docs/adr/0009-units-never-overlap.md):
- **The separating rule is removed**, along with its probe clause ("start = current position") and its three tests. Runtime spawns now must fit against units and walls ([35](35-morph-runtime-spawn.md)), so no two units ever overlap. The plain predicate applies to every step.
- New test: on randomised scenes, no tick ever ends with an overlapping pair (T21.10 in [33](33-testing-strategy-scope.md#catalogue)).
- Any future feature that places units directly (teleport, unload) must fit-check, or reintroduce an overlap rule.
- The `MAX_STEP` assert is now `MAX_STEP + 1 < 2 · min(collisionRadius)` ([ADR 0008](../docs/adr/0008-endpoint-collision-global-step-cap.md)).
- `collisionRadius` is capped at `≤ 500`.
