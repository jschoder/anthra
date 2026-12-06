# Tech-modified weight & collision radius

Type: grilling
Blocked by: 53
Status: open

## Question

May Tech state change a unit's `weight` or `collisionRadius`, and if so, how are the bounds that today are checked once per UnitType at load kept for every Tech state? Deferred by [34](34-pathfinding.md); it needs the Tech tree's shape ([53](53-tech-tree-contents.md)).

## Points to settle

- Whether radius derives from weight, or both are separate functions of the faction.
- **Growth into overlap:** a radius increase under crowding would break [ADR 0009](../docs/adr/0009-units-never-overlap.md). Fit check and refuse (like Morph), or forbid growth.
- **Load asserts over every Tech state:** `MAX_STEP + 1 < 2·min(collisionRadius)` ([21](21-collision-unit-vs-height1-cell.md)), `collisionRadius ≤ 450`, `alignOk(radius, weight)` ([34](34-pathfinding.md), written as a pure predicate for this). How to enumerate Tech states.
- Radius becoming an Observable field: mesh scale today is `collisionRadius / 1000` from the UnitType ([29](29-mesh-submesh-customization.md)).
- Prefer a design with no new special cases. A limitation is acceptable if it avoids one.

## Inherited

- [19](19-movement-model.md): `weight` derives turnRate, accel, decel and stopTurnAngle via `K / weight`.
- [34](34-pathfinding.md): `collisionRadius ≤ 450`; `alignOk(radius, weight)` ⇔ `accel · ALIGN_SAFETY ≤ 500 − collisionRadius`.
- [23](23-faction-ownership-model.md): a Tech change clamps units immediately.

## Out of Scope

- Tech tree contents ([53](53-tech-tree-contents.md)).
