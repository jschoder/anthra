# Collision resolution policy

Type: grilling
Status: resolved

## Question

When two units' collision circles would overlap, or a unit tries to move into a height-1 cell, how should the collision system resolve it — block/reject the move, or physically push units apart?

## Answer

Block/reject the offending move: a unit cannot move to a position that would cause overlap or intrude into a height-1 cell — the move is rejected/clamped. Simple, deterministic, easy to test and to reason about for AI training. See [20](20-collision-unit-vs-unit.md) and [21](21-collision-unit-vs-height1-cell.md) for the concrete algorithms.

## Clarified by 19

"Rejected/clamped" means **reject**. There's no clamp-to-contact. A colliding step leaves position unchanged and sets `speed = 0`. Units also slow down in advance when probes predict a collision. See [19](19-movement-model.md).
