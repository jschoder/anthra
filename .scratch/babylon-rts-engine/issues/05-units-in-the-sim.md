# 05 — Units in the sim

**What to build:** A Level can place starting units. They appear in the Observer view with UnitIds in file order, their type's starting UnitState, full Health and rolled Traits. A registry or Level that breaks the engine's bounds fails at load.

**Blocked by:** 01

**Status:** done (e8a90b8)

Reference: [spec](../spec.md) § UnitType, UnitTypeVisual, Unit, § Level and Match config, § Movement and collision (predicates). Map decisions 17, 18, 20, 21, 34, 42, 46; ADR 0004, 0005, 0009, 0013, 0016.

- [x] `UnitType` record and injected registry, with a string-valued `UnitTypeId` enum per registry; load asserts on `collisionRadius` (1–450), `MAX_STEP`, `PROBE_STEP` and `accel · ALIGN_SAFETY ≤ 500 − collisionRadius`
- [x] Fixture registry: inert blocker, and types with configurable radius, weight and sight
- [x] `Unit` as plain serialisable data with every common field from the spec; a `Map<UnitId, Unit>` container in ascending UnitId
- [x] Level `units` entries and optional per-faction `startingState` (Tech state as opaque plain data, Doctrine), applied before placement
- [x] Traits rolled as a 3-draw bell from `traitRanges` with keyed RNG
- [x] Unit-vs-unit and unit-vs-Blocking-cell predicates; overlapping placements throw at load
- [x] Units are included in the Observer view and the state hash
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T33.3, T46.1, T46.3, T46.4, T20.1, T20.2, T20.3, T21.1, T21.2, T21.3, T21.6, T34.4, T42.1, T42.2, T42.6, T30.1

## Implementation notes

- **Level format:**
  - `units` is a required field; a Level with none says `"units": []`. The spec marks only `startingState`, `tech`, `doctrine` and `heading` optional. `levels/demo.json` and the world builder (`levelJson(rows, playerFactions, units)`) were updated.
  - `heading` is a binary angle, an integer `0..HEADING_STEPS − 1`. There is no degree conversion.
  - The loaded `Level.startingState` is indexed by FactionId `0..playerFactions`. A faction or field the JSON leaves out gets `BASELINE_TECH` / `DEFAULT_DOCTRINE` (both `{}`, marked provisional in `src/sim/faction.ts`).
  - Doctrine is opaque plain data like Tech. Ticket 16 gives it its per-type shape.
  - `loadLevel` checks only structure. A missing UnitType and the fit checks need the registry, so `createMatch` runs them.
- **`createMatch` load order:** config → `validateRegistry` → factions (deep copies of the starting state) → placement in file order.
  - Each placement checks, in this order: an unknown `typeId` (own keys only, so `toString` is unknown), wall penetration (off-map included), then overlap with every earlier unit (brute force, O(n²)).
  - Errors name `level.units[k]` and, for overlaps, the other entry.
  - The wall check runs first, so unit-pair maths only ever sees on-map positions. A placement within 450 of ±2⁵³ throws `Position.x must be a safe integer` rather than the penetration message.
- **UnitType** (`src/sim/unitType.ts`):
  - Fields: `id`, `collisionRadius`, `weight`, `sightRange(unit, faction)`, `maxHealth(faction)`, `initialState()` and `traitRanges`.
  - `maxSpeed` (08) and `behavior` (07) are left to their tickets; the extension-point comment names them. `sightRange` is present but not validated yet (11).
  - `validateRegistry` checks:
    - `id` equals its registry key;
    - `collisionRadius` is an integer in `1..MAX_RADIUS`;
    - `weight` is an integer ≥ 1;
    - `alignOk`;
    - every catalogue trait has an integer range `0 ≤ min ≤ max ≤ TRAIT_MAX`;
    - registry-wide, `checkStepBounds(MAX_STEP, PROBE_STEP, min radius)`. An empty registry passes.
  - The registry type is still `Record<string, UnitType>`. The per-registry `UnitTypeId` enum is a convention: `FixtureUnitTypeId` in tests, and the game's arrives with 26.
