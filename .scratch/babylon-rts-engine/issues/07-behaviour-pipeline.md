# 07 — Behaviour pipeline

**What to build:** Every Tick, each unit's stateless Behaviour sees a start-of-Tick view and returns a BehaviourResult, and the engine commits all results only after every Behaviour has run. A scripted fixture Behaviour can evolve its UnitState over Ticks, reproducibly, and results don't depend on update order.

**Blocked by:** 05

**Status:** done (a3feffc)

Reference: [spec](../spec.md) § Behaviour interface and views, § Match API (Tick order), § Determinism rules. Map decisions 05, 22; ADR 0010.

- [x] `update(unit, view) → BehaviourResult` with no `dt`; every result field from the spec is typed, and results are validated (a malformed result throws)
- [x] One view-construction function, used for Behaviour views and Faction views: own units in full, other factions' units with Observable fields only (visibility filtering arrives in 11)
- [x] Tick skeleton with every named phase in spec order; phases built by later tickets are no-ops for now
- [x] Keyed RNG per (seed, Tick, unit, phase) with 32-bit integer hashing
- [x] Behaviour contract suite runs over every UnitType in the game registry (empty until 26) and in the fixture registry
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T22.1, T22.2, T22.6, T33.2

## Implementation notes

- **Interface** (`src/sim/behaviour.ts`):
  - `UnitType.behavior: Behaviour` with `update(unit: Readonly<ViewUnit>, view: BehaviourView) → BehaviourResult`.
  - `considerFlag` is left to 17, together with the `Flag` type.
  - The Behaviour gets its own unit from its faction's view, a copy that includes `maxHealth`.
  - Not generic: `state` is the untyped `UnitState` record, as in 05.
- **Result fields:**
  - `state`, `moveIntent` (`{ target, style: PathStyle, fitRadius? }` or null), `leaveFlag`, `completeFlag`, `convertToNeutral`, `morph`, `effects`.
  - The spec names no Conversion field, so `convertToNeutral?: true` was chosen to match `leaveFlag`.
  - Effects carry `kind: 'damage' | 'heal' | 'spawn' | 'terrain'`.
  - A field set to `undefined` counts as omitted.
- **Validation** (`validateResult`, called on each result in the Behaviours phase): throws `unit <id>'s result.<path>: expected …, got …`. It already covers the well-formedness rules that later tickets list, so those tickets only need to add tests named by catalogue ID:
  - 13 / T34.5: PathStyle `fogCost ≥ 1`, `dangerCost ≥ 0`, `crowdCost ≥ 0`.
  - 15 / T49.3: damage/heal `amount ≥ 1`, and `target` in `1..Units.lastId`. The new `lastId` getter returns the highest UnitId ever assigned. Dropping stale (dead) targets is still 15's.
  - 18 / T42.3: Spawn `typeId` in the registry; `position` as safe integers; `heading` in `0..HEADING_STEPS − 1`; a full set of `traits` in `0..TRAIT_MAX`, with no extras.
  - 19 / T48.5: terrain `cell` on the map and `height` 0 or 1.
- **Validation checks this ticket chose, not the spec** (change if they're wrong):
  - unknown fields throw at every level;
  - `morph` must name a registry key;
  - `fitRadius` must be an integer in `1..MAX_RADIUS` (it is a type's `collisionRadius`; spec 21 says only "integer");
  - a `moveIntent` target may be off the map (14 makes it Unreachable).
- **State shape check:**
  - "Shape" means exactly `initialState()`'s top-level names, each value plain data.
  - The value rule here allows `null` (like `flagAssignment`), though [18] doesn't list it.
  - Field types aren't compared, because a field that starts as `null` may later hold an id. So `{ count: 'x' }` passes for a numeric `count`.
- **Tick** (`createMatch().step`):
  - `state.tick++` comes first, so the Behaviour view's `tick` and the RNG key are the Tick being run. The views are built at the start of the Behaviours phase.
  - The phases built by later tickets are comments naming their ticket, in spec order.
  - Commit applies only `state`, as a `structuredClone` so that no Behaviour keeps a handle on sim state.
  - A malformed result throws before anything is committed. The Tick counter has already advanced by then.
- **Views** (`src/sim/view.ts`):
  - `ViewUnit` and `FactionView` moved here from match.ts (import-only edits elsewhere). `ObserverView` stays in match.ts.
  - `FactionView` = `{ tick, factionId, ownUnits, visibleOthers }`. Own units have every field plus `maxHealth`. Others have the Observable fields `id`, `typeId`, `factionId`, `position`, `heading`, `health`, `maxHealth`; `speed` comes with 08. Both lists are in ascending UnitId.
  - `buildFactionView(registry, state, factionId)` is the single construction function. Both `match.factionView` and the Behaviours phase use it, and the view is a deep snapshot.
  - `behaviourView(view, seed, unitId)` adds `rng`.
  - Every faction's view is built once per Tick, O(factions × units).
- **RNG:** `keyedRng(...key)` returns `rng(n)`, a uint32 equal to `keyedDraw(seed, RngPhase.Behaviour, tick, unitId, n)`. It is pure, so a Behaviour can call it any number of times. A draw index that isn't a safe integer throws.
- **State:**
  - `SimState { seed, tick, grid, factions, units }` and `loadSimState(registry, level, seed)` were split out of `createMatch`.
  - The world builder's `world()` and `behaviourInputs()` use them.
  - `behaviourInputs()` repeats the 3-line wiring of `runBehaviours`. T22.6 therefore runs at the Match seam, so the engine's own keying is what gets tested.
- **Fixtures:**
  - `Counter`: `count` + 1; `seen` = the sum of the own units' `count`s.
  - `Roller`: keeps draws 0–2.
  - `fixtureType` defaults to an inert Behaviour.
  - `deepFreeze` lives in `test/fixtures/freeze.ts`.
- **Tests:**
  - T22.1 permutes the Level's entries and compares by position after 1, 2 and 5 Ticks.
  - T22.6 is a Scenario test: an appended Roller; and two Rollers in one faction differ.
  - T22.2 is a Unit test over every fixture type.
  - T33.2 (`test/property/behaviour-contract.test.ts`) covers random grids up to 6×6, 0–3 player factions, units at distinct walkable cell centres, and a random seed and Tick. It runs over every game type (none until 26) and every fixture type. A moveIntent target must be on the map.
  - Mutation checks were run by hand: committing results one by one fails T22.1, a mutating Behaviour fails T22.2, `Math.random` fails T33.2, and keying RNG by faction fails the RNG scenario.
- **Follow-ups / review leftovers:**
  - The contract suite's worlds hold units at `initialState()` only. Revisit once 26 adds real types, e.g. by stepping a Match first.
  - The validation helpers (`fields`/`intIn`/`fail`) are now a fourth copy, after level.ts, unitType.ts and harness/config.ts.
  - The view types are split between view.ts and match.ts (`ObserverView`), with a type-only import cycle.
  - `validateRegistry` doesn't check that `behavior.update` exists; TypeScript does.
  - v8 statements are at 99.4 % (match.ts, rng.ts) with lines and branches at 100 %. Statements aren't gated.

