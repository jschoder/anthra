# The pathfinder routes on Terrain memory, with fog costed, not hidden

The engine pathfinder routes each unit on its faction's **Terrain memory**, never on the live Grid. Unexplored cells are passable at a Behaviour-chosen `fogCost`, so units prefer known territory but can still head into fog ([34](../../issues/34-pathfinding.md)). A unit's `path` is an own-unit field in the Faction view, so a path built on live terrain would hand the Player the layout of unexplored cells and break [ADR 0011](0011-players-receive-only-faction-view.md).

## Considered options

- **Live Grid, with `path` hidden from the view**: rejected. It breaks "own units in full", and units would still visibly beeline through unexplored corridors, so the map leaks anyway.
- **Unexplored = Blocking**: rejected. Every target beyond the fog edge would be Unreachable, and nothing would ever explore.
- **Unexplored = normal cost**: rejected. Units would take direct lines into the unknown instead of staying in known territory.

## Consequences

- Routes can be wrong. A wall discovered in fog, or a stale memory, triggers a re-path. Neutral starts with full memory but goes stale too ([26](../../issues/26-fog-state-representation.md)).
- `Unreachable` means unreachable as far as the faction knows.
- Runtime terrain change (e.g. digging) works without extra rules: a newly opened cell re-paths nearby units once it is seen.
- Any future engine-side movement aid (flow fields, shared searches) must take the same input, or it reopens the leak.