- **Constants** (`src/sim/movement.ts`, tuning values):
  - `MAX_STEP` = 150, so every radius must be ≥ 76.
  - `PROBE_STEP` = `MAX_STEP`.
  - `ACCEL_K` = 250 with `accel(weight) = max(1, ACCEL_K / weight)`, so weight 1 is illegal at any radius.
  - `ALIGN_SAFETY` = 2.
  - `MAX_RADIUS` = 450 is in `unitType.ts`.
- **Unit** (`src/sim/unit.ts`):
  - Fields: `id`, `typeId`, `factionId`, `position`, `health`, `heading`, `traits`, `flagAssignment` (null) and `state`.
  - `UnitState` is an untyped record. `typeId` is a plain string, with no per-type discriminated union yet.
  - `Heading`, `HEADING_STEPS` and `FlagId` live here for now (08 and 17 may move them).
- **Container:** `createUnits()` → `{ byId: ReadonlyMap, insert }`. It tracks the last inserted id, so a removed last unit's id can't come back.
- **Traits:**
  - `rollTrait(range, [d1, d2, d3])` is the pure formula.
  - `rollTraits(ranges, seed, unitId)` draws `keyedDraw(seed, RngPhase.Traits, unitId, n) % 1001` for n = 3·traitIndex + 0..2, in catalogue order. The modulo bias is negligible.
  - `keyedDraw` (`src/sim/rng.ts`) is the minimal keyed RNG. 07 extends it with Tick for Behaviour rolls.
- **Collision** (`src/sim/collision.ts`):
  - `unitsOverlap(a, ra, b, rb)` and `circleHitsCell(p, r, cell)` are the pure predicates.
  - `hitsBlocking(grid, p, r)` reads the cells under the circle's bounding box through `cellAt`.
- **Views and hash:**
  - The Observer view gains `units`: a `structuredClone` of every unit in ascending UnitId. Faction views are unchanged (07, 11).
  - `Hasher.plain(value)` feeds canonical JSON (object keys sorted) as char codes. The state hash now covers the faction states (Tech, Doctrine) and every unit, so fields added later are hashed automatically.
- **Fixtures:**
  - `FixtureUnitTypeId.Blocker` is the inert type.
  - `fixtureType(id, fields)` builds configurable types. Defaults: radius 250, weight 20, sight 0, `maxHealth` 100, state `{}`, full trait ranges (`FULL_TRAIT_RANGES`).
- **Tests:**
  - T20.3 calls `checkStepBounds` directly, because the constants are module constants. Nothing checks that load passes `PROBE_STEP` and not `MAX_STEP` as its second argument.
  - T34.4 tests `alignOk` at the bound for several weights. It also loads a registry at the bound, using a weight found from the constants so that the bound is a legal radius.
  - "The game registry loads" passes trivially until 26.
  - T42.6's "adding another unit" appends a unit. At level load every unit draws 12 times, so a sequential stream would pass too. A Spawn mid-Match (18) can test the keying more strongly.
  - T20.1 and T21.2 use r = 17 (8² + 15² = 289 = r², 12² + 12² = 288 = r² − 1). At a face, r² − 1 is reachable only at r = 1.
  - v8 reports statements at 99 % (two `const x = create…()` lines whose lines are covered). Statements aren't gated.
- **Follow-ups:**
  - The value rule ([18]) is not enforced. `maxHealth()` / `initialState()` results and starting Tech/Doctrine are stored unchecked, and `Hasher.plain`'s JSON turns NaN/Infinity into `null` and drops functions.
  - Review smells left as they are:
    - the integer-range helper is duplicated in `level.ts` and `unitType.ts`;
    - `checkStepBounds`'s parameters exist only for the test;
    - the traitRanges check could move to `traits.ts`;
    - small test helpers (`load`, `at`, `human`) are redefined per file.
  - `test/scenario/run.test.ts:113` (not touched here) is flaky, failing about 1 run in 3: it races two `setTimeout`s 1 ms apart.
