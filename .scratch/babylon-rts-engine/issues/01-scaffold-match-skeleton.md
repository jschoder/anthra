# 01 — Scaffold & Match skeleton

**What to build:** The walking skeleton of SimCore. A Level holding only a Grid loads into `createMatch(registry, level, config, seed)`, steps Tick by Tick, and shows its Grid and current Tick in `observerView()`. A full-state hash is taken every Tick. `npm test` runs every Vitest project and the SimCore coverage gate from the first commit.

**Blocked by:** None — can start immediately

**Status:** done (952f786)

Reference: [spec](../spec.md) § Determinism rules, § Coordinates and Grid, § Level and Match config, § Match API, § Testing Decisions. Map decisions 13, 14, 31, 33, 46; ADR 0001, 0002, 0013.

- [x] TypeScript project; one `npm test` runs Vitest 4 projects `unit`, `scenario`, `property`, `harness`, `renderer-node`, `renderer-browser` (Chromium via Playwright) and enforces 100% line+branch v8 coverage on SimCore
- [x] fast-check wired through `@fast-check/vitest`; failures print their seed
- [x] SimCore imports nothing from Babylon.js (checked automatically)
- [x] `Position` (sub-units), `Cell`, `cellOf`, `centerOf`, float→sub-unit rounding half away from zero
- [x] `Grid`, `CellData`, `Height`, `Grid.cellAt` with the shared off-map sentinel (height 1)
- [x] Strict Level JSON loader for the Grid and `playerFactions` (throws, never coerces)
- [x] Match config with one Player binding per player faction `1..N`, validated against the Level
- [x] `createMatch` / `step` / `observerView`, with the Tick counter and a deterministic integer state hash
- [x] Test world builder from grid strings (string k = X, character m = Z)
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T13.1–T13.8, T14.1–T14.3, T46.2, T46.5, T24.2

## Implementation notes

- The state hash is taken on demand (`match.stateHash()`), not inside `step`. The caller takes it every Tick or every `HASH_INTERVAL` Ticks ([31]: views and hashes are pulled).
- `cellAt(grid, cell)` is a free function, because the Grid is plain data.
- `positionFromWorld` / `worldOf` (float ↔ Position) live in `src/renderer/coords.ts`. SimCore keeps only `roundHalfAwayFromZero`.
- SimCore's `MatchConfig` holds only `factions`. Level, seed and `maxTicks` belong to the harness config file (02).
- The Level loader rejects unknown fields. So `units` / `startingState` fail to load until 05 adds them.
- `npm test` needs Playwright's Chromium: run `./setup.sh` once.
