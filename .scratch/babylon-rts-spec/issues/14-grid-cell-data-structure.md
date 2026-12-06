# Grid/Cell data structure & level-data input format

Type: grilling
Blocked by: 13
Status: resolved

## Question

Define the concrete data structure for the grid and its cells (dimensions, per-cell height value, any other per-cell metadata) and the external input format a level is supplied in, per the "data structure only" decision in [08](08-level-content-scope.md).

## Answer (summary)

`Grid` is `{ width, depth, cells: CellData[][] }`, where `cells[i][j]` holds a `CellData` (currently just `{ height: Height }`, with room left for future fields) and matches [13](13-coordinate-system.md)'s `Cell(i, j)` indexing. `Height` is a distinct non-negative-integer type (open-ended, not just 0/1). The external level format is plain JSON mirroring this shape exactly. `Grid.cellAt(cell: Cell): CellData` is the only accessor; out-of-bounds lookups return a shared "off-map" sentinel (`height = 1`) instead of throwing, so edge-probing collision/fog code never special-cases the map boundary. Load-time validation throws hard on any malformed input. Full spec below.

## Problem Statement

Ticket 08 fixed that a level's grid/cell data is an external input, not something this spec generates — but it didn't define the concrete shape of that data, either in memory or on disk. Every downstream consumer (collision's height-1 blocking check in [21](21-collision-unit-vs-height1-cell.md), fog line-of-sight in [25](25-fog-visibility-computation.md)) needs a single, unambiguous `Grid`/`Cell` contract to build against, and a level author/loader needs a concrete file format to actually supply that data.

## Solution

A `Grid` is an explicit `{ width, depth, cells }` structure: `width`/`depth` are stored fields (not derived from array shape), and `cells` is a 2D array of `CellData` objects indexed to match [13](13-coordinate-system.md)'s `Cell(i, j)` convention. `CellData` currently carries a single field, `height: Height` — `Height` being its own non-negative-integer type, kept open-ended rather than a strict boolean, since [10](10-collision-resolution-policy.md)/[21](21-collision-unit-vs-height1-cell.md) already talk about "height-1 cells" as if height were a real scale, not a flag. The external level format is JSON, isomorphic to the in-memory shape, loaded with strict validation (throw on any malformed input) and no silent recovery. `Grid.cellAt(cell)` is the sole read accessor; calling it with an out-of-bounds `Cell` never throws — it returns a shared sentinel `CellData` with `height = 1`, making the area beyond the map edge behave as an implicit wall.

## User Stories

1. As the collision system ([21](21-collision-unit-vs-height1-cell.md)), I want `Grid.cellAt(cell).height` to tell me a cell's blocking height without needing bounds-checks first, so that edge-of-map collision checks are no different from interior checks.
2. As the fog-of-war line-of-sight computation ([25](25-fog-visibility-computation.md)), I want neighbor-cell probing near the map boundary to just work via the out-of-bounds sentinel, so that I don't need special-cased edge logic duplicated across every consumer.
3. As a level author, I want to hand-author or generate a level as a plain JSON file with `width`, `depth`, and a `cells` array, so that I can version-control and diff test levels without a custom binary format or extra tooling.
4. As the level loader, I want strict validation at load time (row/column counts matching declared dimensions, non-negative integer heights), so that a malformed level file fails loudly at load time instead of corrupting a deterministic training run silently.
5. As a future engineer adding a new per-cell attribute (e.g. a resource marker), I want `CellData` to already be an object type with a marked extension point, so that adding the field is additive, not a breaking rename of a bare `number[][]`.
6. As a developer reading collision/fog code, I want `Height` to be its own type distinct from plain numbers, so that a cell's height can never be silently swapped with an unrelated integer (a unit attribute, a loop index, `width`/`depth`) at a call site.

## Implementation Decisions

- **`Height`**: a distinct nominal type wrapping a non-negative integer. Open-ended (not restricted to 0/1) — `0` = flat/ground, `1` = the current collision-blocking threshold per [10](10-collision-resolution-policy.md)/[21](21-collision-unit-vs-height1-cell.md); higher values are reserved for future terrain tiers.
- **`CellData`**: `{ height: Height }`. This is the *only* field for now — a `// TBD` comment marks the extension point for future per-cell fields (decorative terrain type, resources, etc.), none of which are designed for yet.
- **`Grid`**: `{ width: number, depth: number, cells: CellData[][] }`. `cells[i][j]` matches [13](13-coordinate-system.md)'s `Cell(i, j)` — outer index = X/width, inner index = Z/depth. `width`/`depth` are explicit stored fields, not derived from `cells.length`/`cells[0].length`, so validation and every other system (camera framing in [15](15-camera-projection-framing.md), fog in [25](25-fog-visibility-computation.md)/[26](26-fog-state-representation.md)) have a cheap, unambiguous read without touching array internals or assuming a non-empty grid.
- **Accessor**: `Grid.cellAt(cell: Cell): CellData` is the sole read API — no per-field convenience shortcuts (no `heightAt`). Callers read `.height` off the returned `CellData` directly; a targeted shortcut can be added later if profiling ever justifies it.
- **Out-of-bounds lookups**: `cellAt` never throws for a `Cell` outside `[0,width) × [0,depth)`. It returns a shared, hardcoded "off-map" `CellData` sentinel with `height = 1`, making the area beyond the map edge an implicit, permanent wall. This is a deliberate trade-off — recorded as [ADR 0002](../docs/adr/0002-out-of-bounds-cell-sentinel.md) — that lets collision ([21](21-collision-unit-vs-height1-cell.md)) and fog ([25](25-fog-visibility-computation.md)) neighbor-probing logic treat edge cells exactly like interior cells, with no boundary special-casing.
- **Module placement**: `Grid`/`Cell`/`CellData`/`Height` live in SimCore — pure data plus pure lookup logic, no Babylon.js dependency, per [02](02-sim-render-split.md).
- **External file format**: plain JSON, isomorphic to the in-memory shape: `{ "width": number, "depth": number, "cells": CellData[][] }`. Chosen over YAML or a custom text format because it's the zero-dependency default in a TypeScript project and keeps the loader a straight parse-and-validate step rather than a translation layer with its own mapping rules.
- **Load-time validation**: strict — throws on any malformed input (a row/column count that doesn't match the declared `width`/`depth`, a negative or non-integer height, missing fields). No clamping, padding, or other silent recovery; a bad level file is a bug in the input to fix, not something the loader should paper over, consistent with the project's existing fail-loud posture (fixed-point positions in [13](13-coordinate-system.md), block/reject collision in [10](10-collision-resolution-policy.md)).

## Testing Decisions

Moved to [33](33-testing-strategy-scope.md#catalogue) as `T14.*`.

## Out of Scope

- Starting-unit placement (which units, owned by which faction, at which starting positions) — ticket 08's summary mentions "starting units" as part of the level format, but no ticket currently defines this, and it depends on the `UnitType`/`Unit`/faction-ownership schemas ([17](17-unittype-config-schema.md), [18](18-unit-individual-value-schema.md), [23](23-faction-ownership-model.md)) landing first. Flagged as a gap in [map.md](../map.md) — a new ticket is needed. _(Resolved by [46](46-starting-unit-placement.md): starting units live in the level JSON. See "Amended by 46" below.)_
- The exact collision algorithm that consumes `height`/the out-of-bounds sentinel ([21](21-collision-unit-vs-height1-cell.md)) and the fog line-of-sight algorithm that consumes it ([25](25-fog-visibility-computation.md)) — this ticket defines the data they read, not the algorithms themselves.
- Any future second `CellData` field (terrain type, resources, etc.) — deliberately left as a `// TBD` marker, not designed for now.
- World↔cell coordinate math itself (corner-indexing, fixed-point positions) — fixed by [13](13-coordinate-system.md); this ticket only consumes that contract.

## Further Notes

- The out-of-bounds sentinel decision (implicit wall at the map edge, rather than throwing) is recorded as [ADR 0002](../docs/adr/0002-out-of-bounds-cell-sentinel.md) since it's a real trade-off that [21](21-collision-unit-vs-height1-cell.md) and [25](25-fog-visibility-computation.md) will be built assuming, and would otherwise look surprising to a future reader.
- New vocabulary from this ticket (`Grid`, `CellData`, `Height`, `width`, `depth`) has been added to [CONTEXT.md](../CONTEXT.md) alongside the existing `Cell`/`Position` entries from ticket 13.

## Amended by 13

[13](13-coordinate-system.md): load-time validation also throws on `width` or `depth` outside `1–4096` (per side), which keeps every sub-unit product exact as a plain JS number. `Cell` components are nominal types like `Height`, built only through `cell(i, j)`, which throws on a non-safe-integer; `cellAt` therefore never sees a fractional index.

## Amended by 46

[46](46-starting-unit-placement.md): the level JSON also holds `playerFactions`, an optional `startingState` (per-faction Tech state and Doctrine) and `units` (starting units). The strict validation covers them too.

## Amended by 48

[48](48-runtime-terrain-change.md): `height` may change at runtime, through a terrain Effect that sets a cell to 0 or 1. A raise is refused when a unit penetrates the cell.
