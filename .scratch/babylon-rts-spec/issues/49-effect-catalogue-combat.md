# Effect catalogue & combat

Type: grilling
Status: resolved

## Question

Which Effect kinds exist besides Spawn, what are their payloads, and what are the engine's combat rules? [22](22-behavior-interface.md) fixed only how Effects are resolved.

## Points to settle

- **Damage:** payload (target `UnitId`, amount), and what the engine checks: range, Line of sight, target visibility to the emitter's faction, or nothing (Behaviour's job).
- **Heal:** whether it exists, its payload, and its clamp to `MaxHealth`.
- **Hostile marking:** which kinds are hostile, since [23](23-faction-ownership-model.md) drops hostile Effects from Neutral emitters.
- **Changing another unit's faction:** stays with [52](52-neutral-to-faction-conversion.md); confirm only that its Effect kind will sit in this catalogue.
- **Terrain change:** whether it is an Effect kind here ([48](48-runtime-terrain-change.md)).
- **Combat rules owned by the engine** versus Behaviours: damage from movement (22 kept Deaths at end of tick for it), weapon ranges feeding `Danger radius` ([34](34-pathfinding.md)).
- Prefer a design with no new special cases. A limitation is acceptable if it avoids one.

## Inherited

- [22](22-behavior-interface.md): Effects resolve after all Behaviours, in (emitter id, index) order; damage adds up and is floored at 0; Deaths at end of tick.
- [23](23-faction-ownership-model.md): no engine rule against attacking Neutrals or friendly fire; self-Conversion is a `BehaviourResult` field, not an Effect.
- [35](35-morph-runtime-spawn.md): Spawn Effect `{ typeId, position, heading?, traits? }` is done; Morph is a self field, not an Effect.

## Out of Scope

- Balance numbers.
- Win/lose logic (map.md, "Out of scope").

## Answer

Resolved 2026-12-06 (grilling with the user).

- **Damage** `{ target: UnitId, amount }`. The engine checks only that it's well formed: `amount` is an integer ≥ 1, and the target is a `UnitId` that was ever assigned. Anything else throws as a malformed result. _(Narrowed by question 5 below: a target that existed but is gone is dropped, not thrown.)_ Range, Line of sight and target visibility are the Behaviour's contract, checked by the contract suite ([33](33-testing-strategy-scope.md)). This is the same stance as [48](48-runtime-terrain-change.md) and [23](23-faction-ownership-model.md).
- **Heal** `{ target: UnitId, amount }`, with the same well-formedness checks as damage. It adds `amount`, clamped to `MaxHealth`. This is plain arithmetic in (emitter id, index) order, so a heal after damage in the same tick can lift a unit off 0. That's fine, since death is decided only at end of tick ([22](22-behavior-interface.md)). Self-regeneration is a heal on the emitter's own unit. 0 special cases.
- **Only damage is hostile.** Heal, Spawn and terrain are not, so Neutral units may heal, spawn and dig or fill ([23](23-faction-ownership-model.md)'s drop rule applies to damage only). [52](52-neutral-to-faction-conversion.md) decides its own Effect's marking.
- **No engine-owned combat.** All combat is damage emitted by a Behaviour. Movement never deals damage, and a blocked step just stops ([19](19-movement-model.md)). Deaths stay at end of tick, which heal-after-damage now relies on. `Danger radius` stays at Sight range ([34](34-pathfinding.md)), since no engine weapon range exists.
- **A stale target is dropped silently** (question 5, correcting question 1). A Behaviour may remember a `UnitId` in `UnitState` and target it after the unit walked into fog. If the unit died there, the Behaviour can't know, because no `deaths` entry reaches it. So damage or heal to an id that was assigned but no longer exists does nothing and gives no feedback, as [22](22-behavior-interface.md) and [18](18-unit-individual-value-schema.md) already intended. Only an id above the highest one assigned, or a bad `amount`, throws. A unit at health 0 this tick still exists ([20](20-collision-unit-vs-unit.md)).

**The catalogue now:**

| Kind | Payload | Hostile | Engine check | Source |
|---|---|---|---|---|
| Damage | `{ target, amount }` | yes | well-formed; stale target dropped | 49 |
| Heal | `{ target, amount }` | no | well-formed; stale target dropped; clamp to `MaxHealth` | 49 |
| Spawn | `{ typeId, position, heading?, traits? }` | no | fit check | [35](35-morph-runtime-spawn.md), [42](42-behaviour-attributes.md) |
| Terrain | `{ cell, height }`, height 0 or 1 | no | on-map; fit check on raise | [48](48-runtime-terrain-change.md) |

Morph and Conversion to Neutral are self fields on the result, not Effects ([35](35-morph-runtime-spawn.md), [23](23-faction-ownership-model.md)). Changing another unit's faction is [52](52-neutral-to-faction-conversion.md)'s.

- No ADR: each rule follows an existing stance. No new CONTEXT terms (**Effect** already covers it).

## Testing Decisions

Moved to [33](33-testing-strategy-scope.md#catalogue) as `T49.*`.
