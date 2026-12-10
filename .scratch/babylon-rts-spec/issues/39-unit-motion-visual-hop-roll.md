# Unit motion visual: hop or roll

Type: grilling
Status: resolved (grilled 2026-12-05)

## Question

How does a moving unit look? The user's input, given during [27](27-fill-rendering-technique.md) on 2026-11-30:
- Some unit types **hop**: a repeated vertical jump whose height depends on the unit type's `Weight` ([19](19-movement-model.md)).
- Others **roll**, for example the type drawn as a ball. They have no vertical motion.

The prototype's preview hop is a parabolic arc, rising slower toward the top and falling faster: max height 0.2 (1 = one cell), 0.4 hops per second ([prototypes/tea-light-fill.html](../prototypes/tea-light-fill.html)).

## Points to settle

- **Hop or roll:** is it a field on `UnitTypeVisual`, or derived from something (Weight, shape)? This is the first concrete case for [29](29-mesh-submesh-customization.md)'s deferred customization hook.
- **Height from Weight:** what mapping (are heavier units lower?), and what range?
- **When it hops:** only while moving (`speed > 0`; speed is an Observable field), or always? Does hop rate follow speed?
- **Phase:** give each unit its own offset, for example from `UnitId`, so a group doesn't hop in lockstep?
- **Rolling:** a plain single-colour ball looks the same rolling or sliding. Turning the mesh would also turn the fill, which is measured along the mesh's own height ([27](27-fill-rendering-technique.md)). So "roll" probably means no visual effect, unless a surface detail is added. Confirm.
- **Cosmetic only:** the hop is Renderer-only. SimCore's position, collision and sight are unaffected ([02](02-sim-render-split.md)).
- The hop shows through the shadow offset. With the chosen sun at 35°, unit and shadow separate by about 1.4× the hop height.

## Inherited

- `Weight` is a fixed per-`UnitType` value in SimCore ([19](19-movement-model.md)). Whether the Renderer may read it (it is not an Observable field of other units) has to be settled with [29](29-mesh-submesh-customization.md) and [37](37-faction-view-observer-view.md). The type is observable, so a per-type visual constant may be enough.
- Per-unit animation state (hop phase) has to live somewhere in the Renderer: [30](30-sim-render-module-boundary.md). _(Resolved by 30: a Renderer-owned `Map<UnitId, …>`, dropped when the unit leaves the view. A unit coming out of fog starts a fresh hop phase.)_
- The Renderer draws one tick behind, interpolating `Position` and `Heading` between the last two views ([30](30-sim-render-module-boundary.md)). The hop rides on the interpolated position.
- A unit that dies mid-hop freezes at its hop height. Its Corpse drains and waits in the air, then sinks from there ([40](40-death-visual-sink.md)). _(Since [55](55-death-visual-ascend-prototype.md) it rises from there, with no drain.)_

## Answer

Grilled on 2026-12-05. During the session the user added **Slosh**: the fill line tilts as the unit moves. That gives rolling a visible meaning without turning the mesh. Everything here is Renderer-only. SimCore's position, collision and sight are unaffected ([02](02-sim-render-split.md)).

**Hop or roll is a required field on `UnitTypeVisual`:** `{ id, createMesh(scene), motion: Hop | Roll }`.
- It has no default. "Balls roll" is an authoring rule, because the Renderer can't tell a ball from an opaque `createMesh`.
- It is not on SimCore's `UnitType`, which holds no appearance ([ADR 0004](../docs/adr/0004-unittype-sim-render-split.md)).

**Height comes from Weight.**
- A Hop type hops `hopHeight = clamp(HOP_K / weight, HOP_MIN, HOP_MAX)` cells high, with `HOP_MAX = 0.2`. A Roll type's is `0`.
- `HOP_MIN` makes every hopper visibly hop, however heavy.
- `HOP_MAX` must stay at or below 0.2. [40](40-death-visual-sink.md)'s mid-hop Corpse relies on it, so that the Y < 0 clip still hides the Corpse at the end of its sink. _(Since [55](55-death-visual-ascend-prototype.md) the Corpse rises, so nothing relies on this any more.)_
- The Renderer reads `weight` from the `UnitType`, the same way it already reads `collisionRadius` ([29](29-mesh-submesh-customization.md)). It is a fixed per-type constant, and `UnitTypeId` is an Observable field, so this leaks nothing.
- This is Renderer math in floats, outside determinism.

