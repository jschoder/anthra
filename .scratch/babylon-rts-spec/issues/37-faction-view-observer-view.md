# Player view & Observer view

Type: grilling
Status: resolved

## Question

What may each Player (human or AI) receive about the match? This came up during [24](24-faction-color-config.md). Each faction sees only its own Flags, and a Flag displays its kind and how many units are assigned to it. Other players must not receive that information directly.

## Answer

**Enforced at the data level** ([ADR 0011](../docs/adr/0011-players-receive-only-faction-view.md)).
- A Player, human or AI, receives only its faction's **Faction view**. Enemy flag data is never handed to it, so hiding enemy flags isn't something the Renderer has to remember to do.
- The Renderer draws only from a Faction view or from the Observer view, never from raw SimCore state. This changes [02](02-sim-render-split.md)/[30](30-sim-render-module-boundary.md)'s "the Renderer reads SimCore state".
- The AI observation API and the human Renderer get the same view. That keeps human/AI parity ([ADR 0010](../docs/adr/0010-indirect-control-doctrine-flags.md)) and means there is one filter, not two that can drift apart.

**Faction view**: everything one faction may know at a tick. It uses the same rules as the Behaviour view in [22](22-behavior-interface.md):
- own-faction units with every field;
- visible other-faction units with observable fields only (`id`, `typeId`, `factionId`, `position`, `heading`, `speed`, `health`), so never `flagAssignment`;
- explored cells only ([26](26-fog-state-representation.md)). Neutral has explored everything from tick 0 ([23](23-faction-ownership-model.md)); _(amended by [26](26-fog-state-representation.md): the faction's Terrain memory plus `isVisible(cell)`, with public `width`/`depth`)_
- own Flags, each with its **kind**, its **volume** and its live **assigned count** (the own units whose `flagAssignment` is that flag);
- own Doctrine and own Tech state.

The fuzzy **Quota** is not in the Faction view. The player sees what they asked for (volume) and what they got (assigned count), not the blend in between ([ADR 0010](../docs/adr/0010-indirect-control-doctrine-flags.md)).

The Behaviour view ([22](22-behavior-interface.md)) is the Faction view narrowed to the unit's own type's Doctrine, plus `tick` and `rng`. 22's interface is unchanged.

**Indirect inference is allowed.** An enemy may guess at Flags from visible units' observable fields, such as where they move. Only *direct* receipt is ruled out.

**Observer view**: the unfiltered all-factions view, including every faction's Flags.
- It belongs to no Player and accepts no inputs.
- Match config can't bind it to a Player, so no player-facing client can cheat with it.
- It is used for replays, spectating and debugging.

**New CONTEXT terms:** **Faction view**, **Observer view**. **Flag** is updated to say what it shows.

## Testing Decisions

Moved to [33](33-testing-strategy-scope.md#catalogue) as `T37.*`.

## Out of Scope

- How the Faction view is built, cached or diffed per frame: [30](30-sim-render-module-boundary.md).
- The visibility predicate and the explored-state representation: [25](25-fog-visibility-computation.md), [26](26-fog-state-representation.md).
- When Player inputs take effect relative to the tick phases (still open in map.md). _(Resolved by [30](30-sim-render-module-boundary.md): the next tick's Inputs phase.)_
- The Flag mesh and the layout of its info display.

## Amended by 29

[29](29-mesh-submesh-customization.md): visible other-faction units also carry `maxHealth`, which the engine derives from the owner's Tech state. The Renderer can then draw an enemy's fill (`health / maxHealth`) without the enemy's Tech state. Unit appearance reads Observable fields only, for every unit.
- Testing: T29.3 in [33](33-testing-strategy-scope.md#catalogue).

## Amended by 30

[30](30-sim-render-module-boundary.md) ([ADR 0012](../docs/adr/0012-simcore-in-web-worker.md)):
- The Faction view and the Observer view are pure serialisable data, posted in full every tick with the tick number.
- The view gains a `deaths` list: the Observable fields of units removed by Deaths this tick whose Cell is in the faction's end-of-tick Visible set (every death for the Observer view).
- Each AI Player runs in its own Worker in the browser, and gets the same messages as the human client.
- Testing: T30.5 in [33](33-testing-strategy-scope.md#catalogue).
