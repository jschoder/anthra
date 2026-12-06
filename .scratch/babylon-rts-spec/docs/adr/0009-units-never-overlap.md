# Units never overlap anything: spawns are fit-checked instead of resolving overlap

No unit ever overlaps another unit or a Blocking cell. Level load throws on overlapping placements. Movement can't create overlap, because a colliding step is rejected ([10](../../issues/10-collision-resolution-policy.md), [19](../../issues/19-movement-model.md)). Every runtime spawn, such as a morph or later production, must fit against units and Blocking cells, or the spawn is refused ([35](../../issues/35-morph-runtime-spawn.md)). Because the invariant holds, collision code has no rule for an already-overlapping state. That removes [20](../../issues/20-collision-unit-vs-unit.md)'s separating rule, and [21](../../issues/21-collision-unit-vs-height1-cell.md) needs no wall-escape rule.

## Considered options

- **Separating rule (units) + escape rule (walls)**: allow a step out of an existing overlap only if it reduces overlap. Rejected because it's extra geometry for a state that would only exist to support it. Against walls, it also needs a signed-distance measure: once a center is inside a cell, closest-point distance is 0 at both ends of a step and gives no gradient.
- **Spawn anywhere, ignore collision while overlapping**: rejected because a unit could walk through walls.

## Consequences

- A morph or production can be delayed, or fail, when there's no room. The engine just refuses it that tick, and the Behaviour decides whether to retry, move or give up ([35](../../issues/35-morph-runtime-spawn.md)).
- Any future feature that places units directly (teleport, transport unload) must fit-check, or reintroduce an overlap rule.
