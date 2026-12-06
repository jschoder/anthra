# End-point collision with a global step cap tied to the smallest unit

Step validation ([20](../../issues/20-collision-unit-vs-unit.md)) tests only a step's end position against other units' collision circles. It does not test the swept segment. To prevent full pass-through, an engine-wide `MAX_STEP` caps every unit's per-tick step (effective speed = `min(maxSpeed(unit, faction), MAX_STEP)`). A load-time assert enforces `MAX_STEP < 4 · min(collisionRadius)` across the whole `UnitType` registry, and `PROBE_STEP ≤ MAX_STEP` so anticipation probes share the guarantee. This keeps one simple boolean check, shared by validation and probes ([19](../../issues/19-movement-model.md)), and turns the no-tunnelling guarantee into a load-time invariant.

## Considered options

- **Swept segment-vs-circle test, no cap**: exact at any speed. Rejected for the extra integer geometry, and for the interaction with the "separating moves allowed" rule for units that already overlap.
- **Sub-stepping long steps**: rejected because it muddies the "reject the whole step" rule from [19](../../issues/19-movement-model.md) (is a partial advance allowed?).

## Consequences

- **Surprising coupling:** adding a small unit type can force `MAX_STEP` down and slow the fastest units of every type. This surfaces as a load-time assert failure, not a silent bug.
- Shallow edge grazes (depth ≤ `R − √(R² − (L/2)²)`) are accepted.
- The same cap also prevents wall tunnelling for [21](../../issues/21-collision-unit-vs-height1-cell.md) (which needs `L < 1000 + 2r`), but only while `min(collisionRadius) ≤ 500`. 21 owns any extra assert.
- `collisionRadius ≥ 1` is required, since `r = 0` would make the assert unsatisfiable.

## Amended by 21

[21](../../issues/21-collision-unit-vs-height1-cell.md) replaced the assert with `MAX_STEP + 1 < 2 · min(collisionRadius)`:
- `4r` let an end-point step jump a **diagonal wall seam**, a gap that only exists at a shared corner, in one step of length `2√2·r`. Whether a seam was passable would then depend on speed.
- `2r` also covers unit pairs and thin walls.
- The `+1` absorbs displacement rounding.
- `collisionRadius` is now also capped at 500, so a unit is never wider than one cell. _(Tightened to 450 by [34](../../issues/34-pathfinding.md).)_

The cap is just under the smallest unit's diameter per tick, so the surprising coupling above is twice as strong.
