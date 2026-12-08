# 11 — Fog in SimCore

**What to build:** Each Faction sees only its Visible set, computed every Tick from cell-based Sight ranges and Line of sight, and remembers terrain in its Terrain memory. `factionView(id)` and every Behaviour view are fog-filtered: other factions' units appear only where their Cell is visible, and terrain only as remembered.

**Blocked by:** 07

**Status:** done (762bbaf)

Reference: [spec](../spec.md) § Fog, § Behaviour interface and views, § Factions, Neutral, Tech state, Doctrine, Flags. Map decisions 04, 25, 26, 29, 37; ADR 0011.

- [x] `sightRange` validation; Euclidean disc from the unit's Cell centre; the brute-force Line-of-sight predicate is the spec, and any fast algorithm equals it
- [x] Visible set derived every Tick from start-of-Tick state, never stored
- [x] Terrain memory on the Faction, refreshed at load and at the end of every Tick; Neutral seeded with the full Grid
- [x] View exposes `cellAt(cell) → CellData | null`, `isVisible(cell)`, public map bounds and `maxHealth` for visible others; these helpers work on the pure-data view on the receiving side
- [x] `factionView(id)` built by the shared view-construction function
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T22.8, T23.4, T25.1–T25.9, T25.11, T26.1, T26.4, T26.7, T26.8, T29.3, T37.2

## Implementation notes

- **Visible set** (`src/sim/fog.ts`, user decision: brute force only, no faster algorithm):
  - `visibleSet(registry, state, factionId)` returns a `Uint8Array` mask, with Cell (i, j) at `i * depth + j`. It is derived on every call and never stored.
  - For each own unit, it takes the disc `di² + dj² ≤ R²` around `cellOf(position)`, clamped to the map.
  - Two cheap shortcuts that give the same result:
    - repeated (cell, R) observers are skipped ([25]: "they can share one computation");
    - cells already visible skip the Line-of-sight check.
  - `sightRange` is called with the live unit, as `maxSpeed` is. It throws `unitTypes.<id>.sightRange: expected an integer ≥ 0, got <v>`. This repeats `maxSpeed`'s validator in movement.ts, which was left untouched.
  - **Line of sight** (`lineOfSight`, private):
    - Candidates are the cells under the ray's cell bounding box. That set is exact: no other closed square can touch the ray, and off-map cells never can.
    - It skips the origin cell, the target cell and non-Blocking cells.
    - Test, in doubled coordinates: the ray touches a square unless all four corners lie strictly on one side of the line (signed area). Bounding-box overlap already holds by construction, so this is the only test needed.
- **Terrain memory** (`TerrainMemory` in `src/sim/faction.ts`):
  - It is `{ heights, explored }`, two `Uint8Array`s indexed like `PackedGrid`, held on `Faction.terrainMemory`.
  - Unexplored heights stay 0, so they leak nothing.
  - Typed arrays were chosen over `(CellData | null)[][]` so that a view copy is a `slice()`, which matters at 1024². The spec leaves the layout open ("contract-only").
  - Cost: `stateHash` strips `terrainMemory` from `hasher.plain(factions)` and feeds both arrays through `hasher.int`. The memory isn't JSON round-trippable; `SimState` already holds a `Map`.
  - `loadSimState` seeds Neutral with `packGrid(grid).heights` and all cells explored, and starts every other faction empty. It then runs `refreshTerrainMemory`, which is the load refresh.
  - `step` runs the refresh after the Deaths slot.
- **View** (`src/sim/view.ts`):
  - `FactionView` gains:
    - `bounds { width, depth }`, the public map bounds;
    - `memory: TerrainMemory`, a copy;
    - `visible`, the mask.
  - Other factions' units are included only if their `cellOf(position)` is visible, and are cloned only then.
  - `memory` is the same type as on the Faction and is not a `PackedGrid`. So it can't be passed to `packedCellAt` or the Renderer's `terrainAccessor`, which would read unexplored cells as floor (review fix).
  - Receiving-side helpers are free functions on the pure-data view:
    - `cellAt(view, c)`: off-map gives `OFF_MAP` (now exported from grid.ts); unexplored gives `null`; otherwise the remembered height.
    - `isVisible(view, c)`: off-map is false.
  - The helper name `cellAt` matches grid.ts's live `cellAt(grid, c)`. The parameter types differ, so they can't be swapped by accident.
- **Tests:**
  - Unit:
    - `test/unit/fog.test.ts` covers T25.1–T25.8 and T26.4, through `world()`, `buildFactionView` and `isVisible`/`cellAt`.
    - `test/unit/view.test.ts` covers T22.8, T29.3 (the other faction's tech marker is absent from the view's JSON) and T37.2 (exact Observable key set).
  - Scenario (`test/scenario/fog.test.ts`):
    - T23.4;
    - T25.11: Neutral sight 0 vs 3 gives different masks and equal hashes over 20 Ticks;
    - T26.8: equal Observer views with different hashes; and two runs with equal faction views Tick by Tick;
    - plus a test with no ID: a cell stays explored after the unit leaves.
  - Property (`test/property/fog.test.ts`):
    - T25.9 compares `visibleSet` with an oracle that is the spec taken literally. It checks every Blocking cell on the Grid and in an off-map ring, using an exact-fraction Liang–Barsky clip that is independent of the production signed-area test.
    - T26.7 covers every cell, the off-map ring included.
    - T26.1 runs wandering sighted units for 30 Ticks.
  - Fixtures: `eyeRegistry` (`Eye0`..`Eye6`) and `MAX_EYE_SIGHT` in `test/fixtures/registry.ts`. `deepFreeze` skips typed arrays, because `Object.freeze` throws on them. T22.2 and T33.2 still catch writes through their clone comparison.
  - Existing tests adjusted:
    - the view scene's Counters get sight 1;
    - the movement "sees speed" test gets sight 9;
    - match.test's Faction-view test spells out the full view.
  - Mutation checks run by hand:
    - no target exclusion: T25.3, T25.4 and T25.9 fail;
    - strict touch: T25.4, T25.5 and T25.9 fail;
    - bounding box one column short: T25.5 and T25.9 fail;
    - no step refresh: T26.1, T26.8 and the stays-explored test fail;
    - no Neutral seed: T23.4, T25.11 and T26.4 fail;
    - memory not hashed: T26.8 fails;
    - transposed `isVisible` index: T26.7 and T26.1 fail.
- **Limitations and follow-ups:**
  - Cost is about R⁴/2 cell reads per observer. It is computed about 3× per faction per Tick: Behaviour views, the refresh, and the Player view. Fine up to R ≈ 10; revisit when 26 sets sight ranges (fallback: a supercover walk or shadowcasting, checked against T25.9).
  - 16: an Inputs-phase Tech change that raises sight makes that Tick's Behaviour views visible ⊄ explored (`cellAt` null on a visible cell) until the end refresh.
  - One Behaviour view per faction is shared, shallowly, by all of its Behaviours. Its typed arrays are therefore shared and writable, like the view's plain objects before this ticket. Only the T22.2/T33.2 clone comparisons catch a writing Behaviour.
  - Review leftovers:
    - the `i * depth + j` index maths repeats across fog.ts, view.ts and grid.ts;
    - the `at`/`eye` test helpers have different signatures in different test files;
    - T26.7 is close to a tautology (the view's mask is `visibleSet`), but it does check the indexing and off-map;
    - Observer view and Renderer unchanged (12).
