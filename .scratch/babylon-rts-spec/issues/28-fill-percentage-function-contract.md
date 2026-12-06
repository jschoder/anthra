# Fill-percentage function contract

Type: grilling
Status: resolved (moot)
Blocked by: 17, 18

## Question

Define the function signature/contract each unit type implements to compute its fill percentage from a unit's individual values (per [09](09-fill-percentage-semantics.md)), given the UnitType/Unit schemas from [17](17-unittype-config-schema.md) and [18](18-unit-individual-value-schema.md).

## Moot (per 18)

[18](18-unit-individual-value-schema.md) / [ADR 0005](../docs/adr/0005-health-replaces-energy.md) removed the per-type energy/fill function. The whole contract is now "Renderer reads `health` and `maxHealth(faction)` and draws `health / maxHealth`." Any remaining Renderer-side details belong in [27](27-fill-rendering-technique.md).
