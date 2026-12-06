# Starting-unit placement format

Type: grilling
Status: resolved

## Question

How does a level say which units exist at tick 0: which `UnitTypeId`, which Faction, where, and facing which way? [08](08-level-content-scope.md) put starting units into the level format, and [14](14-grid-cell-data-structure.md) left them out as a gap. Everything they depend on ([17](17-unittype-config-schema.md), [18](18-unit-individual-value-schema.md), [23](23-faction-ownership-model.md), [42](42-behaviour-attributes.md)) has since landed.

## Points to settle

- **Where it lives:** in the level JSON next to the Grid, or in the Match config ([31](31-headless-cli-harness.md)). Recommended: the level, so a level is playable on its own and a Replay's embedded level carries it.
- **Faction mapping:** a level is written before a Match config binds Players. How does a level's faction reference match a config's `factions[].id`? Options: the level declares faction slots (`0` = Neutral plus `1..N`) and the config must bind exactly those; or the config maps level slots to ids. What happens when they don't match (load error, per the strict style of [14](14-grid-cell-data-structure.md))?
- **Position units:** sub-unit `Position`s, or Cells placed at their centre. Recommended: `Position` in sub-units, which is exact and the same as a Spawn Effect.
- **Heading default:** `0` ([18](18-unit-individual-value-schema.md)), or explicit.
- **Order and UnitIds:** placed units get ascending `UnitId`s in file order. Confirm that this order is the only thing that fixes their ids.
- **Starting Flags, Doctrine or Tech** in the level: recommended none; Players set those.
- Prefer a design with no new special cases. A limitation is acceptable if it avoids one.

## Inherited

- [18](18-unit-individual-value-schema.md): placement supplies `typeId`, `factionId`, `position` and an optional `heading`. It cannot set `health` or `state`; SimCore sets id, full health and `initialState()`.
- [17](17-unittype-config-schema.md) / [ADR 0013](../docs/adr/0013-unittype-registry-injected.md): `UnitTypeId` is the one unit-type field in placement JSON. An id missing from the match's registry is a load error.
- [20](20-collision-unit-vs-unit.md), [21](21-collision-unit-vs-height1-cell.md), [ADR 0009](../docs/adr/0009-units-never-overlap.md): overlapping placements, or ones that penetrate a Blocking cell, throw at load.
- [23](23-faction-ownership-model.md): levels may place Neutral units (faction `0`).
- [26](26-fog-state-representation.md): Terrain memory is refreshed once at load from the placed units.
- [42](42-behaviour-attributes.md): placed units always roll their Traits, so the format carries none.

## Out of Scope

- Level authoring tools (map.md, "Out of scope").
- Win conditions tied to starting units.

## Answer

Resolved 2026-12-06 (grilling with the user).

- **Starting units live in the level JSON**, next to the Grid, as [08](08-level-content-scope.md) said. A level is playable on its own, a Replay's embedded level carries them, and one level serves many Match configs.
- **Same FactionId in both files, exact match.** The level declares its number of player factions, N. A placed unit's `factionId` is a real `FactionId`, `0` (Neutral) to N. The Match config must bind exactly `1..N` ([31](31-headless-cli-harness.md)), or it's a load error. There is no mapping table.
- **Position in sub-units:** `{ x, z }` integers, as a Spawn Effect ([35](35-morph-runtime-spawn.md)). Several small units may share a cell. The load fit checks ([20](20-collision-unit-vs-unit.md), [21](21-collision-unit-vs-height1-cell.md)) reject bad spots.
- `heading` is optional with default `0`, as [18](18-unit-individual-value-schema.md) already says.
- **UnitIds in file order:** the k-th entry of the level's unit list gets `UnitId` k ([18](18-unit-individual-value-schema.md): ids start at 1). So the file order fixes ids, Trait rolls ([42](42-behaviour-attributes.md) keys them by `UnitId`) and tick order. Reordering entries changes all three. That's harmless because a Replay embeds the level.
- **A level may set starting Tech state and Doctrine per faction**, for asymmetric scenarios. Their shapes come from [53](53-tech-tree-contents.md) and [54](54-doctrine-params-flag-volumes-quota.md). Until then, a faction a level leaves out starts with baseline Tech and default Doctrine. This is initial faction state, not a `Player input`: nothing is stamped, and the Replay carries it in its embedded level. It applies before units are placed, so placed units start at full `maxHealth` under the starting Tech. Starting Flags are not allowed: Flags come only from inputs.
- **Neutral included, uniformly:** the starting-state section covers factions `0..N` alike. This amends [23](23-faction-ownership-model.md): Neutral starts from the level's Tech state and Doctrine (baseline and default if left out), then never changes them, since no Player drives it.
- **No extra load rules:** a level with N = 0 (Neutral only) loads, and its config binds no factions. A declared player faction with no starting units loads too. "Binds exactly `1..N`" already covers both.
- **File shape:** flat additions to [14](14-grid-cell-data-structure.md)'s object, using arrays rather than id-keyed maps:

```json
{
  "width": 64, "depth": 64, "cells": [[{ "height": 0 }]],
  "playerFactions": 2,
  "startingState": [{ "factionId": 0, "tech": "…", "doctrine": "…" }],
  "units": [{ "typeId": "tank", "factionId": 1, "position": { "x": 2500, "z": 3500 }, "heading": 1024 }]
}
```

  `startingState` is optional, and so are `tech` and `doctrine` in each entry (shapes from [53](53-tech-tree-contents.md) and [54](54-doctrine-params-flag-volumes-quota.md)). `heading` is optional.
- **Load errors** (strict, as [14](14-grid-cell-data-structure.md)): an unknown field, a unit `factionId` outside `0..playerFactions`, a `startingState` entry outside `0..playerFactions` or two entries for one faction, an unknown `typeId` ([17](17-unittype-config-schema.md)), and a Match config that doesn't bind exactly `1..playerFactions`. Overlap and wall penetration still throw ([20](20-collision-unit-vs-unit.md), [21](21-collision-unit-vs-height1-cell.md)).
- No ADR: the format is cheap to change before any levels exist. CONTEXT: new term **Level**.

## Testing Decisions

Moved to [33](33-testing-strategy-scope.md#catalogue) as `T46.*`.
