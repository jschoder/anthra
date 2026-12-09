# 18 — Spawn & Morph

**What to build:** A unit can spawn new units through a Spawn Effect at an exact Position, and can morph itself into another UnitType in place. Both happen only when the new footprint fits. A morph keeps the UnitId, Traits, Flag assignment and any anchored Flag, and copies shared UnitState fields. A blocked morph next to a wall steers to its cell centre and tries again.

**Blocked by:** 17

**Status:** done

Reference: [spec](../spec.md) § Effects (Spawn, Morph), § UnitType, UnitTypeVisual, Unit (Traits). Map decisions 35, 42; ADR 0009, 0015, 0016.

- [x] Spawn Effect `{ typeId, position, heading?, traits? }`: emitter's faction, one fit check against units and Blocking cells, no search and no feedback; fresh highest UnitId, full Health, `initialState()`, Traits handed over or rolled
- [x] `morph?: UnitTypeId` self field resolved in the Effects phase at the unit's id slot, interleaved with Spawn Effects; a unit-block is refused per Tick
- [x] Morph result: new `initialState()` with same-named top-level fields copied; Health clamped (never raised), speed clamped, `repathPending` set
- [x] The unit container stays in ascending UnitId across spawns, morphs, Conversions and Deaths; a morph doesn't reinsert
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T22.5, T22.7, T26.5, T30.2, T35.1–T35.10, T42.3, T42.4

## Implementation notes

