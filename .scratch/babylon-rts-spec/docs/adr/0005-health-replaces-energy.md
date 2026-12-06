# Health replaces the per-type energy function

Tickets [09](../../issues/09-fill-percentage-semantics.md) and [17](../../issues/17-unittype-config-schema.md) gave each `UnitType` a per-type function, `energyLevel(unit) => [0,1000]`, that derived a unit's fill from its attributes. Ticket [18](../../issues/18-unit-individual-value-schema.md) removed it. There is no separate energy concept: each `Unit` stores an absolute integer `health`, each `UnitType` supplies `maxHealth(faction) => int`, a pure function of the faction's tech state so a future tech tree can change max health per type and faction, and the Renderer's fill is just `health / maxHealth` as a cosmetic float. One durability concept is simpler than two overlapping "how much is left" values. Behaviours can branch on absolute health, so SimCore no longer needs the per-mille integer level. Health stays absolute when max changes (no rescaling) and is clamped at the two events that can move max: a faction tech change and a unit faction change. That keeps `health ≤ maxHealth` as a stored invariant without ghost HP.

## Consequences

- Fill no longer varies by type for equal damage. A globe and a cube at the same health fraction have their fill line at the same relative height ([27](../../issues/27-fill-rendering-technique.md): the fill is height-linear, so equal volume is not implied). The 40%/60% examples in 09 no longer apply.
- [ADR 0004](0004-unittype-sim-render-split.md)'s mention of `energyLevel` as SimCore-side is superseded. The split itself stands, and `maxHealth` is SimCore-side.
- [28](../../issues/28-fill-percentage-function-contract.md) is moot.
