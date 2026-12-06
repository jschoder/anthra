# Neutral → faction Conversion & capture

Type: grilling
Blocked by: first playable prototype (outside this map)
Status: open

## Question

How does a Neutral unit join a player Faction, and can one player faction capture another's unit directly? [23](23-faction-ownership-model.md) deferred both until after the prototype. The Persuade Flag kind ([44](44-flag-look-prototype.md)) depends on it.

## Points to settle

- **Mechanism:** a persuade Effect from the persuader (carrying its charisma, [42](42-behaviour-attributes.md)) and the target's Behaviour deciding from its loyalty; or something else.
- Who decides: the target's Behaviour (as for Conversion to Neutral) or the engine.
- What the target keeps and loses: as [23](23-faction-ownership-model.md)'s Conversion (keeps `UnitId` and Traits, loses `Flag assignment`, clamps health), plus Terrain memory: the new faction doesn't inherit the unit's knowledge.
- Direct faction → faction capture: same mechanism, or not at all.
- Whether the persuade or faction-change Effect is hostile, i.e. dropped from Neutral emitters ([49](49-effect-catalogue-combat.md) marks only damage so far).
- Prefer a design with no new special cases. A limitation is acceptable if it avoids one.

## Inherited

- [23](23-faction-ownership-model.md): Conversion to Neutral is the unit's own `BehaviourResult` field, applied at Commit; "faction change" of other units stays an Effect.
- [42](42-behaviour-attributes.md): Traits aren't Observable, so charisma reaches the target only through an Effect the persuader emits.
- [24](24-faction-color-config.md): the colour blends on Conversion.
- [44](44-flag-look-prototype.md): Persuade is a Cell-anchored kind that recruits.

## Out of Scope

- The Effect catalogue in general ([49](49-effect-catalogue-combat.md), resolved: damage, heal, Spawn, terrain; only damage is hostile).
