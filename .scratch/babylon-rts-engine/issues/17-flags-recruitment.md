# 17 — Flags & Recruitment

**What to build:** A Player places, replaces and removes Flags (Attack, Guard, Persuade, Explore). Each Flag recruits nearest-unassigned units first through `considerFlag`, at most one per Tick, up to its Quota. Serving units head for the anchor and roam within `FLAG_ROAM_RANGE`. A unit may leave its Flag or complete it. Only the owning faction ever sees its Flags.

**Blocked by:** 15, 16

**Status:** done

Reference: [spec](../spec.md) § Factions, Neutral, Tech state, Doctrine, Flags, § Behaviour interface and views, § Further Notes. Map decisions 22, 23, 37, 44; ADR 0010.

- [x] Flag inputs: Cell anchors on a known cell only; Guard alone may anchor to an own unit; one Flag per anchor per faction (placing another replaces it with a fresh `FlagId`); Neutral can't place Flags
- [x] `FlagId` monotonic and global; FactionIds and FlagIds never reused
- [x] Recruitment phase with a Quota contract (from volume and army size, provisional formula marked as such until Map ticket 54)
- [x] `leaveFlag` and Flag completion applied at commit; a Flag dying clears all its assignees; a to-Neutral Conversion kills Flags anchored to the unit
- [x] Faction view shows own Flags with kind, volume and live assigned count; the Observer view shows all Flags
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T22.3, T22.4, T23.2, T23.3, T23.6, T37.1, T37.3, T37.5, T44.1–T44.4

## Implementation notes

