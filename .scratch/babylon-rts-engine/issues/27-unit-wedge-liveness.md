# 27 — Unit wedged against a standing unit never ends its move (engine liveness)

**What to build:** A unit whose every step is blocked by a standing unit it touches must still end its MoveIntent, Arrived or Unreachable. Today it can loop forever: blocked, then re-path, then blocked again. Found while running T44.4 over the game roster (26).

**Blocked by:** —

**Status:** needs-triage

Reference: [spec](../spec.md) user stories 60 and 61, § Movement and collision, § Pathfinding. Catalogue T19.6 and T34.14.

## Repro

`test/scenario/pathing.test.ts`, "engine issue 27: a unit wedged against a standing unit still ends its move, Arrived or Unreachable". It is marked `test.fails`.

- Found as the T44.4 case "game UnitType Pyramid, a Guard Flag on a unit" (ticket 26): at Tick 279 the Pyramid arrived in (8, 8) and roamed toward (9, 7), then wedged. Since ticket 31 a wedged roam re-picks ([58]), so that case passes. The repro now uses a scripted fixture move with the same geometry: a move with a goal, which still wedges.
- Setup: an open 10×10 Grid, seed 0. An inert Post (r 250) stands at the centre of (8, 8). A fixture unit (r 400, weight 60, MaxSpeed 40, as the Pyramid) stands at (8092, 7994) with Heading 3876, exactly touching the Post (distance 650 = 400 + 250). Its Behaviour (`mover`) asks once for (9, 7) and then holds that intent.
- Every step along that Heading cuts into the Post's circle, so it is rejected: speed goes to 0 and `blockedTicks` goes up.
- At `BLOCKED_REPATH_TICKS` the stuck re-path runs. It marks the Post's Cell (8, 8) as Blocking, but the route (8, 7) → (9, 7) never needs that Cell, so the path stays `[(9, 7)]`. `blockedTicks` restarts and the loop repeats forever: the Position never changes and `blockedTicks` cycles 1–10.

## Cause

- The planner blocks whole Cells for standing units, but the collision is circle against circle.
- Movement only steps along the Heading, and the Heading points at the waypoint.
- So a unit touching an obstacle that lies between it and its waypoint can neither move nor be routed differently.
- Waypoint advance sweeps on Terrain memory only, so even an extra waypoint at the unit's own cell centre would be skipped at once.

## Options (to grill)

1. A stuck re-path whose route is unchanged ends Unreachable. This is one special case, a comparison of the old route with the new one. It may clash with T34.14 ("a moving unit there is no obstacle") when a slow mover blocks for `BLOCKED_REPATH_TICKS`.
2. A stuck re-path also treats standing units as Blocking in string-pulling and waypoint advance, so the unit first backs off to its own cell centre. This needs the stuck obstacles to persist on the unit, which is new Unit state.
3. Count consecutive stuck re-paths and end Unreachable after K. This is a new Unit field.
4. Accept the limitation. Game Behaviours could re-target when `blockedTicks` is high, as a [50]-style pattern. That conflicts with T34.22's "no churn" unless the test models Pathing's reset. Map decision 58 (ticket 31) already does this for roams: a roam that stands at speed 0 re-picks. Moves with a goal (a chase, an approach to a Flag's anchor, a morph fit) still wedge.

## Acceptance

- [ ] The repro above ends Arrived or Unreachable within a bounded number of Ticks.
- [ ] The `test.fails` mark on the repro test is removed.
- [ ] T19.6 and T34.14 still pass.
