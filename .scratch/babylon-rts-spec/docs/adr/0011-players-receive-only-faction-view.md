# Players receive only their Faction view; the Renderer never reads raw SimCore state

A Player, human or AI, receives only its faction's **Faction view**. That view is fog-filtered by the same rules as the Behaviour view: own units in full, visible others with observable fields only, explored cells, and only the faction's own Flags. The Renderer draws only from a Faction view or from the unfiltered, input-less **Observer view** (replays, spectating, debugging). It never draws from raw SimCore state. Enemy information, such as another faction's Flags or which flag a unit serves, is never handed to a player-facing client ([37](../../issues/37-faction-view-observer-view.md)).

## Considered options

- **Display-level hiding**: the Renderer reads full SimCore state and simply doesn't draw enemy flags. This is simpler, but it was rejected for two reasons. The human client would still hold the hidden data. And the AI observation API would need its own separate filter, so there would be two filters that can drift apart.
- **Strict for the AI only**: filter the AI's observation and let the local human Renderer draw from full state. Rejected because it breaks human/AI parity ([ADR 0010](0010-indirect-control-doctrine-flags.md)).

## Consequences

- [30](../../issues/30-sim-render-module-boundary.md)'s boundary is a view, not SimCore state. The human Renderer, the AI observation and the Behaviour view all share one filter.
- Replays and spectating need the Observer view explicitly. Match config must never bind it to a Player.
- Going back to display-level hiding later would mean re-plumbing the Renderer's input and re-deriving the AI API's filter.
