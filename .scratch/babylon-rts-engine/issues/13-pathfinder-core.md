# 13 — Pathfinder core

**What to build:** A deterministic pathfinder that plans a minimum-cost route for a unit on its faction's Terrain memory. It prices fog, danger and crowding by the intent's PathStyle and string-pulls the route to its turning points with a `collisionRadius` sweep. It is a pure function tested against a Dijkstra oracle; the Pathing phase hookup is 14.

**Blocked by:** 11

**Status:** done (c603c37)

Reference: [spec](../spec.md) § Pathfinding. Map decision 34; ADR 0014.

- [x] 8-connected A*, no corner cutting; step cost `floor(b · fogFactor) + dangerCost · danger + crowdCost · crowd`; unexplored cells passable at a cost
- [x] PathStyle `{ fogCost, dangerCost, crowdCost }` validated; `danger` uses `dangerRadius` = `sightRange`, and Neutral units are never a danger
- [x] At most `width × depth` expansions, asserted; no cap
- [x] String-pulling with a `collisionRadius` sweep; unexplored cells always sweep-clear
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T34.1, T34.2, T34.3, T34.5, T34.6, T34.7, T34.18, T34.19, T34.20, T34.21

## Implementation notes

- **API** (`src/sim/path.ts`, pure functions; 14 wires them into the Pathing phase):
  - `findRoute(view, { unit, intent, dangerRadius })` returns `{ expanded }` plus either `{ cells, cost }` or `{ cells: null }`.
    - `cells` is the pre-pull route, from the unit's Cell to the target, both included.
    - It takes the **FactionView**, so the live Grid isn't even reachable (ADR 0014). 14 builds one view per faction per Pathing phase and passes it in.
  - `pullString(known, route, radius)` gives the stored `path`: the start Cell left out, ending at the target. A one-cell route gives `[target]`.
  - `sweepClear(known, a, b, r)` works on any two Positions, ready for 14's waypoint advance.
  - `known` is `Pick<FactionView, 'bounds' | 'memory'>`, so 14 can pass `{ bounds: grid, memory: faction.terrainMemory }`.
  - `dangerRadius(type, unit, faction)` is `sightRange`. fog.ts's validated `sightRange` is now exported; that is its only change. The caller passes R into `findRoute` (14).
- **Search:**
  - **Known Blocking** means off the map, or explored with height ≥ 1. A known Blocking target returns null with 0 expansions.
  - Unexplored cells are passable, including as the orthogonal neighbours of a diagonal step. That matches "unexplored always sweep-clear", and T34.2 only refuses Blocking neighbours.
  - A* with an octile heuristic on `floor(b · min(1000, fogCost) / 1000)`. It is consistent, because a diagonal costs at most twice an orthogonal step.
  - The open list is a binary heap ordered by f, then h, with lazy deletion and no closed-skip on relaxation.
  - **The assert:** expanding a cell twice throws. That is stronger than "≤ width × depth" and implies it. A consistent heuristic makes it unreachable, so it is the repo's first `/* v8 ignore next -- @preserve … */`. Without `@preserve` the comment is stripped; checked: without it, branch coverage drops.
  - Danger and crowd are built once per query as one per-cell cost array. Each unit adds to the cells around its own Cell; the disc and the 3×3 block are both symmetric.
    - **Hostile** is `factionId ∉ {0, view.factionId}`. That one rule also covers a Neutral pathing unit and "Neutral is never a danger".
    - Fogged units are absent from the view, so they never count.
- **Sweep:**
  - Candidates are walked column by column from a's end. Each column gets a conservative Z range, then an exact per-cell test.
  - The exact test, in order:
    - [21]'s `circleHitsCell` at both ends;
    - a corner projecting strictly inside the segment with `cross² < r²·|d|²`, in BigInt because it passes 2^53 on long segments;
    - otherwise a crossing test (corner signs plus bounding boxes).
  - Off-map blocks: spec § Coordinates says "Blocking cell is height ≥ 1, including off-map".
  - The only divisions bound the candidates, and are exact on maps up to 4096 cells (commented).
