# Doctrine parameters, Flag volumes & flagQuota

Type: grilling
Blocked by: first playable prototype (outside this map)
Status: open

## Question

What parameters does each UnitType's Doctrine have, which volumes can a Flag have, and what is the `flagQuota` formula? [22](22-behavior-interface.md) deferred all three until after the first prototype.

## Points to settle

- Doctrine parameter sets per UnitType, and the Doctrine change `Player input` format. The same Doctrine shape is used by a level's `startingState`, Neutral included ([46](46-starting-unit-placement.md)).
- Whether Doctrine exposes make way as a setting per type ([50](50-make-way-behaviour.md) left it optional per UnitType).
- Flag volumes (e.g. low, mid, high) and the Flag place/remove input format.
- The `flagQuota` blend of volume and army size ("deliberately fuzzy", [22](22-behavior-interface.md)).
- Prefer a design with no new special cases. A limitation is acceptable if it avoids one.

## Inherited

- [22](22-behavior-interface.md): Doctrine is per faction × UnitType, shape declared by the type; Recruitment adds at most one unit per tick.
- [42](42-behaviour-attributes.md): monotonic contract per Doctrine parameter.
- [43](43-doctrine-change-rate.md): no rate limit.
- [44](44-flag-look-prototype.md): kinds Attack, Guard, Persuade, Explore; one Flag per anchor per faction; roaming within `FLAG_ROAM_RANGE`.

## Out of Scope

- Tuning values.
