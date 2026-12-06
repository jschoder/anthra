# Faction & ownership data model

Type: grilling
Status: resolved

## Question

Define the concrete data model for factions (per the arbitrary-N decision in [03](03-faction-cardinality.md)): how a Unit is assigned to a Faction, how neutral units are represented, and what per-faction state exists.

## Inherited from 18

- `Unit.factionId: FactionId` is **mutable** (capture/conversion). This ticket defines the `FactionId` type and how neutral is represented.
- `UnitType.maxHealth(faction)` reads per-faction tech state, so its shape is defined here.
- Two clamp triggers keep `health ≤ maxHealth`: a faction tech-state change clamps that faction's affected units, and a unit's faction change clamps that unit ([18](18-unit-individual-value-schema.md)).

## Inherited from 22

- Faction state holds the faction's **Doctrine** (one record per `UnitTypeId`, with the shape declared by that type) and its **Flags** (`{ id: FlagId, factionId, kind, volume, anchor: Cell | UnitId }`). This ticket defines `FlagId` along with `FactionId`.
- A faction change of a unit kills any flag anchored to it, and clears that unit's `flagAssignment` (a flag belongs to one faction).
- Behaviours read their own faction's tech state through the view.
- A player's (or AI player's) only inputs are Doctrine changes and placing or removing Flags ([22](22-behavior-interface.md)).

## Answer

**Faction vs Player.**
- SimCore knows only **Factions**. A **Player** (human or AI, treated as equivalent) drives exactly one faction from outside SimCore and is bound to it by match config.
- SimCore never branches on human vs AI.
- A player has three inputs: Doctrine, Flags and **Tech decisions**. There are still no unit commands. This amends [ADR 0010](../docs/adr/0010-indirect-control-doctrine-flags.md) and [22](22-behavior-interface.md), which listed only Doctrine and Flags.

**Faction record** (plain data, value rule from [18](18-unit-individual-value-schema.md)):

```ts
interface Faction {
  id: FactionId;
  isNeutral: boolean;                     // true only for NEUTRAL
  tech: TechState;                        // contract only, see below
  doctrine: Record<UnitTypeId, Doctrine>; // shape declared per UnitType
  flags: Flag[];
  // fog / explored state: 26
}
```

**IDs.**
- `FactionId` is an integer. `0` = `NEUTRAL`, and player factions are `1..N` in match-config order.
- The faction list is **append-only**. Factions are never removed and ids are never reused. A faction with no units still exists, since elimination is out of scope. No join mechanism is specified; the invariant just doesn't rule one out. If one is added, a join must be a logged input event at a defined tick phase.
- `FlagId` is a monotonic integer per match, starting at 1. It is global (not per faction) and never reused, like `UnitId`.

**Neutral.** A single reserved Faction (`id 0`, `isNeutral: true`) that no player ever drives.
- Flags placed for it are rejected, so its flag list is always empty. Its Doctrine stays at each type's defaults. Its tech is baseline.
- All neutral units share it, so they see each other fully as own-faction units.
- It knows the whole Grid from tick 0, so all cells are explored. Other factions' units are still fog-filtered for it ([26](26-fog-state-representation.md)).
- Neutral units move differently because they have no Flags. Behaviours branch on `view.faction.isNeutral`.
- Level placement may put units in faction `0`.

**Conversion** = a unit changing faction. It keeps its `UnitId`.
- **To Neutral:** the unit's own choice. Its Behaviour weighs type-specific `UnitState` values (e.g. hunger, frustration) against its own combined threshold. A type whose Behaviour never converts is immune by design.
- It is returned as a self field on `BehaviourResult` (amends [22](22-behavior-interface.md)). It is not an Effect, because it changes only the unit itself.
- Applied at **Commit** (phase 2), it does three things: it clamps health to the new faction's max, clears `flagAssignment`, and kills Flags anchored to the unit.
- **Neutral → faction**, and direct faction → faction capture: deferred until after the prototype.

**Hostility.**
- Every player faction is hostile to every other. There are no alliances or relations data.
- **Neutrals never attack, and the engine enforces this.** In the Effects phase, a hostile Effect whose emitter is Neutral at that moment is dropped. So a unit that converts at Commit loses the attack it emitted in the same tick. The Effect catalogue must mark which kinds are hostile. _(Resolved by [49](49-effect-catalogue-combat.md): only damage is hostile.)_
- There is no engine rule against attacking neutrals or friendly fire. Behaviours decide, and Doctrine can expose these as settings.
- Adding alliances later would ripple into fog sharing, flag visibility, and every Behaviour's "enemy" test.

**Tech state: contract only.** The contents are deferred until after playtesting. Expected mechanics are either-or choices, a classic tree, and reverting under certain conditions.
- It is a plain-data record on the Faction (an empty record for the prototype).
- The Player decides it directly.
- Any change, including a revert, clamps that faction's units immediately ([18](18-unit-individual-value-schema.md)'s trigger). Health is never rescaled.

**Faction colour** is Renderer-only and not sim state: [24](24-faction-color-config.md).

**New CONTEXT terms:** **Faction**, **Player**, **Neutral**, **Conversion**, **Tech state**.

## Testing Decisions

Moved to [33](33-testing-strategy-scope.md#catalogue) as `T23.*`.

## Out of Scope

- The neutral → faction conversion mechanism and direct capture.
- Tech tree contents and the Tech decision input format.
- When player inputs (Doctrine, Flags, Tech) take effect relative to the tick phases: AI API / [30](30-sim-render-module-boundary.md), [31](31-headless-cli-harness.md).
- The fog representation: [25](25-fog-visibility-computation.md), [26](26-fog-state-representation.md).
- Faction colours: [24](24-faction-color-config.md).

## Amended by 42

[42](42-behaviour-attributes.md), [ADR 0016](../docs/adr/0016-traits-common-unit-field.md): a Conversion keeps `traits` unchanged. `loyalty` is a trait every unit has, and a higher loyalty never makes Conversion to Neutral more likely.

## Amended by 46

[46](46-starting-unit-placement.md): a level may set any faction's starting Tech state and Doctrine, Neutral included. Neutral starts from the level's values (baseline and default if left out) and never changes them.