**The hop is driven by distance travelled.**
- Each frame the phase advances by the distance the interpolated position moved, divided by `HOP_STRIDE`. `HOP_STRIDE` is one global constant.
- `y = hopHeight · 4t(1−t)`, with `t = frac(phase)`. This is the prototype's arc ([prototypes/tea-light-fill.html](../prototypes/tea-light-fill.html)).
- A faster unit hops more often. A unit that stands still or turns in place doesn't hop.
- **Stopping mid-hop** (arrival, a sharp turn, a rejected step, [19](19-movement-model.md)): the current hop finishes at a fixed time rate, then the unit rests on the ground. This is the one special case.
- **No per-unit offset.** Identical units that set off together hop in lockstep. This is accepted: different paths, collisions and acceleration pull them apart.
- A unit drawn for the first time (spawned, or out of fog, [30](30-sim-render-module-boundary.md)) starts at phase 0, on the ground.

**Roll:** the mesh stays upright and slides. It doesn't hop or spin, and it turns only by Heading. Turning the mesh would turn the fill line with it ([27](27-fill-rendering-technique.md)). What shows that it is moving is its Slosh.

**Slosh: the fill line tilts.**
- The fill test becomes a plane: `h ≤ f + tx·x + tz·z`, with `x`, `z` the normalised footprint coordinates and `h` the normalised height. The fill surface seen through the opening is shaded with that plane's normal.
- **Tilt only, no vertical bob.** The line still crosses the centre of the footprint at `f`, so the fill reading stays true there.
- `|tilt|` is clamped to `min(f, 1−f)`. A full unit shows no empty part and an empty unit no colour, as [27](27-fill-rendering-technique.md) requires.
- A damped spring per unit drives it, in the unit's own frame (by Heading). Its input is:
  - the horizontal acceleration of the interpolated position, so speeding up, braking and turning all show;
  - a **landing kick** forward along Heading at each hop landing, scaled by `hopHeight`. Rollers get none.
- The spring constants (stiffness, damping, gain, kick) are global. Heavy types slosh less without a rule of their own: they accelerate less ([19](19-movement-model.md)) and hop lower.
- The spring state lives in the Renderer's per-unit `Map<UnitId, …>` ([30](30-sim-render-module-boundary.md)). It starts at rest when the unit is first drawn.

**Corpse** ([40](40-death-visual-sink.md)): the hop freezes at death, as 40 says. The Slosh settles on its own: the spring runs on with no input, and the drain takes `f` to 0, so the clamp takes the tilt to 0 too.

**Morph mid-hop** ([35](35-morph-runtime-spawn.md)): the current hop finishes at the old height. Then the new type's `motion` and `hopHeight` apply. The Slosh state carries over.

**Shadow:** the hop shows in the shadow offset. With the sun at 35°, unit and shadow separate by about 1.4× the hop height. No extra work.

**Amends:** [27](27-fill-rendering-technique.md) (the fill boundary is a tilted plane), [29](29-mesh-submesh-customization.md) (`motion` on `UnitTypeVisual`, and `weight` read), [30](30-sim-render-module-boundary.md) (per-unit hop and Slosh state), [33](33-testing-strategy-scope.md), [ADR 0004](../docs/adr/0004-unittype-sim-render-split.md). CONTEXT: new terms **Hop**, **Roll**, **Slosh**; changed **UnitTypeVisual** and **Fill level**.

## Testing Decisions

Moved to [33](33-testing-strategy-scope.md#catalogue) as `T39.*`.

## Out of Scope

- Values for `HOP_K`, `HOP_MIN`, `HOP_STRIDE`, the finish-hop rate and the Slosh constants: tuned in a prototype pass on [prototypes/tea-light-fill.html](../prototypes/tea-light-fill.html).
- A surface detail that would show a roller turning.