- **Decisions made here (open to the user's review):**
  1. **Morph runs at the head of its unit's slot**, before that unit's own Effects. The spec says "at the unit's own id slot, interleaved with Spawn Effects" and leaves the order inside the slot open.
     - So a unit's own Spawn into its new footprint is refused, and its own heal clamps to the new max.
     - A test pins the order. [35] could record it.
  2. **A morph into the unit's own type is applied like any other**, with no special case. In effect it only re-paths.
     - Limitation: a Behaviour that asks for it every Tick re-paths every Tick, so its stuck rule never fires.
     - A Neutral unit's `convertToNeutral` is different: 15 made that a no-op.
     - The alternative is a one-line no-op, which is one special case. I first wrote it; both reviewers flagged it as unasked for.
  3. **A Spawn joins its emitter's faction after commit**, so a unit converting in that Tick spawns Neutral units. This is the same rule as dropping damage.
     - An emitter at health 0 still spawns (15's decision 4).
     - A left-out `heading` is 0, as at Level load.
  4. **The wall-blocked Morph is a Behaviour pattern** ([35]): a `fitRadius` intent to the unit's own Cell, then the morph again on Arrived. The engine adds nothing; `fitRadius` exists since 08/10.
     - spec.md's line "A wall-block makes the unit steer…" reads like engine behaviour. [35] gives it to the Behaviour.
     - No refusal feedback exists. A Behaviour tells a wall from a unit only through its own Terrain memory (a sight-0 unit may not know the wall), or it simply tries the `fitRadius` move after any refusal.
     - No shared game helper (like `serveFlag`): 26 can add one when its Behaviours need it.
  5. **`units.lastId` is now in the state hash.** It names the next spawned unit's UnitId. Two states that differed only in it hashed equal, then diverged at the next Spawn. This gap predates 18; the spec review found it.
- **Effects phase** (`resolveEffects` in `src/sim/effects.ts`):
  - The kind filter is now a `switch` (15's review leftover). Terrain is still skipped (19).
  - For each emitter, in ascending UnitId: its morph, then its Effects in index order.
  - `fits(registry, state, p, r, self?)` is the one fit check (ADR 0009). It tests the live Grid with `hitsBlocking`, then every unit but `self` with `unitsOverlap`, brute force, units at health 0 included. Each check sees the Spawns and Morphs before it in the phase.
- **Spawn** (`spawn`):
  - The new unit gets `lastId + 1`, full health under the emitter's faction, `initialState()`, the handed-over Traits (copied) or `rollTraits(ranges, seed, id)` (the same draws as Level load), and nothing else set.
  - `insert` keeps the container ascending.
  - A refused Spawn changes nothing and uses no UnitId.
- **Morph** (`morph`):
  - It checks `fits` at the unit's Position, with the new radius, the unit itself aside. On success it sets `typeId`, then sets `state` to the new `initialState()`, overwriting each field the old state holds. The old state always holds exactly its type's fields, as results are shape-checked.
  - Health and speed are clamped to the new type's limits under the faction after commit. `repathPending` is set.
  - The unit is never reinserted. Flags need nothing, because the UnitId stays.
- **Tests:**
  - Scenario, new `test/scenario/spawn-morph.test.ts`:
    - **T35.7**: rolled Traits equal a Level-placed unit's with the same UnitId and seed; handed-over Traits (outside the type's ranges) and heading are kept exactly; a converting emitter spawns Neutral;
    - **T22.7** (two contesting spawns, a gone target, damage adding up);
    - **T35.6**: overlapping a unit or the emitter, penetrating a wall or the map edge, wholly off the map, each hashing as no Effect; touching a unit or a wall spawns;
    - **T35.1**, against the same run without the morph;
    - **T42.4**;
    - **T35.2**: health both ways, speed, and the unchanged intent re-planned for the new radius past a wall corner;
    - **T35.8**, **T35.9**;
    - **T35.3**: a walker leaves, the refused Ticks change nothing, and the morph lands on the first Tick the space is clear at the start of Effects;
    - **T35.4**, through the fixture pattern of decision 4;
    - **T35.5**, both orders, plus the morph-first order of decision 1;
    - **T30.2**.
  - Scenario, other files:
    - `fog.test.ts`: **T26.5**. A spawned Eye explores that Tick. A unit whose own result widens its sight dies that Tick and explores nothing.
    - `flags.test.ts`: **T22.5**. The anchor-death test is now tagged, and a morph test is added. The T23.2 test is tagged T22.5 for the "changes faction" half.
    - `behaviour-results.test.ts`: **T42.3** is its own `test.each`. The three trait rows moved there, and a below-0 case was added. The all-fields result now expects its morph and its Spawn.
    - `match.test.ts`: the hash covers the highest UnitId ever assigned.
  - Property, new `test/property/spawn-morph.test.ts`: **T35.10**. Random walls, 1–4 types, and a shared Behaviour that draws morphs, spawns within a cell of itself (while its faction has under 12 units) and moves. Every Tick for 30 Ticks is checked by brute force.
    - A counted run had 461 Spawns and 955 Morphs succeed, so the property isn't vacuous.
  - Mutation checks, each caught:
    - no Spawn fit check, or no wall half, or no unit half;
    - the morph fit with no self exclusion, or with no unit half;
    - no Morph fit check;
    - no health, speed or `repathPending` change;
    - no field copy, or every old field kept;
    - morph after the unit's Effects;
    - emitters in reverse order;
    - a morph reinserting the unit;
    - the refresh before Deaths.
- **Coverage:** the same as 17. SimCore has 100% lines and branches. In the full run, statements are 99.79%, from the `renderer-browser` copies of `match.ts` and `rng.ts`.
- **Limitations and follow-ups:**
  - The fit check scans every unit per Spawn and Morph. `UnitIndex` has no insert, and the phases are rare per unit. A cost only if many units spawn every Tick.
  - **For 19:** T48.3 holds through the container: a unit spawned earlier in the phase is in it at once.
  - **For 24:** a morph shows in views as the same UnitId with a new `typeId`.
  - **For 26:**
    - T35.11 (Tech-forced morph) is 26's.
    - Behaviours need [35]'s spawn rule: a condition that stops holding once the spawned unit shows in the view.
  - **Review leftovers:**
    - `spawn`'s unit literal repeats `placeUnits`'s, and `fits` repeats its overlap loop.
    - Morph's health and speed clamp repeats the Tech input's two lines.
  - **Unrelated, noticed:** a Conversion clamps health but not speed, while Tech changes and Morphs clamp both.

