# 16 — Player inputs: Doctrine & Tech state

**What to build:** Players steer between Ticks. A Player input arriving during Tick N (a Doctrine change or a Tech state decision; Flags come in 17) is applied in Tick N+1's Inputs phase in a fixed order and stamped for the Replay. A Tech change immediately brings the faction's units within their new limits. Invalid inputs are dropped in the browser and abort a headless run.

**Blocked by:** 02, 07

**Status:** done

Reference: [spec](../spec.md) § Match API (Inputs phase), § Factions, Neutral, Tech state, Doctrine, Flags, § Further Notes (contracts without content). Map decisions 22, 23, 30, 31, 43; ADR 0010.

- [x] Inputs phase ordered (factionId, arrival order) in the browser and (factionId, index) headless; every applied input stamped with its Tick in the Replay
- [x] Doctrine per faction × UnitType, with its shape declared by the type; Tech state as opaque plain data; both visible only in the faction's own view
- [x] A Tech change, including a revert, clamps that faction's units at once
- [x] Provisional Doctrine and Tech content is marked provisional (Map tickets 53, 54 replace it)
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T30.3, T30.4, T31.8, T31.11, T23.5

## Implementation notes

- **Decisions made here (open to the user's review):**
  1. **Provisional input formats** (until Map 53/54), in `src/sim/match.ts`:
     - `{ kind: 'tech', tech }` replaces the faction's whole Tech state, which must be plain data.
     - `{ kind: 'doctrine', typeId, doctrine }` replaces the faction's whole Doctrine for one UnitType.
     - A single-parameter change or a Tech "step" would need a new format, decided by 53/54.
  2. **`UnitType.defaultDoctrine()` declares the shape**, the same way `initialState()` does for UnitState:
     - its exact top-level names, each value plain data;
     - value types aren't compared, so `{ stance: 'x' }` passes where the default has `stance: 0`;
     - per-parameter directions (T42.8) are left to 26, which will extend the declaration.
  3. **`step(inputsByFaction, onInvalid = 'throw')`**, with `'drop'` for the browser.
     - The spec's `step` has one argument. Dropping stays in the Inputs phase, as [30] says.
     - 17's Flag inputs depend on state that earlier inputs change (a remove, then the same remove again), so a pre-filter outside the phase can't decide them.
  4. **A headless invalid input ends the run like an AI throw** ([31]).
     - SimCore throws `InvalidInputError` carrying `factionId`. `runMatch` puts the faction in the end reason, so the CLI prints "faction N's AI failed".
     - Unlike an AI throw, there is no final checkpoint: the Tick had already begun.
  5. **The Behaviour view's `doctrine` is narrowed** to the unit's own type's Doctrine ([22], [37]).
     - `BehaviourView` is `Omit<FactionView, 'doctrine'>` plus `doctrine` and `rng`. `behaviourView` now takes the unit, not its id.
  6. **The Observer view is unchanged**: no Tech or Doctrine. The ticket says "only in the faction's own view". 17 adds Flags to the Observer view and could add both if wanted.
  7. **A Tech change also clamps `speed`** to the new `maxSpeed`, as Morph does: [23]/CONTEXT say "brought back within their new limits". Every applied Tech input clamps, even one that changes nothing, with no special case.
  8. **Starting Tech must be plain data, and starting Doctrine is checked against the registry**, both in `createMatch`, with the same checks inputs use. A level's `doctrine` maps UnitTypeIds to full Doctrines; a type it leaves out starts at its default.
- **Inputs phase** (`applyInputs` in the new `src/sim/inputs.ts`, first in `step`):
  - It runs the factions in ascending FactionId, whatever order the Map is in, and each faction's inputs in array order. Each input is checked, then applied, one at a time.
  - **Invalid** means any of these:
    - a faction outside `1..playerFactions` (Neutral never changes its state, [46]);
    - not a plain record, an unknown `kind`, or an unknown field;
    - Tech that isn't plain data;
    - Doctrine for no registry type, or not in that type's shape.
  - Errors read `faction F's inputs[k].…: expected …, got …`.
  - **Doctrine**: `faction.doctrine[typeId]` = a clone.
  - **Tech**: `faction.tech` = a clone. Then each of the faction's units gets `health = min(health, maxHealth)` and `speed = min(speed, maxSpeed)`. Health is never raised.
  - `movement.ts`'s validated `maxSpeed` is now exported.
- **State:**
  - `Faction.doctrine` is a `Record<UnitTypeId, Doctrine>` over every registry type. `DEFAULT_DOCTRINE` is gone.
  - A level's left-out Doctrine is `{}` (no type), and each type then gets its own default.
  - Both Tech and Doctrine were already in the state hash.
- **Validation helpers:**
  - `behaviour.ts` gains `sameShape`, now shared by UnitState and Doctrine.
  - It exports `fields`, `plainData`, `unitTypeId` and `fail` for `inputs.ts` and `loadSimState`.
- **Views:** `FactionView` gains `tech` and `doctrine`, the faction's own and deep-copied.
- **Harness** (`run.ts`):
  - Inputs are stamped after `step` returns, with the Tick it returned, as `structuredClone` copies. A failed Tick's inputs are not stamped, and an AI that later changes what it returned can't change the Replay. (Spec review finding.)
  - `replay` uses strict `step`.
- **Browser** (`simWorker.ts`, `protocol.ts`):
  - New message `{ type: 'inputs', factionId, inputs }`. It queues the inputs per faction in arrival order, and the next Tick takes the queue with `'drop'`.
  - An `inputs` message doesn't reschedule the timer. `clock.wait()` counts from the last `due`, so rescheduling from now would put the next Tick off; inputs every < 100 ms would stall the clock.
  - There is no sender yet. 25's AI Workers post these.
- **Fixtures:**
  - `fixtureType` gets `defaultDoctrine: () => ({})`.
  - The `Slow` AI also takes `params.inputs`, keyed by view Tick, and `ms` defaults to 0.
- **Tests:**
  - Scenario, `test/scenario/inputs.test.ts`:
    - **T30.3**: in the Match, the Behaviour of the Tick an input is given in already sees it; through `runMatch`, an answer to view 2 is stamped 3 and first shows in view 3.
    - **T30.4**: a list of invalid kinds, each mixed with valid inputs under `'drop'`, hashes the same as the valid ones alone. Under the default each throws, naming its faction and index.
    - **T23.5**: lowering clamps faction 1 only; a revert raises `maxHealth`, not health; two changes in one phase each clamp.
    - Also:
      - the speed clamp;
      - per faction × type Doctrine, and own-only views;
      - the view is a snapshot;
      - ordering (ascending factions, whatever the Map order);
      - the headless invalid-input end reason, plus Replay copies;
      - the level load errors.
  - Harness, `run-replay.test.ts`:
    - **T31.8**: Slow returns a valid input at view 1 and an invalid one at view 3. Exit 1, "faction 2's AI failed at tick 3", the end reason names faction 2, and only the tick-2 input is stamped.
    - **T31.11**: two Slow AIs with two inputs each. Run with the delays both ways, the Replays (config aside) are identical, the order is (tick, factionId, index), and both `replay` cleanly.
  - Chromium, `sim-worker.test.ts`: tagged **T30.4** as well. While paused, a valid, an invalid and a valid input arrive; the next Tick's view shows the last valid one, and the Worker raises no error.
  - Existing tests adjusted:
    - the Faction-view literal gains `tech` and `doctrine`;
    - the behaviour-view equality narrows `doctrine`;
    - the hash tests use a registry with a Doctrine field (Doctrine now covers every registry type, so the hash registry must stay the full fixture one);
    - level tests expect `{}` for a left-out Doctrine.
  - Mutation checks, run by hand; each caught as listed:
    - no faction sort: the ordering test;
    - no health clamp, or a clamp across factions: T23.5;
    - no speed clamp: the speed test;
    - `'drop'` throwing: T30.4;
    - only the first faction applied: T30.4;
    - Inputs after Behaviours: T30.3 and the Doctrine test;
    - Tech not cloned into the view: the snapshot test;
    - Neutral accepted: the Neutral throw test.
- **Limitations and follow-ups:**
  - **Sight changes within the Tick** (from 11 and 15). A Tech input that changes `sightRange` takes effect in the Inputs phase, so that Tick's Behaviour views:
    - can show visible cells that aren't explored (`cellAt` null on a visible cell) until the end refresh;
    - filter `deaths` by the new Visible set, not by the end-of-Tick set the deaths happened under.
    The Player's views, pulled after the Tick, are correct. Accepted with no new phase (no special case); a Map follow-up if Behaviours need the invariant inside a Tick.
  - **The browser stamps nothing.** `step(…, 'drop')` doesn't report what it dropped. A browser Replay (T45.1 in 25 compares stamped inputs) needs `step` to return the applied inputs, or the Worker to record them.
  - **For 17:** Flag inputs join the `PlayerInput` union and `checkInput`'s switch. Their state-dependent checks (anchor exists and is own, Cell known) go in `checkInput`, which may then need `state`.
  - **For 26:** Doctrine directions with the shape, for T42.8. Game types must declare `defaultDoctrine()`.
  - **Review leftovers:**
    - `checkInput` calls `fields` twice (once to read `kind`);
    - check and apply branch on `kind` separately, since every check must finish before anything applies;
    - the Doctrine and Tech checks are called both from `loadSimState` and from `inputs.ts`;
    - `behaviour.ts` now exports generic validation helpers. A shared `validate.ts` would end the four copies noted in 07.
