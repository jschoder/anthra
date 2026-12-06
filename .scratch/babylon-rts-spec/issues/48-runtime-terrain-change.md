# Runtime terrain change

Type: grilling
Status: resolved

## Question

How does terrain change during a Match (e.g. digging a tunnel)? Today `Height` is load-time data ([14](14-grid-cell-data-structure.md)) and no Effect changes terrain, but several tickets already expect it: fog recomputes against the current Grid, Terrain memory can go stale, and Pathing re-plans on memory changes.

## Points to settle

- **Mechanism:** a terrain Effect (e.g. set Height of a Cell) emitted by a Behaviour, or something else. Its place in the Effect order ([22](22-behavior-interface.md)), and whether it belongs in the Effect catalogue ([49](49-effect-catalogue-combat.md)).
- **Raising terrain under units:** a cell that becomes Blocking while a unit overlaps it would break [ADR 0009](../docs/adr/0009-units-never-overlap.md). Refuse it with a fit check (like Morph and Spawn), or something else.
- **Lowering terrain:** unblocking is the common change ([34](34-pathfinding.md)). Confirm that nothing beyond the existing memory refresh and `repathPending` is needed.
- **Height tiers:** whether a change is only 0 ↔ 1, or any `Height`.
- **Terrain memory:** whether `lastSeenTick` is needed now ([26](26-fog-state-representation.md) left it addable).
- **Renderer:** how a change looks ([41](41-terrain-rendering-prototype.md) deferred it); the chunk dirtying already covers the rebuild.
- Prefer a design with no new special cases. A limitation is acceptable if it avoids one.

## Inherited

- [14](14-grid-cell-data-structure.md): `CellData = { height }`, strict load.
- [25](25-fog-visibility-computation.md): visibility is evaluated against the current Grid each tick.
- [26](26-fog-state-representation.md): memory keeps the last-seen CellData and goes stale out of sight.
- [34](34-pathfinding.md) / [ADR 0014](../docs/adr/0014-pathfinder-routes-on-terrain-memory.md): routes on memory; a nearby memory change sets `repathPending` (except unexplored→walkable).
- [41](41-terrain-rendering-prototype.md): a chunk is rebuilt when a cell in it changes in Terrain memory.

## Out of Scope

- Which units dig, and what it costs (game content).

## Answer

Resolved 2026-12-06 (grilling with the user).

- **A terrain Effect:** a Behaviour emits `{ cell, height }`, resolved in the Effects phase in (emitter id, index) order like every Effect ([22](22-behavior-interface.md)). There's no new channel. Who may dig, and how fast, is up to the Behaviour (e.g. a counter in `UnitState`). The kind joins the catalogue in [49](49-effect-catalogue-combat.md).
- **Raising under a unit is refused:** one fit check, the same as Spawn and Morph ([35](35-morph-runtime-spawn.md)). If any unit's circle penetrates the cell (any faction, any health), the Effect does nothing and gives no feedback. The Behaviour may retry. [ADR 0009](../docs/adr/0009-units-never-overlap.md) holds, with 0 new special cases.
- **Only heights 0 or 1** (dig or fill). Any other value is a malformed result and throws. A later height-tier ticket widens it. The fit check runs when the new height is 1.
- **Bounds only:** an off-map target is a malformed result and throws. The engine checks no range, so how far a unit reaches is its Behaviour's contract, checked by the contract suite ([33](33-testing-strategy-scope.md)).
- Follows from existing rules, no new decision: several terrain Effects on one cell in a tick apply in (emitter id, index) order, so the last one wins. Each fit check sees the state at that point in the Effects phase, including earlier Spawns and Morphs ([35](35-morph-runtime-spawn.md)). Fog and memory pick the change up at the end-of-tick refresh ([26](26-fog-state-representation.md)), and Pathing re-plans next tick through `repathPending` ([34](34-pathfinding.md)).
- **No `lastSeenTick` yet.** Nothing needs it, and a per-cell int would add about 4 MB per tick at 1024² to every view ([47](47-view-size-huge-maps.md)). It stays additive ([26](26-fog-state-representation.md)).
- **Look: a rise or sink tween.** A cell whose Terrain memory changed between two views, and that is in the viewer's Visible set in **both** of them, tweens: its block top moves between floor level and the full block height ([41](41-terrain-rendering-prototype.md): 1.0) over `TERRAIN_TWEEN_MS` of sim time (placeholder 500 ms, eased, tuned later). Pause and game speed apply, as for the Corpse ([40](40-death-visual-sink.md)).
  - Any other memory change swaps instantly: one found later, or one whose cell only came into sight this tick. The fog fade already softens those. It's the same idea as the Corpse rule: animate only what the viewer saw happen.
  - The chunk is rebuilt to the new state at once ([41](41-terrain-rendering-prototype.md)). The moving block is drawn on its own until the tween ends, so neighbours' faces follow the new state immediately. The terrain shader discards world Y < 0, as the unit shader does, so a sinking block next to a void edge stays hidden.
  - Tweening cells sit in a Renderer list, like the fading cells of 41.
- No ADR: every rule here reuses an existing one (Effects, the fit check of [ADR 0009](../docs/adr/0009-units-never-overlap.md), the memory refresh). No new CONTEXT terms.

## Testing Decisions

Moved to [33](33-testing-strategy-scope.md#catalogue) as `T48.*`.