- **String-pulling** is literally "farthest": a backward scan from the target, where the first clear cell wins.
  - route[kept + 1] is taken without a check, because a route step is always sweep-clear: r ≤ 450 < 500, and no corner cutting.
  - The "farthest, not first failure" unit test pins this down.
- **Tests:**
  - Unit (`test/unit/path.test.ts`): T34.1, T34.2, T34.3, T34.5, T34.6 and T34.7, plus string-pulling cases with no ID.
    - T34.6 and T34.7 read danger and crowd as the cost of a single step with cost 1 (or 7 or 5).
    - T34.3 checks the exact-r boundary on a face (a 4096-cell map, which reaches the BigInt path), past a corner (a 3-4-5 segment), and at an end. It also checks a crossing with every corner far away, off-map, and unexplored.
    - T34.5: validation already existed in `validateResult` (07). The new Unit tests call it directly. The old untagged scenario rows stay as they were.
  - Property (`test/property/path.test.ts`): T34.18, T34.19, T34.20 and T34.21.
    - The scenes have random stale memories (own units' Cells forced explored and walkable, as in a Match), random PathStyles, and units of factions 0..2 with sight.
    - **T34.18:** the route is valid, and its cost, recomputed by the test's own model, equals the returned cost and a brute-force O(V²) Dijkstra's.
    - **T34.20:** every pair, start centre included, is clear under a brute-force sweep oracle. That oracle uses exact-fraction Liang–Barsky, copied from fog's property test, plus clamped projections. Waypoints are later route cells, in order.
    - **No ID:** `sweepClear` equals the oracle on random segments.
  - Mutation checks, run by hand; each caught as listed:
    - heuristic too high: T34.18 and T34.20;
    - corner cutting allowed: T34.2, T34.18 and T34.20;
    - sweep rows or columns not widened by r: T34.3 and the oracle property;
    - non-strict corner test: T34.3;
    - no crossing test: T34.3, T34.20 and the oracle property;
    - first-failure pull: the "farthest" test;
    - Neutral counted as hostile: T34.6 and T34.18;
    - crowd counting the pathing unit: T34.7 and T34.18;
    - unexplored cells blocking: T34.1–T34.3;
    - fog cost rounded up instead of floored: T34.1 and T34.18.
- **Limitations and follow-ups:**
  - **User decision: string-pulling follows [34] literally.** Its sweep checks only known Blocking cells, so on open ground the path cuts straight through the fog, danger and crowd that the route avoided. PathStyle only chooses between routes that walls keep apart.
    - This is a follow-up for the Map.
    - 14's T34.10/T34.11 scenes must keep their alternatives apart with walls.
  - **Costs are assumed to stay below 2^53.**
    - PathStyle fields are validated only as safe integers ≥ 0/1.
    - Absurd values (fogCost > ~6·10¹², or huge dangerCost · danger sums) would make costs inexact: still deterministic, but "minimum" could disagree with an exact oracle.
    - Fix with a spec-level bound on PathStyle if it ever matters.
  - **T34.21 at this level is close to a tautology.**
    - It changes live unexplored cells and rebuilds the view, with `fc.pre` on an unchanged Visible set, because opening an unseen cell can change Line of sight, which is fog working, not a leak. So the view, and with it the route and path, can't change.
    - It guards the view's construction. The real guard is 14 passing the view, never the Grid.
  - **Cost:**
    - "Farthest" costs up to k · n sweeps per path. Sweeps stop early near a, so mazes stay cheap.
    - Each query rebuilds the danger and crowd array, O(units · R²). 14 may share it per faction and R.
  - **Review leftovers:**
    - the `open`/`eye` test helpers and the Liang–Barsky helper are copied, not shared;
    - the property helpers take `(view, self, style, R)` again and again;
    - the first `Float64Array`s in src/sim are scratch arrays of integer values only (best cost with an `Infinity` sentinel, unit costs).
