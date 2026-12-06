# Fill-percentage semantics

Type: grilling
Status: resolved

## Question

The original request said globe units fill 40% and cube units fill 60%. Are these fixed constants each unit type always returns, or illustrative example outputs of a real function driven by the individual unit's attributes?

## Answer

Example outputs of a real function. Each unit type's fill-percentage function takes the individual unit's attribute values and computes a fill %; 40%/60% are placeholder/default results shown because no specific attributes are defined yet. The actual attribute-to-fill mapping is separate fog (see map.md "Not yet specified") pending the UnitType/Unit schema tickets ([17](17-unittype-config-schema.md), [18](18-unit-individual-value-schema.md)).

## Superseded by 18

[18](18-unit-individual-value-schema.md) / [ADR 0005](../docs/adr/0005-health-replaces-energy.md): there is no per-type fill function any more. Fill = `health / maxHealth(faction)` for every type.
