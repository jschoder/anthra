# Traits (was: Behaviour attributes, D&D-style)

Type: grilling
Status: resolved

## Question

Define the attributes a Behaviour combines into its graded decisions, modelled on classic Dungeons & Dragons-style ability scores (e.g. courage, wisdom, constitution). The outputs are integer gradients, not enums. Examples: a MoveIntent's PathStyle weights ([34](34-pathfinding.md)), whether to accept a Flag's Recruitment, when to leave a Flag, and the Conversion thresholds (hunger, frustration…, [23](23-faction-ownership-model.md)).

## Points to settle

- The attribute set and its integer ranges.
- Where attributes live: a per-UnitType preset, per-Unit values rolled at spawn from the seeded RNG (D&D-style individual variance), or both. Per-Unit values would be new Unit fields ([18](18-unit-individual-value-schema.md)), and whether they are Observable fields ([29](29-mesh-submesh-customization.md)).
- Modifiers: health, UnitState, Doctrine, Tech state, Flag kind/volume. Which inputs may scale which attribute.
- The shared formula style (e.g. ability score → modifier) vs. each Behaviour writing its own integer math.

## Inherited from 34

- PathStyle is not an enum. It is a record of integer weights (e.g. a fog cost and a danger cost) that the unit's Behaviour computes per MoveIntent from several factors ([34](34-pathfinding.md)).
- For now each UnitType has its own preset values, which its Behaviour turns into the PathStyle. This ticket replaces those presets with attribute-driven ones.
- "More scared units avoid fog more" is the motivating example.

## Answer

Resolved 2026-12-05 (grilling with the user).

**Traits are a common Unit field, not UnitState** ([ADR 0016](../docs/adr/0016-traits-common-unit-field.md)). A **Trait** is one integer describing a unit's nature. Every unit carries every trait of one shared catalogue, as `traits: Record<TraitName, int>`, the way D&D gives every creature all six ability scores. The engine never reads them, except to roll them and keep them. Only Behaviours combine them into decisions.

**Catalogue: mental traits only.** Physical stats stay with the UnitType functions (`maxSpeed`, `maxHealth`, `weight`), whose constants are authoritative, so a `strength` trait would either duplicate them or override them. Each trait must drive at least one existing decision:

| Trait | Drives |
|---|---|
| `courage` | PathStyle `fogCost` and `dangerCost`, `leaveFlag` (e.g. at low health) |
| `sociability` | PathStyle `crowdCost`, `considerFlag` |
| `loyalty` | Conversion to Neutral, `leaveFlag`; later, how easily a Neutral unit is won over |
| `charisma` | a candidate's `considerFlag` for a Flag anchored to this unit; later, the strength of a persuade Effect |

Left out until a decision needs them: wisdom/intelligence, and discipline (how strongly Doctrine applies). The set is tuned after the prototype, like Doctrine parameters ([22](22-behavior-interface.md)).

**Scale and roll.**
- Every trait is an integer in `0–1000`, the scale of PathStyle costs ([34](34-pathfinding.md)) and sub-units.
- Each UnitType declares `traitRanges: Record<TraitName, { min, max }>`, with `0 ≤ min ≤ max ≤ 1000`, for every trait. A missing or invalid range is a load error.
- Roll: three uniform integer draws `d1..d3` in `[0, 1000]`, then `trait = min + floor((max − min) · (d1 + d2 + d3) / 3000)`. Rolls cluster around the middle of the range and extremes are rare (D&D's 3d6), with one fixed N for every trait and type.
- The rng is keyed by (matchSeed, new `UnitId`, phase "traits"). `UnitId`s are never reused, so no tick is needed, and a unit's roll doesn't depend on other units' draws.

**Fixed for life.** A trait never changes once set. Anything that builds up or drains (hunger, frustration, anger, a future `veterancy`) is ordinary `UnitState`. Tech state, Doctrine, Flags, health and UnitState adjust the *decision* at decision time, never the stored trait. This mirrors D&D: base scores are fixed, and conditions and buffs sit on top.

**Spawn.**
- Every new unit's traits are rolled, whether it is placed at level load or spawned two hours in. Placement data carries no traits.
- The exception: a Spawn Effect may hand over a full trait set, `{ typeId, position, heading?, traits? }` (amends [35](35-morph-runtime-spawn.md)). The spawner chooses the values, e.g. by rolling with its own `view.rng` and its own bias ("a brave spawn point"). Handed-over values must be integers in `0–1000` for every trait, or the result is malformed and throws. They are not checked against the type's ranges, which only govern rolling.
- `UnitState` always starts as `initialState()`, which takes no arguments. No `state` is handed over at Spawn.

**Morph and Conversion keep traits as they are.** A scout with `courage = 3` that morphs into a tank (range 10–18) stays a very cowardly tank. Rescaling or clamping would change a trait, which breaks "fixed for life", and would add an engine rule that exists only for morphs. A morph-heavy army therefore leans toward its source type's personality. A Behaviour that dislikes this can decline to morph a coward.

**Morph copies shared UnitState fields** (amends [35](35-morph-runtime-spawn.md)). The new `state` is the new type's `initialState()` with every top-level field that both types' `UnitState`s declare copied over. An angry unit stays angry when it grows.
- **Naming rule:** a top-level `UnitState` field name means the same thing, on the same scale and with the same shape, in every type. Same-named fields of different shape are caught by a registry test. Different meanings under one name are caught only by review.
- **Limits are the new Behaviour's job.** It brings copied values within its own limits on its first `update`. The engine knows no UnitState limits (e.g. a scout's `ammo = 30` copied into a tank that holds 5).
- There is no `state` handover on the morph request, so `morph?: UnitTypeId` stays unchanged. A morph that wants a field reset has the new Behaviour reset it.

