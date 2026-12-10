# Death visual: sinking into the ground

Type: grilling
Status: answered (grilled 2026-12-05). Look and timing superseded by [55](55-death-visual-ascend-prototype.md) on 2026-12-10.

## Question

What does a unit's death look like? The user's input, given during [27](27-fill-rendering-technique.md) on 2026-11-30: a dying unit doesn't vanish. It first slides straight down to Y = −1, out of the map, as if the corpse were fading into the ground.

## Points to settle

- **Death vs leaving sight:** SimCore removes a dead unit at the end of the tick ([18](18-unit-individual-value-schema.md), [22](22-behavior-interface.md)). A unit that walks into fog also disappears from the Faction view ([37](37-faction-view-observer-view.md)). The Renderer must tell the two apart, or it will sink units that only walked out of sight.
  - Options: an explicit death event in the view, or treating "last seen with health 0" as dead. Decide with [30](30-sim-render-module-boundary.md). _(Resolved by 30: an explicit `deaths` list in the view, holding the Observable fields of units killed this tick in the faction's end-of-tick Visible set. "Health 0" can't work, because no view ever shows a unit at health 0.)_
- **Corpse state:** the Renderer keeps drawing a unit that no longer exists in the sim. This is per-unit Renderer state ([30](30-sim-render-module-boundary.md)). _(Resolved by 30: the entry stays in the Renderer's `Map<UnitId, …>` until the sink finishes. UnitIds are never reused, so it can't clash.)_
- **Timing:** a constant like `SINK_DURATION_MS`, and the easing curve. _(Tuned in the prototype, 2026-12-05: the fill drains over 500 ms, then 1 s of waiting, then the sink over 1500 ms with `y = −k²`, which speeds up and never slows down. The corpse is drawn for 3 s after death in total.)_
- **Look:** at death health is 0, so the fill is empty and the whole mesh shows the see-through empty part. A sinking pale ghost fits "fading into the ground".
  - User input, 2026-12-05: the fill drains to empty first, then the unit sinks. The last view showed the unit with health above 0, so the drain shows the death. Then 1 s of waiting, so the drain and the death read apart, then the sink with one low-fi effect. Edges of lines get only a 1-pixel gradient. The effects to try:
    - fade out, a new idea that replaces the sink: the unit stays on the floor while its shell and its shadow fade to invisible, on the same curve;
    - glow outline: a thin line exactly where the mesh meets the floor;
    - dissolve: a dithered dissolve;
    - grey out: the shell goes toward void;
    - grey out to lit floor: the shell takes the lit-floor grey, never darker, and fades to fully transparent, shadow included;
    - very small ripple rings;
    - floor cracks;
    - a scorch mark, which stays 3 s;
    - a dust ring of small cubes;
    - a thin light beam.
  Flames were tried and dropped. _(Chosen 2026-12-05: **grey out to lit floor**. The shell's shadow fades with it. The prototype does this with Babylon's dithered soft transparent shadows. The other effects stay in the prototype, because the user will look at combinations later.)_ All of it is in [prototypes/terrain.html](../prototypes/terrain.html), with drain time, sink time, sink curve (`y = −kⁿ`, default 2) and the effect as controls.
- **Depth:** −1 is one cell height. Units are at most about 0.8 tall, so a corpse at −1 is fully below the floor, which hides it. _(Amended by [41](41-terrain-rendering-prototype.md): the floor exists only on explored cells, so near a void edge it can't hide the corpse. The unit shader discards everything below world Y = 0, and that clip is what hides it.)_
- **No collision:** the corpse is already gone from the sim, so living units can pass through a sinking corpse. Is that acceptable? _(Yes, 2026-12-05: a Corpse has no body. It blocks nothing, a Spawn may land on it, and no unit sees it.)_
- **Deaths in fog:** not shown, because the viewer never saw them. _(Confirmed 2026-12-05, and extended: see "First seen at death" below.)_

## Answer

Grilled on 2026-12-05. Everything above stands, with these decisions added.

- **Sim time, not wall clock.** The Corpse's age is `(renderTick − deathTick) × tickMs`, using the Renderer's interpolated render tick. Pause freezes Corpses, game speed scales them, and a replay shows the same picture at the same tick. The constants (drain 500 ms, wait 1 s, sink 1500 ms) are ms of game time. The prototype's `performance.now()` clock is throwaway and stays as it is.
- **Start of the death.** For a unit killed in tick N, the Renderer moves it from its view N−1 position to its `deaths` entry's Position between N−1 and N, like a living unit. `deathTick = N`: the drain starts when render time reaches N, from the last fill drawn (view N−1). The entry's Health 0 is only the target. The timing may be tuned later.
- **First seen at death: no Corpse.** A Corpse is drawn only for a `deaths` entry whose `UnitId` already has a Renderer entry. A unit that steps into sight and dies in the same tick, or whose cell is revealed in the tick it dies, gets none. The viewer never saw it alive.
- **`deaths` stays in the Faction view** ([37](37-faction-view-observer-view.md)). It isn't only visual: it's the only way to tell "killed" from "walked into fog" ([30](30-sim-render-module-boundary.md)), so an AI Player or a Behaviour may use it. The Corpse animation is Renderer-only.
- **Fog during the sink.** A Corpse whose cell leaves the Visible set keeps being drawn until its sink finishes. There's no fog check for Corpses, and it reveals nothing new.
- **Dying mid-hop** ([39](39-unit-motion-visual-hop-roll.md)). The Corpse freezes at the hop height `h` it had at death, and its Heading freezes too. It drains and waits in the air, then sinks with `y = h − kⁿ`, ending at `h − 1`. With `h ≤ 0.2` and units at most 0.8 tall, its top ends at or below 0, so the Y < 0 clip from [41](41-terrain-rendering-prototype.md) still hides it all.
- **Look:** grey out to lit floor, as chosen above. The other prototype effects stay for later combinations.

**Amends:** [39](39-unit-motion-visual-hop-roll.md) (a unit's hop freezes at death). CONTEXT: new term **Corpse**.

## Out of Scope

- How a Flag anchored to the dying unit disappears: [44](44-flag-look-prototype.md).

## Amended by 55

[55](55-death-visual-ascend-prototype.md), 2026-12-10: the Corpse now **rises and dissolves into the sky** instead of sinking, which replaces the look, the timing and the depth rule above.
- There's no drain: the fill shows 0 from the death on. Then a wait of 200 ms, then a 1600 ms rise of 1.2 cells, `y = h + H·k²`.
- While it rises, the body stretches up to 4× its height, and 3D noise erodes the shell top first. The shell pales toward mist and fades over the last 10 %, and its shadow fades with it.
- Each Corpse varies its timing, height, stretch, drift, sway, spin and noise, seeded by its UnitId.
- Still standing: sim time, no Corpse for a unit first seen at death, drawing on in fog, the hop and Heading frozen at death (it now rises from `h`), and no body.
