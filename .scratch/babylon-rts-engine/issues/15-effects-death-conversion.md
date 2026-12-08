# 15 — Effects, death & Conversion to Neutral

**What to build:** Behaviours can damage and heal units through Effects, resolved in (emitter id, index) order. A unit at 0 Health still moves and blocks for the rest of the Tick and is removed in Deaths. Factions that saw it die get it in their view's `deaths` list. Neutral never deals damage, and a unit's Behaviour may convert it to Neutral.

**Blocked by:** 14

**Status:** done

Reference: [spec](../spec.md) § Effects, § Factions, Neutral, Tech state, Doctrine, Flags, § Behaviour interface and views. Map decisions 18, 23, 30, 49; ADR 0005.

- [x] Effects phase for damage and heal `{ target, amount }`: well-formedness checked, stale targets dropped silently, heal clamped to MaxHealth
- [x] Damage Effects from Neutral emitters are dropped, including one emitted in the Tick its unit converts
- [x] Deaths phase at the end of the Tick; no view ever shows a unit at Health 0; `deaths` list limited to the end-of-Tick Visible set
- [x] Conversion to Neutral as a self field at commit: clamps Health, clears `flagAssignment`, sets `repathPending`, keeps UnitId and Traits
- [x] Movement never changes Health
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T20.7, T23.1, T26.6, T30.5, T30.6, T34.17, T42.5, T49.1, T49.2, T49.3, T49.5

## Implementation notes

- **Decisions made here (open to the user's review):**
  1. **`deaths` uses the view's own Visible set.**
     - The Visible set is computed after Deaths, as the Terrain memory refresh uses it.
     - So a faction's lone unit that dies is not in its own faction's `deaths`: nothing of the faction sees its Cell.
     - Spec-literal, but [30] reads "vanished" as "left sight", which an own unit can't do. For 23: such a unit vanishes with no Corpse.
  2. **`deaths` entries carry health 0.** [30] defines them as Observable fields, Health included. T30.6 ("no unit in any view") covers the unit lists only, as its test notes.
  3. **A Neutral unit returning `convertToNeutral` changes nothing.**
     - Conversion is "a unit changing faction" ([23]), and Neutral → Neutral changes none.
     - Applied as a Conversion, it would re-path every Tick. That resets `blockedTicks` every Tick, so the stuck rule would never fire. (Code review finding.)
  4. **An emitter at health 0 still deals its Effects.** It is no special case: [49] says a unit at 0 "still exists" until Deaths. Two units can kill each other in one Tick.
  5. **The Observer view gains `deaths` too, with every death** ([37]).
- **Effects phase** (`resolveEffects` in `src/sim/effects.ts`, between commit and Pathing):
  - It walks the committed results in ascending emitter UnitId, then each result's Effects in index order.
  - Damage floors at 0. Heal clamps to the target's `maxHealth` under the target's own faction.
  - A target id not in the container (it died in an earlier Tick) is dropped.
  - Damage is dropped when the emitter's `factionId` is Neutral after commit.
  - Spawn and terrain Effects are skipped (tickets 18, 19).
  - Well-formedness was already checked by `validateResult` (07). `Units.lastId` keeps a removed unit's id, so a dead id stays "assigned".
- **Commit** (`match.ts`) now takes `(registry, state, results)`. Conversion to Neutral:
  - sets `factionId` to `NEUTRAL` (new constant in `config.ts`);
  - clamps health to the type's Neutral `maxHealth`, never raising it;
  - clears `flagAssignment` and sets `repathPending`.
- **Deaths** (`removeDead` in `match.ts`, after Movement):
  - Every unit at health 0 is snapshotted with `observable(viewUnit(…))` into `SimState.deaths`, which replaces last Tick's list, then removed with the new `Units.remove`.
  - `SimState.deaths` is hashed, because the next Tick's Behaviour views read it.
- **Views** (`view.ts`):
  - `FactionView.deaths` is `state.deaths` filtered by the view's Visible set.
  - The new `observable()` helper and a `seen` closure now also serve `visibleOthers`.
- **Tests:**
  - Scenario, `test/scenario/effects.test.ts`:
    - T49.1: a heal clamps to the target's faction max, not the emitter's.
    - T49.2: both emitter orders, plus index order within one emitter.
    - T49.3: a stale id hashes the same as no Effect. Its throw half has the highest UnitId dead, so `lastId` must survive removal.
    - T23.1: a Neutral emitter, and one converting that Tick; a Neutral heal still applies.
    - Mutual kill.
    - T49.5: a mover rams a hostile unit, and both keep full health on every Tick.
    - T30.5: faction 2 sees one of two deaths; faction 1 (all dead) and Neutral see none; the Observer sees both; the next Tick's Behaviour view lists them; the next Tick's end lists none.
    - Conversion: the health clamp applies at commit, before that Tick's damage, and never raises.
    - T42.5.
  - Scenario, other files:
    - `collision.test.ts`, T20.7: a no-kill control run finds the first rejected Tick. Killed in that Tick, the blocker gives the same mover state, is gone at its end, and the mover passes the next Tick. Rejection isn't every Tick, since the mover creeps between rejections.
    - `fog.test.ts`, T26.6.
    - `match.test.ts`: the last Tick's deaths change the state hash.
    - `pathing.test.ts`, T34.17 at the Match seam via `pushAgainstBlocker`, which now returns the unit after:
      - the clear and reset;
      - Conversion re-paths;
      - Neutral → Neutral doesn't;
      - a converted unit re-paths round a wall only Neutral knows.
  - Property, `test/property/deaths.test.ts`, T30.6: random brawlers damage, heal and convert. Every Behaviour, Faction and Observer view is checked for 31 Ticks.
  - Existing tests adjusted:
    - view literals gain `deaths: []`;
    - behaviour-results' all-fields result now converts, so its damage is dropped;
    - T34.13's expectations read `blockedTicks` from the returned unit.
  - Mutation checks, run by hand; each caught as listed:
    - no Conversion `repathPending`: T34.17;
    - Deaths before Movement: T20.7;
    - no Deaths: T30.6;
    - `deaths` not hashed: the hash test;
    - Neutral re-conversion applied: the Neutral test.
- **Limitations and follow-ups:**
  - `flagAssignment` clearing is untested until Flags exist. T23.2 (17) also kills Flags anchored to the converting or dying unit.
  - **For 16:**
    - The next Tick's Behaviour views filter `deaths` by the start-of-Tick Visible set.
    - That equals the previous end-of-Tick set only while nothing between the two changes sight.
    - A Tech input changing `sightRange` would.
  - **`maxHealth` is not checked.** A type returning 0 (or a non-integer) breaks T30.6 at load: the unit is placed at 0. `sightRange` has a checked wrapper; `maxHealth` could get one.
  - **Review leftovers:**
    - `registry[t].maxHealth(factions[f])` now appears three times (view, effects, commit);
    - `scripted` exists in three test files, and the inline one-shot Killer type in three;
    - `resolveEffects` filters kinds with an `if`, to become a `switch` when 18 and 19 add Spawn and terrain;
    - `NEUTRAL` isn't adopted by the existing literal 0s (`path.ts` danger, `loadSimState`), nor by the Renderer's own `NEUTRAL`;
    - `seen` repeats `isVisible`'s index maths;
    - T34.8's stale half still calls `pathUnits` below the seam.