**Visibility.** Traits are not Observable fields. A Faction view shows them for own units only, which includes the owning Player, AI or human, and every own-faction Behaviour. Other factions never receive them ([37](37-faction-view-observer-view.md)). The Observer view shows them. For charisma to cross factions, the persuader reads its own charisma and emits an Effect. That waits for the deferred Neutral → faction Conversion (map.md).

**Monotonic contracts, free formulas.**
- **Doctrine:** moving a Doctrine parameter one way never pushes any unit's decision the other way. Personality shades how far a unit goes, Doctrine steers the direction. Each Doctrine parameter declares, with its shape, which decisions it pushes which way. Panic-style reversals are ruled out.
- **Traits:** raising a trait moves decisions in a fixed direction in every type, or not at all (a type may ignore a trait):
  - `courage`↑: `fogCost` and `dangerCost` don't rise, and `leaveFlag` doesn't become more likely.
  - `sociability`↑: `crowdCost` doesn't rise, and `considerFlag` doesn't become less likely to accept.
  - `loyalty`↑: Conversion to Neutral and `leaveFlag` don't become more likely.
  - the anchor's `charisma`↑: the candidate's `considerFlag` doesn't become less likely to accept.
- A "berserker" type where courage means *more* caution needs its own `UnitState` field instead.
- **No shared formula** (no D&D score→modifier). Each Behaviour does its own integer math within these contracts. A helper is extracted later if the prototype shows the math repeating.

**PathStyle presets** ([34](34-pathfinding.md)): the per-type preset values become base values that a Behaviour combines with traits, Doctrine and situation.

**New CONTEXT terms:** **Trait**. Updated: **Unit**, **UnitType**, **UnitState**, **Morph**, **Spawn**, **Doctrine**.

## Testing Decisions

Moved to [33](33-testing-strategy-scope.md#catalogue) as `T42.*`.

## Out of Scope

- Tuning the catalogue, ranges and per-type `traitRanges`: after the prototype.
- The persuade Effect and Neutral → faction Conversion (map.md).
- How a Behaviour turns traits into numbers: per Behaviour, within the contracts.
- Doctrine change rate: [43](43-doctrine-change-rate.md).

## Amends

- [17](17-unittype-config-schema.md): UnitType gains `traitRanges`. `initialState()` is unchanged.
- [18](18-unit-individual-value-schema.md): new common field `traits`. Spawn rolls it, and placement can't set it.
- [22](22-behavior-interface.md): Doctrine parameters are monotonic and declare their directions.
- [23](23-faction-ownership-model.md): a Conversion keeps `traits`.
- [34](34-pathfinding.md): PathStyle presets become base values combined with traits.
- [35](35-morph-runtime-spawn.md): the Spawn Effect gains `traits?`, and a morph keeps `traits` and copies shared `UnitState` fields.
- [37](37-faction-view-observer-view.md): other-faction units never carry `traits` (T37.2).