- **Decisions made here (open to the user's review):**
  1. **Provisional input formats** (until Map 54), in `src/sim/match.ts`:
     - `{ kind: 'placeFlag', flagKind, volume, anchor: Cell | UnitId }`;
     - `{ kind: 'removeFlag', flagId }`.
     - Removing a FlagId the faction doesn't hold is invalid, like any bad input. Headless, an AI acts on the view from the end of the last Tick, so its Flag can't die before the input lands; the browser drops it.
  2. **Provisional volumes and Quota** (until Map 54), in `src/sim/flags.ts`:
     - `FlagVolume` is `Low | Mid | High`.
     - `flagQuota(volume, armySize)` is `base + ⌊armySize / per⌋`, with (base, per) of (1, 10), (2, 5) and (4, 3). Army size is the faction's unit count.
     - Map 22 writes `flagQuota(volume, faction)`, but the Faction record holds no units, so the function takes the count. If 54 needs more than army size, the signature changes.
  3. **Anchors:**
     - A Cell anchor must be on the map and explored by the faction. A known Blocking cell is allowed: its units end Unreachable and roam.
     - A UnitId anchor must be a live unit of the faction, and the Flag a Guard.
  4. **considerFlag's view** (the user's choice):
     - It is its faction's view, built at the faction's first ask in the phase, so it is the faction's state at the start of the phase. Draws are keyed by (seed, Recruitment, Tick, unit, FlagId).
     - Limitation: a later Flag's ask doesn't show this phase's earlier recruits in the view (their `flagAssignment`, the Flag's `assigned`). The engine's candidate order uses live state.
  5. **Serving a Flag** (the user's choice) is a shared provisional game helper, `serveFlag(unit, view, style)` in `src/game/serveFlag.ts`. It returns null while the unit serves no Flag.
     - It heads for the anchor's Cell (a unit anchor's Cell, as it moves) until within `FLAG_ROAM_RANGE` or Unreachable.
     - It then picks a random Cell within range each time a move ends. That Cell is on the map, not the unit's own, and not known to block, so the targets keep changing. Explore completes instead.
     - It is stateless, and the user chose to keep it so. Accepted limitations, for 26: a recruit already within range roams at once (an Explore one completes at once), and so does an idle recruit still holding an old Unreachable.
  6. A `considerFlag` that answers anything but a boolean throws: `unit U's considerFlag(flag F): expected a boolean, got …`.
  7. Flags recruit by faction, then FlagId, not globally by FlagId as Map 22 words it. The two are the same, since factions share no candidates, views or draws.
  8. The Observer view gains Flags only, not Tech or Doctrine (16's decision 6 left that open).
- **State:**
  - `Faction.flags` holds the live Flags in ascending FlagId. A Flag is `{ id, factionId, kind, volume, anchor }`.
  - `SimState.lastFlagId` is hashed. The Flags are hashed with the factions.
- **Phases:**
  - **Inputs** (`src/sim/inputs.ts`):
    - `checkInput` now takes `state`, so each check sees the inputs applied before it.
    - Place kills the faction's Flag on the same anchor (`sameAnchor`), then appends one with `++lastFlagId`.
    - Remove kills the Flag.
  - **Recruitment** (`recruit` in `src/sim/flags.ts`), for each Flag below `flagQuota`:
    - Candidates are its own units except the anchor unit and its assignees. Unassigned units come first, then those of other Flags, each by squared distance to the anchor point, then UnitId.
    - It asks one at a time until one accepts. A Flag at or over its Quota asks nobody.
  - **Commit:**
    - `completeFlag` kills the unit's Flag. A later assignee then finds none, so the Flag dies once.
    - `leaveFlag` releases the unit.
    - A Conversion kills the Flags anchored to the unit, then clears its assignment as before.
  - **Deaths:** Flags anchored to a dead unit die.
  - `killFlags(state, dies)` is the one way a Flag dies. It removes the Flag and releases its units, and skips the unit scan when none died.
- **Views:**
  - `FlagView` is a Flag plus its live `assigned` count, built by `flagViews`.
  - `FactionView.flags` holds the faction's own Flags.
  - `ObserverView.flags` holds every faction's, by faction, then FlagId.
- **Behaviour interface:**
  - `considerFlag(unit, flag, view)` is required.
  - `behaviourView(view, typeId, rng)` takes its rng, and `RngPhase.Recruitment` is new.
  - `cellAt` takes `Pick<FactionView, 'bounds' | 'memory'>`. Before, a Behaviour couldn't call it on its own `BehaviourView` (its `doctrine` differs).
  - `checkedCell` is exported. `FLAG_ROAM_RANGE` = 4 lives in `flags.ts`; the engine never reads it.
- **Fixtures:**
  - `fixtureType` takes a `FixtureBehaviour`, and a left-out `considerFlag` declines. Inline test Behaviours stay unchanged.
  - Two property-test Behaviours were adjusted.
- **Tests:**
  - Scenario, `test/scenario/flags.test.ts`:
    - placing, removal and T37.5 (the Observer view holds every faction's Flags);
    - invalid inputs, each dropped under `'drop'` and thrown by default: **T44.1**, **T23.3**, an unexplored, off-map or malformed anchor, an unknown kind or volume, a removal of a FlagId not held;
    - **T22.3**: one per Tick and per Flag, nearest first; a decline moves on; unassigned before assigned; at Quota and over it (the army shrinks) asks nobody;
    - considerFlag's view and draws; a non-boolean answer;
    - **T44.2** (and removal releasing units), **T22.4**, **T44.3** (two completers; an unassigned one changes nothing), **T23.2**;
    - anchor death at Deaths, untagged: T22.5 is 18's, with morph;
    - **T23.6**;
    - **T44.4**: Attack, Guard (on a Cell and on a unit), Persuade, and Attack on a Blocking Cell roam; Explore completes on arrival and on Unreachable.
  - Unit:
    - `view.test.ts`: **T37.1**, **T37.3**, and the Flags snapshot.
    - `match-config.test.ts`: **T37.5**, binding faction 1 plus an Observer entry is a load error.
  - Existing tests adjusted: the view literals gain `flags: []`.
  - Mutation checks, each caught:
    - unassigned-first;
    - the one-per-Tick break;
    - the Quota ignored, or compared with `===`;
    - `completeFlag`, `leaveFlag`, Conversion and Deaths kills skipped;
    - no assignee release;
    - no replacement, or replacement across factions;
    - every Flag in a Faction view;
    - a non-Guard unit anchor, or an unexplored Cell, accepted;
    - Explore roaming;
    - roaming out of range, onto the same spot, or before the approach;
    - Recruitment draws not keyed by FlagId.
- **Coverage:**
  - SimCore has 100% lines and branches.
  - In the full run, statements are 99.78%. The `renderer-browser` project's Chromium copies of `match.ts` and `rng.ts` add two unmatched statements on function headers whose bodies run in every test. It is 100% without that project, and the gate doesn't cover statements.
- **Limitations and follow-ups:**
  - `isVisible` still takes a `FactionView`, so a Behaviour can't call it on its `BehaviourView`. The same one-line widening as `cellAt` fixes it; left out here as unrelated.
  - `serveFlag` uses draw 0 of `view.rng`, so a Behaviour that also uses draw 0 gets the same number.
  - T23.3 holds through 16's "Neutral has no inputs" check, and T37.5's binding half through `validateConfig`'s 1..N check. There is no Observer-specific code, and none is needed.
  - **For 18:** a morph keeps the UnitId, so anchors and assignments need nothing. Tag T22.5 there.
  - **For 21:** views carry each Flag's `anchor`. A unit anchor's position is in `ownUnits` (or the Observer view's `units`).
  - **For 26:**
    - Behaviours call `serveFlag` and declare `considerFlag`.
    - T44.4 extends over the game types.
    - T42.7 covers the sociability and charisma directions of `considerFlag`.
  - **Review leftovers:**
    - `typeof anchor === 'number'` appears in three places;
    - the assigned count is computed in both `recruit` and `flagViews`;
    - a new input kind still touches four places.
