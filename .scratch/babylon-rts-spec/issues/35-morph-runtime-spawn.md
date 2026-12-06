# Morph & runtime spawn

Type: grilling
Status: resolved

## Question

Define how units spawn at runtime (morph, later production) under the "units never overlap" invariant ([ADR 0009](../docs/adr/0009-units-never-overlap.md)). This covers the spawn API's fit check and failure result, and the morph sequence when the new footprint doesn't fit.

## Inherited from 21

- A spawn must fit against Blocking cells **and** units, or it is refused. There is no overlapping spawn.
- [18](18-unit-individual-value-schema.md) says a morph is a despawn plus a new spawn. The fit check must come **before** the despawn, or a failed morph loses the unit. The fit check ignores the morphing unit itself.
- `1 ≤ collisionRadius ≤ 500`, so a unit's current cell center always fits any type against walls.
- Agreed approach for a morph blocked by a **wall**: the Behaviour writes a `MoveIntent` to the unit's current cell with `fitRadius` = the new type's radius ([19](19-movement-model.md), as amended by 21). On `Arrived`, it retries the morph.
- Agreed for a morph blocked by a **unit**: the morph waits until the space is clear. Open here:
  - how long it waits;
  - whether it gives up or picks another cell;
  - what happens with idle blockers that never move.
- Production spawns follow the same fit rule. Their placement search is open.

## Inherited from 22

- Unblocked by [22](22-behavior-interface.md).
- Spawn and morph are **Effects**, applied in (emitter `UnitId`, emit index) order during the Effects phase, after the Behaviours and before Movement. Fit checks run one at a time against pre-movement positions, so the lower emitter id wins contested space.
- An Effect whose target is already gone this phase is dropped.
- A morph moves any Flag anchored to the old `UnitId` over to the new one. Decide whether the new unit keeps the old one's `flagAssignment`.

## Answer

Resolved 2026-12-05 (grilling with the user).

**Who morphs.** A unit only ever morphs itself. No unit morphs another one.
- A **Tech-forced** morph (a Tech decision turns all X into Y) also goes through the Behaviour. X's Behaviour reads its own faction's Tech state and keeps requesting the morph until it succeeds.
- The engine has one morph path and no pending-morph field. A forced morph can't be atomic anyway, because some units won't fit at the moment the Tech decision applies.
- The contract suite checks that a Behaviour requests the morph whenever its Tech state demands it.

**Shape: a self field, not an Effect.**
- `BehaviourResult` gains `morph?: UnitTypeId`. Like Conversion ([23](23-faction-ownership-model.md)), it's the unit's own change, so it isn't an Effect, and the glossary's "Effect = beyond its own unit" stays true.
- It's resolved in the **Effects** phase, at the unit's own slot in (emitter `UnitId`, emit index) order, interleaved with Spawn Effects. So contested space stays deterministic: the lower id wins.
- A `morph` naming a `UnitTypeId` the registry lacks is a Behaviour bug and throws.

**Identity: the morphed unit keeps its `UnitId`** ([ADR 0015](../docs/adr/0015-morph-keeps-unitid.md)). This reverses [18](18-unit-individual-value-schema.md)'s "morph = despawn + spawn".
- `typeId` is mutable, and only a morph changes it. `state` is replaced with the new type's `initialState()` in the same step, so the `UnitState` union always matches `typeId`.
- The Flag anchor, references held by others, and the tick-order slot are all unchanged. The unit isn't reinserted into the container.
- A morph is never a vanish in any view.

**What a morph keeps.**

| Field | On morph |
|---|---|
| `id`, `factionId`, `position`, `heading` | kept |
| `flagAssignment` | kept. The new Behaviour may `leaveFlag` on its own. |
| `moveIntent` | kept. The old PathStyle lives at most one tick, until the new Behaviour returns its own. |
| `health` | kept as an absolute value, clamped to the new `maxHealth(faction)`. This is the same rule as a Tech change, and it's never raised. |
| `speed` | clamped to the new `maxSpeed(unit, faction)` |
| `repathPending` | set to `true`. Pathing runs after Effects, so the path is re-planned with the new `collisionRadius` in the morph tick itself. |
| `state` | the new type's `initialState()` |

- A morph never kills, since health > 0 stays > 0 after a clamp to `MaxHealth ≥ 1`. It never revives either: a unit already at health 0 this tick still morphs and is removed at Deaths.
- A Conversion at Commit and a morph in the same tick both apply. The morph clamps against the new faction's `maxHealth`.
- Small-to-big morphs (e.g. larva 10/10 → tank with max 500) arrive nearly empty. This is accepted.

