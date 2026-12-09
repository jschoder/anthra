# 19 — Terrain Effect

**What to build:** Behaviours can raise or lower a cell (height 0 or 1) through a terrain Effect. A raise is refused when any unit's circle penetrates the cell. Terrain memory, fog and Pathing pick up the change through the existing end-of-Tick refresh and `repathPending`. Out of sight, factions keep remembering the old terrain.

**Blocked by:** 18

**Status:** done

Reference: [spec](../spec.md) § Effects (Terrain), § Fog, § Pathfinding. Map decisions 25, 26, 34, 48.

- [x] Terrain Effect `{ cell, height }`, height 0 or 1 only, in (emitter id, index) order with the last one winning; an off-map cell or another height throws
- [x] A raise is refused when any unit penetrates the cell, including one spawned earlier in the same Effects phase
- [x] A nearby Terrain memory change sets `repathPending` (except unexplored → walkable); Neutral emitters' heal, Spawn and terrain Effects apply
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T25.10, T26.2, T26.3, T34.12, T48.1–T48.5, T49.4

## Implementation notes

- **Decisions made here (open to the user's review):**
  1. **The fit check runs on every terrain Effect**, not only on a raise. [48] says "The fit check runs when the new height is 1."
     - The outcome is the same. No unit ever penetrates a Blocking cell (load, Spawn, Morph and Movement all check), so a lowering of a Blocking cell always passes. Lowering a walkable cell changes nothing either way.
     - Special cases: 0, against 1 for a `height === 1` branch. The cost is one unit scan per lowering.
  2. **A Terrain memory change is a flip of remembered Blocking**, with unexplored counting as passable, as the pathfinder reads it.
     - This gives exactly [34]'s three triggers: unexplored→Blocking, walkable→Blocking and Blocking→walkable. Unexplored→walkable drops out with no special case, since both are passable.
     - A Blocking→Blocking height change (e.g. a level's height 2 set to 1) is no flip.
  3. **"Within `REPATH_RADIUS` cells" uses the sweep predicate** (`sweepHits`, [21]'s strict circle-vs-square) at `REPATH_RADIUS · SUB_UNITS` along each leg of the remaining path. A cell counts if some point of its square is strictly nearer than that.
     - This is not the centre-disc measure that sight and danger use. At R = 2, a cell at offset (2, 1) from a path through Cell centres counts here, but lies outside the disc.
     - The tests pin only the axis-aligned boundary: column R counts, column R + 1 doesn't.
     - `REPATH_RADIUS = 2` (tuning) is in `path.ts`, beside `BLOCKED_REPATH_TICKS`.
  4. **The remaining path** is the polyline from the unit's Position through its waypoints' centres. A unit with no Path (no intent) has none, so it never triggers.
- **Effects phase** (`setHeight` in `src/sim/effects.ts`):
  - It is applied in the emitter's slot, in index order, so the last Effect on a Cell wins.
  - It scans every unit with `circleHitsCell`, units at health 0 included. Each check sees the Spawns and Morphs before it in the phase.
  - On success it writes the live Grid. There is no faction check, so Neutral emitters dig too.
  - Validation was already in `validateResult` since 07.
- **Trigger:**
  - `refreshTerrainMemory` (`fog.ts`) now returns, by FactionId, the cells whose remembered Blocking flipped. `step()` hands them to `repathOnTerrainChange` (`path.ts`).
  - At load the return value is ignored, since no unit has a Path yet.
  - This keeps `fog.ts` free of a `path.ts` import, since `path.ts` already imports `sightRange` from `fog.ts`. The price is that the remembered-Blocking predicate is written twice, in the flip test and in `blocks`.
  - The re-path happens in the next Tick's Pathing, as [34] accepts.
- **Tests:**
  - Scenario, new `test/scenario/terrain.test.ts`:
    - **T48.1**: raise then lower, live Grid and the emitter's memory.
    - **T48.2**: a penetrating unit of another faction, of the emitter's faction, or Neutral, each hashing as no Effect; a unit brought to 0 earlier in the phase; a touching unit, which lets the raise through.
    - **T48.3**: a Spawn first refuses the raise; a raise first refuses the Spawn.
    - A Morph earlier in the phase refuses a raise. [48] names it; it has no catalogue ID.
    - **T48.4**: both orders, from two emitters or one.
  - Scenario, other files:
    - `fog.test.ts`: **T25.10** (raise, lower, raise: the visible set follows each Tick), **T26.2** (look away, dig, look back), **T26.3**.
    - `pathing.test.ts`, **T34.12**:
      - dig and raise, within `REPATH_RADIUS` and one column beyond;
      - a change only another faction sees;
      - the polyline: a change beside a later leg of a U-shaped path, far from the unit and from every straight line between the unit and a waypoint;
      - a dug-out wall re-routes the Path through the gap the next Tick;
      - a walk into unexplored open ground never re-paths, and the same walk past a wall first seen beside the path re-paths once.
    - `effects.test.ts`: **T49.4**, for an emitter that is Neutral from the start and for one converting that Tick.
    - `behaviour-results.test.ts`:
      - **T48.5** is its own `test.each`, with a height −1 row added.
      - The all-fields result now applies its terrain Effects. Its raise moved off the Blocker's Cell, where it would now be refused.
  - Mutation checks, each caught:
    - no fit check, or one that skips units at health 0;
    - no height write;
    - Neutral terrain Effects dropped;
    - no trigger;
    - unexplored→walkable counted, or unexplored→Blocking ignored;
    - the radius one cell wider or narrower;
    - any faction's flips;
    - every leg measured from the Position (a star, not a polyline);
    - the last leg only.
- **Coverage:** SimCore has 100% lines and branches.
- **Limitations and follow-ups:**
  - **Passed waypoints:** waypoints are dropped at the start of Movement, so at the end of a Tick `path[0]` may lie behind the unit. The polyline then runs back to it, and a change near a corner already turned can re-path needlessly. This matches [34]'s text and errs toward re-pathing.
  - **Cost:** each Tick, every unit with a Path tests each leg against each flipped cell of its faction. Flips are mostly walls first seen while exploring. A bounding-box prefilter can come when profiling asks.
  - **Spec drift:** spec.md § Named constants doesn't list `REPATH_RADIUS`.
  - **T34.8's stale-memory half** is still tested below the Match seam (14's note). Terrain Effects now let it move up to the Match seam.
  - **T35.10's property** draws no terrain Effects, so ADR 0009's raise case is covered by scenario tests only.
  - **For 24:** a change shows in the Observer view's Grid and in Faction views' memory; the tween is 24's.
  - **For 26:** who may dig, and how fast, is Behaviour content (e.g. a counter in UnitState).
  - **Review leftovers:**
    - the remembered-Blocking predicate is written in two places (see Trigger);
    - `setHeight`'s unit loop has `fits`'s shape;
    - `terrain.test.ts` holds a third copy of `scripted` and `matchOf`.
  - **Unrelated, noticed:**
    - Under the full parallel `npm test` with coverage, the movement property and T41.2 hit the 5 s timeout. HEAD does too, plus the sim Worker test.
    - `run.test.ts`'s "act may return a Promise" test relies on a 1 ms timer firing before a 2 ms one created just before it, and failed once under load.
