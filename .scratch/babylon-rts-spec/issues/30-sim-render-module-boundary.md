# Sim/render module boundary & interface

Type: grilling
Status: resolved

## Question

Define the concrete interface between SimCore and Renderer from the split decided in [02](02-sim-render-split.md): what data crosses the boundary each tick/frame, and how the renderer samples sim state without coupling back into it.

## Inherited from 22

- Unit container/storage is decided here. The Behaviour view needs only lookup by `UnitId` and iteration in ascending `UnitId` ([22](22-behavior-interface.md)).

## Inherited from 24

- The Renderer keeps, per unit, the last drawn `factionId` and the state of its conversion colour tween. Where that state lives is decided here ([24](24-faction-color-config.md)).

## Inherited from 37

- The Renderer never reads raw SimCore state. It draws from a **Faction view** (the human Player's faction) or from the **Observer view** (replay, spectate, debug) ([37](37-faction-view-observer-view.md), [ADR 0011](../docs/adr/0011-players-receive-only-faction-view.md)).
- The same Faction view is what the AI observation API receives. Decide how it's built and delivered per frame/tick (full rebuild, cache, or diff).
- An own Flag in the view carries its kind, its volume and a derived assigned count. It carries no quota.

## Inherited from 26

- The Faction view carries the faction's Terrain memory and `isVisible(cell)`, so the Renderer can draw three-state fog: hidden (null entry), explored (entry, not visible), visible ([26](26-fog-state-representation.md)). How it is drawn is decided here.

## Answer

**SimCore runs in a Web Worker** in the browser build ([ADR 0012](../docs/adr/0012-simcore-in-web-worker.md)).
- The frame loop is insulated from uneven tick cost (fog Line of sight, A* bursts).
- [ADR 0011](../docs/adr/0011-players-receive-only-faction-view.md) is enforced physically: there's no shared memory, so the Renderer *can't* read raw SimCore state.
- Player inputs come back as messages.
- Headless (Node) runs call SimCore directly, with no Worker ([31](31-headless-cli-harness.md)).

**The view is pure serialisable data.** It holds no functions or class instances. [26](26-fog-state-representation.md)'s `cellAt(cell)` and `isVisible(cell)` become plain data (typed arrays), plus small helpers on the receiving side that keep the same signatures. Inside the Worker, the Behaviour view is built from the same data.

**A full view is posted every Tick.** It's the Faction view for a Player, or the Observer view.
- Grid-shaped data (Terrain memory, the visible mask) goes as typed arrays, transferred rather than cloned.
- Units and Flags go as plain arrays.
- The receiver needs no earlier message to read one, so a late message can't desync anything.
- It's the same shape the AI observation receives.
- Diffs only if profiling demands them. _(Confirmed by [47](47-view-size-huge-maps.md) for maps up to 1024²: about 3.5 ms per tick measured. The receiver finds changes by comparing views.)_

**The Worker owns the tick clock.** It runs its own fixed-step accumulator ([07](07-sim-timestep.md)), and every view carries its tick number. Pause and game speed are messages to the Worker.

**The Renderer interpolates between the last two views.**
- It draws at a fraction `t ∈ [0,1]` derived from when the newest view arrived. That's exactly one tick of display latency, which indirect control makes harmless ([ADR 0010](../docs/adr/0010-indirect-control-doctrine-flags.md)): there's no unit micro where it would be felt.
- `Position` is lerped, and `Heading` is lerped the short way.
- A unit present in only one of the two views isn't interpolated. It appears, vanishes, or sinks (see Deaths below).
- If a tick is late, the Renderer holds on the newest view. It never extrapolates, so it never shows a unit somewhere it wasn't.

**Player inputs take effect at the start of the next Tick.**
- Inputs that arrive during tick N are queued. They're applied in a new first phase of tick N+1, in `(factionId, arrival order)`.
- Each applied input is stamped with that tick number. That stamp is exactly what a replay records ([36](36-indirect-control-ai-benefits.md)).
- Invalid inputs (e.g. a Flag anchored to another faction's unit) are dropped in that phase.
- Tick order becomes: **Inputs → Recruitment → Behaviours → commit → Effects → Movement → Deaths → Terrain memory refresh** (amends [22](22-behavior-interface.md)).
- A new Flag's `FlagId` is assigned when the input is applied. The client learns it from the next view.

**Each AI Player runs in its own Worker** in a browser match. It speaks the same protocol as the human client: Faction views in, inputs out. Because AI input timing depends on wall-clock, a live browser match isn't reproducible from the seed alone. Its replay is, from the stamped inputs. Synchronous stepping for headless training belongs to [31](31-headless-cli-harness.md).

**SimCore unit container: one `Map<UnitId, Unit>`.** A JS `Map` iterates in insertion order. A unit is inserted only at spawn, with a fresh, highest `UnitId`:
- ids are never reused ([18](18-unit-individual-value-schema.md));
- a Conversion keeps the id and isn't reinserted;
- a morph is a new spawn. _(Amended by [35](35-morph-runtime-spawn.md): a morph keeps its id and isn't reinserted.)_

So insertion order = ascending `UnitId`. Lookup and removal at Deaths are O(1). The container asserts that every inserted id is greater than the last one.

**Deaths are explicit.** The view carries a `deaths` list. It holds the Observable fields of each unit that Deaths removed this tick and whose Cell is in the faction's end-of-tick Visible set.
- "Last seen at health 0" can't work as a signal. Damage lands in Effects and Deaths removes the unit in the same tick, so no view ever shows a unit at health 0.
- Any other unit that vanishes from the view either left sight, or was despawned by a morph, which isn't a death ([35](35-morph-runtime-spawn.md)). _(Amended by 35: a morph never makes a unit vanish, so vanishing only means leaving sight.)_

**Per-unit Renderer state** lives in a Renderer-owned `Map<UnitId, …>` on the main thread. It holds:
- the last drawn `factionId` and the conversion tween ([24](24-faction-color-config.md));
- the hop phase ([39](39-unit-motion-visual-hop-roll.md));
- the sinking corpse ([40](40-death-visual-sink.md)).

An entry is created when a `UnitId` first appears in a view. It's dropped when the unit vanishes, or, for a death, when its sink finishes. A unit coming back out of fog is therefore drawn for the first time: no colour blend, even if it converted while hidden, and a fresh hop phase. Memory stays bounded by what's on screen.

**Fog drawing: the data path is fixed here, the look in [41](41-terrain-rendering-prototype.md).**
- Terrain geometry is built from the view's Terrain memory, never from the Grid. Unexplored cells have no geometry and stay background void.
- A per-cell fog texture (width × depth, one channel) is uploaded each tick from the visible mask. The terrain shader dims explored-but-not-visible cells by it.
- The dim level, edge softness, and any tween between ticks are [41](41-terrain-rendering-prototype.md)'s call.

**New CONTEXT terms:** **Tick**, **Player input**.

## Testing Decisions

Moved to [33](33-testing-strategy-scope.md#catalogue) as `T30.*`.

## Out of Scope

- Headless loop driver and synchronous AI stepping: [31](31-headless-cli-harness.md).
- The fog look (dim level, softness, tween): [41](41-terrain-rendering-prototype.md).
- How the death sink and hop look: [40](40-death-visual-sink.md), [39](39-unit-motion-visual-hop-roll.md).
- How a morph despawn looks: [35](35-morph-runtime-spawn.md).
- The sim tick rate (still open in map.md). _(Resolved by [45](45-sim-tick-rate.md): 10 ticks/s, an engine constant.)_
- Networked multiplayer (e.g. a fixed input delay).

## Amended by 34

[34](34-pathfinding.md): tick order is now **Inputs → Recruitment → Behaviours → commit → Effects → Pathing → Movement → Deaths → Terrain memory refresh**. The new Unit field `repathPending` is plain serialisable sim state, so it's covered by state hashes.

## Amended by 35

[35](35-morph-runtime-spawn.md), [ADR 0015](../docs/adr/0015-morph-keeps-unitid.md):
- A morph keeps the `UnitId` and is never reinserted, so it isn't "a new spawn" and never makes a unit vanish from a view. Something vanishing from a view now means only leaving sight.
- The Renderer's per-unit `Map<UnitId, …>` also holds the morph tween (old type, scale, fade progress).

## Amended by 41

[41](41-terrain-rendering-prototype.md) settles the fog look and changes the fog texture:
- The per-cell value is a fog amount `k`, from Terrain memory and the visible mask together: unexplored `1`, explored `DIM`, visible `0`. Terrain is drawn as `mix(lit, VOID, k)`.
- Instead of one width × depth texture, each 64 × 64 terrain chunk has its own 66 × 66 texture holding the previous and newest `k`, with a 1-texel border from its neighbours. Only on-screen chunks are uploaded.
- `k` is lerped between the last two views with the same `t` as units.
- "Hidden" cells are now called unexplored, as in CONTEXT.md.

## Amended by 39

[39](39-unit-motion-visual-hop-roll.md): the per-unit Renderer state holds:
- the hop phase;
- a pending hop finish, after a stop or a morph mid-hop;
- the Slosh spring state.

A unit drawn for the first time starts at phase 0 with the spring at rest.
