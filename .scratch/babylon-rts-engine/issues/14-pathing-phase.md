# 14 — Pathing phase

**What to build:** Units route around Blocking cells to reach their targets. The Pathing phase plans a Path for every unit that needs one, units follow the waypoints, and a stuck unit re-paths. Every MoveIntent ends `Arrived` or `Unreachable`: a known-Blocking target and an overcrowded target both fail cleanly.

**Blocked by:** 10, 13

**Status:** done

Reference: [spec](../spec.md) § Pathfinding, § Movement and collision. Map decisions 19, 21, 34; ADR 0014.

- [x] Pathing phase between Effects and Movement; `repathPending` set by a changed intent and by being stuck for `BLOCKED_REPATH_TICKS` (the Terrain memory trigger is tested in 19)
- [x] Re-issuing an identical intent doesn't re-path
- [x] A waypoint counts as passed once the sweep to the next one clears
- [x] A known-Blocking target is `Unreachable` in that Tick's Pathing phase; a stuck re-path treats stationary visible units as blocking
- [x] `fitRadius` withholds `Arrived` until the circle clears every Blocking cell
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T19.6, T21.7, T21.8, T34.8, T34.9, T34.10, T34.11, T34.13, T34.14, T34.15, T34.16

## Implementation notes

- **User decisions:**
  1. **Braking toward every waypoint.** This deviates from [19]'s "no braking for it". Movement keeps 08's braking toward `centerOf(path[0])`. With final-leg-only braking, a fast unit at a 1-wide T-junction can skip the ±(500 − r) advance window, overshoot and turn back with no rejected step. It is then never stuck, and its intent never ends.
  2. **Open-ground stuck detour: an accepted limitation** (see Limitations).
  3. **T34.8's stale half is tested below the Match seam.** Memory can't go stale before 19's terrain Effect.
  4. **T21.8** uses a smaller unit (r = 100) with `fitRadius = MAX_RADIUS`. Taken literally, a unit with r = MAX_RADIUS in that box always fits, so it would arrive at once.
- **Unit:** `repathPending: boolean`, spawns `false`. Own units see it; it is hashed with the unit and is not an Observable field.
- **Commit** (`match.ts`):
  - It stores the intent and empties `moveOutcome`, as before.
  - It sets `repathPending` iff the new intent routes differently (`sameRoute`): a different target or any different PathStyle field. Null vs an intent counts as different. null → null and a `fitRadius`-only change don't.
  - It no longer writes `path`.
- **Pathing phase** (`pathUnits` in `src/sim/path.ts`, called between the Effects slot and Movement):
  - It visits units with `repathPending` in ascending UnitId and clears the flag.
  - Without an intent, the unit's `path` is emptied and nothing else changes ([34]: "just has the flag cleared"; a unit holds no Path without an intent).
  - Otherwise it resets `blockedTicks` and runs `findRoute` on `buildFactionView` with `dangerRadius(type, unit, faction)`.
    - The view is built once per faction, on first use. That is equivalent to building it at the start of the phase, because Pathing changes no position or speed and queries read nothing else.
    - No route: `moveIntent = null`, `path = []`, `Unreachable`, all in that Tick's Pathing phase. The unit then coasts to a stop.
    - A route: `path = pullString(view, cells, collisionRadius)`.
  - **Stuck** means `blockedTicks ≥ BLOCKED_REPATH_TICKS` at Pathing time, whatever else set the flag. This needs no new Unit field. As a result, an intent changed in the Tick after the threshold also gets a stuck query (accepted).
  - `BLOCKED_REPATH_TICKS` = 10 (tuning) lives in `path.ts`, so `movement.ts` can import it without an import cycle.
- **`findRoute`** gains `stuck?: boolean`:
  - A Cell holding the centre of a stationary (speed 0) other unit in the view (own units and visible others) blocks. This applies to the search, the diagonal rule and the target check. The unit's own Cell is exempt.
  - A held target gives null with 0 expansions (overcrowded).
  - `pullString` is unchanged: it sweeps terrain only ([34]).
- **Movement** (`moveUnit`):
  - The waypoint advance runs first: while `path.length > 1` and `sweepClear` passes on Terrain memory from the Position to `centerOf(path[1])`, the first waypoint is dropped.
  - A rejected step that brings `blockedTicks` to `BLOCKED_REPATH_TICKS` sets `repathPending`. The re-path runs the next Tick ([34]).
  - With `fitRadius` set, Arrived also needs `!hitsBlocking(grid, position, fitRadius)`: the live Grid, walls only, as collision uses.
