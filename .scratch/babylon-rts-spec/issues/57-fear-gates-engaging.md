# Fear gates engaging

Type: grilling
Status: open

## Question

User, 2026-12-11: a unit moves toward a visible enemy and attacks it, "unless something like fear prevents them from doing so". [56](56-engage-visible-enemies.md) made every player unit engage with no gate. This issue decides what holds a unit back, and how.

Today:
- Every player unit heads for the nearest visible non-Neutral unit within `CHASE_RANGE` = 10 cells of itself, before it serves its Flag or follows its role ([56](56-engage-visible-enemies.md)).
- Fear already shades routes: `caution` × lack of courage raises `fogCost` and `dangerCost` (engine ticket [26](../../babylon-rts-engine/issues/26-starter-roster-demo.md), decision 5).
- A hurt unit leaves its Flag below `caution − (courage + loyalty)/4` of MaxHealth (`leaves`). Once unassigned, it still engages.

## Points to settle

- **What fear does:** gate engaging (engage or not), shorten its range, or also make a unit flee.
- **Inputs:** courage, Doctrine `caution`, the Health share, the odds (own units vs visible foes).
- **A hurt unit** that left its Flag: does it still engage?
- **Directions:** T42.7 and T42.8 gain pairs. More courage never lowers engaging, and `caution` declares its own direction ([42](42-behaviour-attributes.md)).
- Prefer a design with no new special cases. A limitation is acceptable if it avoids one.

## Inherited

- [56](56-engage-visible-enemies.md): engaging comes before `serveFlag`. The range is counted from the unit, the assignment stays, and every type strikes.
- [42](42-behaviour-attributes.md): a trait pushes a decision the same way in every type, or not at all. Doctrine is monotonic.

## Out of Scope

- Directly controlled unit types ([56](56-engage-visible-enemies.md), Out of Scope).
- Neutral units engaging anyone ([23](23-faction-ownership-model.md)).