**Fit check.** The new footprint must fit against units **and** Blocking cells. The morphing unit itself is ignored. The check runs before anything changes, so a failed morph changes nothing.
- **Blocked by a wall:** the Behaviour writes a `MoveIntent` to its own Cell with `fitRadius` = the new type's radius ([19](19-movement-model.md)/[21](21-collision-unit-vs-height1-cell.md)), then requests the morph again on `Arrived`.
- **Blocked by units:** the morph is **refused** that tick, and the engine keeps no state.
  - The Behaviour sees `typeId` unchanged next tick and may request again. Waiting forever is acceptable.
  - Giving up, or walking to an emptier spot, is the Behaviour's own choice.
  - Blockers are **not** asked to yield, whether through a signal field or by the engine writing their intent. Both were rejected as special cases (the second would also break [19](19-movement-model.md)'s "only a Behaviour writes `moveIntent`"). "Make way" stays deferred (map.md). _(Resolved by [50](50-make-way-behaviour.md): an optional Behaviour pattern, read from own units' state. These rejections stand.)_

**Spawn Effect (production).**
- The payload is `{ typeId, position, heading? }`. The new unit joins the emitter's faction. Initial values follow [18](18-unit-individual-value-schema.md)'s spawn rule (fresh highest `UnitId`, full health, `initialState()`, `moveIntent = null`, `flagAssignment = null`).
- One fit check (the same rule as a morph), refused on failure, and **no placement search**. Finding a free spot is the Behaviour's job, done on its view.
- **No outcome feedback.** A spawn has no inherent cost, only conditions. A refused spawn leaves no trace and costs nothing, and the Behaviour simply emits again while its conditions hold.
- Behaviour design rule: a spawn condition must stop holding once the spawned unit shows up in the view (e.g. "fewer than N larvae nearby"). Otherwise a successful spawn fires again every tick. No spawn cost lives in `UnitState`.

**Fog.** A fit refused because of a unit the faction can't see reveals that something is there. This is accepted, because collision already reveals it the same way.

**Renderer: one rule for every morph.**
- When a view shows a known `UnitId` with a new `typeId`, the scale tweens from the old type's `collisionRadius / 1000` to the new one over `MORPH_TWEEN_MS`.
- At the same time, the old mesh **dither-fades** out and the new one fades in at that same tweened scale. Dithering discards pixels in a pattern, so both stay in the opaque, unsorted solid group, and [27](27-fill-rendering-technique.md)'s no-sorting technique holds. The cost is that the fade looks slightly grainy, since discarded pixels get no MSAA.
- A same-shape morph (the common case: same shape, new size) therefore reads as a pure size change, and the Renderer never compares shapes.
- The tween state lives in the Renderer's `Map<UnitId, …>` ([30](30-sim-render-module-boundary.md)). A unit first drawn mid-morph (out of fog) gets no tween. A second morph mid-tween restarts from the scale currently shown.

**New CONTEXT terms:** **Morph**, **Spawn**. **Unit**, **UnitId** and **UnitTypeId** are updated.

## Testing Decisions

Moved to [33](33-testing-strategy-scope.md#catalogue) as `T35.*`.

## Out of Scope

- "Make way": blockers stepping aside for a morph, spawn or path. Deferred (map.md). _(Resolved by [50](50-make-way-behaviour.md).)_
- Spawn range and any limit on where a Behaviour may spawn. These belong to the Effect catalogue (map.md). _(Resolved by [49](49-effect-catalogue-combat.md): the engine checks no range. A Spawn keeps only its fit check, and range is the Behaviour's contract.)_
- Production costs or resources. None exist today.
- The look of a newly spawned unit. It appears with no tween, as in [24](24-faction-color-config.md)/[30](30-sim-render-module-boundary.md).

## Amends

- [18](18-unit-individual-value-schema.md): `typeId` becomes mutable, and a morph keeps the `UnitId`.
- [22](22-behavior-interface.md): morph leaves the Effect list and becomes the self field `morph`. The anchor move is moot.
- [21](21-collision-unit-vs-height1-cell.md): the morph/spawn fit rules are final.
- [30](30-sim-render-module-boundary.md): a morph isn't a vanish, and the Renderer keeps morph tween state.
- [27](27-fill-rendering-technique.md): dither fade during a morph tween.
- [ADR 0009](../docs/adr/0009-units-never-overlap.md): refusal semantics are defined here.

## Amended by 42

[42](42-behaviour-attributes.md), [ADR 0016](../docs/adr/0016-traits-common-unit-field.md):
- A morph keeps `traits` unchanged, even outside the new type's `traitRanges`.
- A morph's `state` is the new type's `initialState()` with every top-level field that both types' `UnitState`s declare copied over (was: `initialState()` alone). The new Behaviour brings copied values within its own limits on its first `update`. The table's `state` row changes accordingly. `morph?: UnitTypeId` is unchanged.
- The Spawn Effect payload becomes `{ typeId, position, heading?, traits? }`. Without `traits` the engine rolls them. Handed-over traits must be integers in `0–1000` for every trait, or the result is malformed and throws.