- **Tests:**
  - Scenario, `test/scenario/pathing.test.ts`:
    - T34.8:
      - The stale half calls `pathUnits` on a Neutral `world()` state whose live Grid is opened after load.
      - The unexplored half runs at the Match seam. The re-path once the wall is seen comes from the stuck rule, since the terrain trigger is 19's.
    - T34.9: a wall target and an off-map target.
    - T34.10 and T34.11:
      - Mirrored scenes, so tie-breaks can't decide.
      - The T34.11 danger hostiles sit in off-route alcoves, so `dangerRadius` matters.
      - String-pulling respects only known walls (13's limitation), so every scene has a known wall between start and target. In T34.10, Eyes explore the known side.
    - T34.13: `blockedTicks` stands in for "re-pathed", because only Pathing resets it. A `fitRadius`-only change is included.
    - T34.14: a stationary blocker; and a moving lead, with an asserted stuck re-path while the lead moved.
    - T34.15: four r = 100 units queue in a corridor. Three end Arrived; the fourth stalls in the Cell before the target and ends Unreachable through a stuck re-path.
    - T34.16: an L-corridor walked by a Neutral unit, so its memory is the full Grid.
  - Scenario, `movement.test.ts`, T19.6:
    - the existing cancel and re-issue tests, now tagged;
    - Unreachable, then a new intent;
    - stuck → re-path → Unreachable, with `blockedTicks` counting 1..T, then 0.
  - Scenario, `collision.test.ts`:
    - T21.7: a control without `fitRadius` arrives where it stands. With `fitRadius` 400, Arrived ⇔ (fit ∧ speed 0) on every Tick.
    - T21.8: 3 weights × 5 starts, each ending at the exact centre.
  - Unit, `path.test.ts`: the own-Cell exemption. It can't be observed elsewhere: the property's units hold distinct Cells, and at the Match seam it needs a failing `fitRadius`.
  - Property, `path.test.ts`: T34.18's scenes gain random `stuck` and moving units, and its oracle applies the stuck rule.
  - Existing tests adjusted:
    - Unit literals gain `repathPending`.
    - In behaviour-results, the off-map target now ends Unreachable in Tick 1.
    - The anticipation test's at-rest window now ends at the stuck threshold.
    - T26.1 (fog property) gets a 30 s timeout. Pathing adds a view build per re-pathing faction: alone it went from 1.5 s to about 2 s, but under the full parallel run it took 3.2–4.2 s, and one run hit the 5 s default.
  - Mutation checks, run by hand; each caught as listed:
    - commit always re-paths, or ignores `crowdCost`: T34.13;
    - no waypoint advance: T34.16;
    - no stuck rule: T34.14 (stationary);
    - moving units counted as blocking: T34.14 (moving) and T34.18;
    - held cells ignored: T34.18;
    - no own-Cell exemption: the exemption unit test;
    - `dangerRadius` 0: T34.11;
    - Pathing on the live Grid: T34.8 and T34.10;
    - stuck flag never set: T19.6, T34.8, T34.14 and T34.15;
    - `fitRadius` ignored: T21.7 and T21.8.
- **Limitations and follow-ups:**
  - **Open-ground stuck detour** (user decision):
    - A stuck route around a stationary unit's Cell is string-pulled and advanced on terrain only. In the open, it collapses back to the straight line through the blocker.
    - The unit gets stuck again every `BLOCKED_REPATH_TICKS` until the blocker moves or the Behaviour changes intent.
    - Corridors and overcrowded targets end Unreachable as specified.
    - Map follow-up: [50]'s make-way pattern, or Behaviour timeouts.
  - **`fitRadius` can loop the same way.** If another unit, not a wall, blocks the fit region, the stuck re-path keeps routing to the unit's own exempt Cell. [21] leaves waiting for units to the caller. Units with `maxSpeed` 0 never end either (08).
  - **Ticket split:**
    - The Terrain memory trigger and `REPATH_RADIUS` are 19's.
    - The Conversion and Morph triggers are 15's and 18's.
    - T34.17 (flag clearing and the reset, implemented here) is 15's ID.
  - **Cost:** Pathing builds a full Faction view, Visible set included, per re-pathing faction per Tick. Sharing it, or the danger/crowd array, is left until profiling asks.
  - **T34.15's three arrivals** depend on how close probes and braking let units stop. Tuning may move that count.
  - **Review leftovers:**
    - the stuck threshold is tested twice (`===` in Movement, `≥` in Pathing); the two are equivalent, since Pathing resets it the next Tick;
    - `sameRoute` lists PathStyle's fields in `match.ts`, as `validateResult` does in `behaviour.ts`;
    - ending an intent (null intent, empty path, an outcome) is written in two places;
    - `pathing.test.ts` repeats `scripted`, `intentTo`, `plain` and the corridor stuck scene from other test files;
    - T34.13 checks `BLOCKED_REPATH_TICKS > 2` as a precondition;
    - movement.test.ts's "its Path is the target cell alone" test name now holds only on open ground.
