# Inertial move-while-turning steering

Units move along their `Heading` while turning toward the steering point, by at most `turnRate` per tick. They don't pivot to face the point first and then go straight. Each `UnitType` has a fixed integer `weight`, and engine-wide inverse formulas derive `turnRate`, `accel`, `decel` and `stopTurnAngle` from it, so heavy units turn, speed up and brake slowly. This was chosen for a realistic, per-type movement feel ([19](../../issues/19-movement-model.md)).

## Considered options

- **Turn in place, then go straight**: no orbiting, and the track equals the pathfinder's polyline. Rejected because it doesn't feel realistic.
- **Omnidirectional, Heading snaps to the travel direction**: simplest, but there's no per-type turning feel. Rejected.
- **Separate per-type turn/accel/decel constants instead of `weight`**: more tuning freedom, but no single "heaviness". Rejected in favour of one fixed `weight` plus formulas.

## Consequences

- **Orbit risk.** The turn radius (about `speed / ω`) can exceed half a cell, so a unit could circle its target cell forever. The fix is mandatory: `turnLimit` lowers the desired speed linearly as the heading delta grows and reaches 0 at `stopTurnAngle`. The radius therefore shrinks toward 0 and the unit always converges. Turning in place at speed 0 is allowed.
- The real track deviates from the path's cell polyline, so curves can clip wall corners that the path avoided. The reject rule catches this, and the stuck → re-path rule recovers from it. Pathfinding ([34](../../issues/34-pathfinding.md)) may add clearance.
- Collision ([20](../../issues/20-collision-unit-vs-unit.md), [21](../../issues/21-collision-unit-vs-height1-cell.md)) and anticipation probes assume a per-tick straight step along `Heading`.
