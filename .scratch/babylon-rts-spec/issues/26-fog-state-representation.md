# Fog of war: state representation & persistence

Type: grilling
Status: resolved
Blocked by: 25

## Question

Define how fog-of-war state is stored per faction: the visible/explored/hidden states, how "explored" persists after a unit leaves an area, and the data structure used (e.g. per-cell grid of visibility state).

## Inherited from 22

- Explored state also fogs the Grid: a Behaviour sees only cells its faction has explored ([22](22-behavior-interface.md)). The representation must answer "explored?" per faction and per cell.

## Inherited from 23

- Neutral (`FactionId 0`) starts with every Grid cell explored. Other factions' units are still subject to its visibility ([23](23-faction-ownership-model.md)).
- Per-faction state can be indexed by the dense, append-only `FactionId`.

## Inherited from 25

- The visible set is derived each tick and never stored ([25](25-fog-visibility-computation.md)). Only explored memory is state, updated from the visible set.
- **Explored terrain is a remembered snapshot and can go stale.** Each faction keeps its last-seen CellData for every cell it has explored. When terrain changes out of sight (e.g. an enemy digs a tunnel), the faction keeps the old data until it sees that cell again.
- This means the view's `grid` is the faction's remembered copy, not live CellData. That amends [22](22-behavior-interface.md)'s "explored cells only" and the Faction view in [37](37-faction-view-observer-view.md).
- **Open:** does Neutral's full-map knowledge ([23](23-faction-ownership-model.md)) stay live, or go stale like everyone else's after tick 0? _(Resolved below: it goes stale.)_

## Answer

**Terrain memory.** Each faction stores its **Terrain memory**: the last-seen `CellData` for every cell it has explored. An **Explored cell** is a cell with an entry. The visible set ([25](25-fog-visibility-computation.md)) is still derived and never stored. Terrain memory is the only fog state.
- It holds terrain only. There are no unit ghosts: an out-of-sight enemy is simply absent from the view. A Behaviour that wants to remember an enemy keeps it in its own `UnitState` (UnitId and Position refs are allowed by [18](18-unit-individual-value-schema.md)'s value rule). Ghosts are deferred until there are structures worth remembering.
- An entry is the `CellData` alone, with no `lastSeenTick`. That field can be added later without breaking anything, once terrain changes at runtime (map.md). _(Terrain now changes at runtime ([48](48-runtime-terrain-change.md)), which still adds no `lastSeenTick`.)_

**Refresh.** Terrain memory is updated from the visible set:
- once at load, before tick 0, from the placed units;
- at the end of every tick, after Deaths ([22](22-behavior-interface.md)), from the end-of-tick visible set.

Each refresh copies the live `CellData` of every visible cell into the entry. This keeps the invariant: **visible ⊆ explored**, and every visible cell's entry equals its live `CellData`. The Faction view after tick N and the Behaviour view at the start of tick N+1 therefore agree. A cell that changes out of sight keeps its old entry until it is seen again.
- Units spawned during Effects count toward that tick's end refresh. Units that died this tick don't, because the refresh comes after Deaths.
- Memory is faction-level, so a faction with no units keeps it. Conversion transfers no memory: the unit's sight just counts for its new faction from the next refresh.
- There is no shared vision (no alliances, [23](23-faction-ownership-model.md)).

**Neutral is seeded full, then goes stale.** At load, Neutral's Terrain memory is a full snapshot of the Grid. After that it follows the same refresh rule as every other faction, with no live special case.

**Bounds are public.** `width` and `depth` are in every Faction view from tick 0. An off-map lookup returns the Blocking sentinel for every faction, explored or not ([ADR 0002](../docs/adr/0002-out-of-bounds-cell-sentinel.md) unchanged).

**Accessor.** Terrain memory is a type distinct from `Grid`, so the live Grid can't stand in for it by accident:
```ts
cellAt(cell: Cell): CellData | null   // null = in-bounds, unexplored
                                      // off-map → the Blocking sentinel
```
Strict null checks force every Behaviour and the pathfinder to handle unknown cells.

**Visible set exposed.** The Behaviour view and the Faction view both get `isVisible(cell): boolean`, computed with 25's function and never stored. Readers can tell "visible now" from "explored, remembered", and the Renderer can draw three-state fog (unexplored / explored / visible).

**Storage.** Terrain memory lives on `Faction` (amends [23](23-faction-ownership-model.md)'s "fog in 26") as plain serialisable sim state. It is included in snapshots, and a replay reproduces it by re-running. The concrete layout (dense array, bitmap + data, …) is contract-only, the same way the broad phase is specified in [20](20-collision-unit-vs-unit.md).

**Amends:** [22](22-behavior-interface.md)'s `BehaviourView.grid` and [37](37-faction-view-observer-view.md)'s Faction view. Both now carry Terrain memory plus `isVisible`, instead of "explored cells only".

**New CONTEXT terms:** **Terrain memory**, **Explored cell**. **Faction view**, **Neutral** and **Visible set** are updated.

## Testing Decisions

Moved to [33](33-testing-strategy-scope.md#catalogue) as `T26.*`.

## Out of Scope

- Unit ghosts / last-seen enemy records.
- `lastSeenTick` or other staleness metadata.
- Whether the pathfinder routes on live terrain or on Terrain memory: [34](34-pathfinding.md).
- How the Renderer draws fog, and how views are built or diffed: [30](30-sim-render-module-boundary.md).
- The AI observation encoding of Terrain memory (map.md).
- Mechanisms that change terrain at runtime (map.md).

## Amended by 30

[30](30-sim-render-module-boundary.md): the view crossing to Players is pure serialisable data ([ADR 0012](../docs/adr/0012-simcore-in-web-worker.md)). Terrain memory and the visible mask travel as typed arrays. `cellAt` and `isVisible` are helpers on the receiving side, with the signatures above unchanged. The Renderer builds terrain geometry from Terrain memory only, so unexplored cells draw nothing, and it dims explored-but-not-visible cells through a per-cell fog texture. The look goes to [41](41-terrain-rendering-prototype.md), which splits that texture into per-chunk textures.
