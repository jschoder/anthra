# Unit individual/mutable value schema

Type: grilling
Status: resolved
Blocked by: 17

## Question

Define the schema for a Unit's individual, changeable values and how they relate to their UnitType's shared config (which fields are per-instance overrides vs. computed vs. inherited defaults).

## Answer

**Shape.** A `Unit` is **plain serialisable data**: a common field set plus a per-type `state` record, as a discriminated union on `typeId`:

```ts
type Unit = UnitCommon & (
  | { typeId: UnitTypeId.Tank;  state: TankState }
  | { typeId: UnitTypeId.Globe; state: GlobeState }
  // ...
);
```

Each `UnitType` declares its own state type beside its behaviour. Since behaviour is shared and stateless ([17](17-unittype-config-schema.md)), `state` is where every per-type mutable value lives: ammo, charge, behaviour state-machine phase, and so on.

**Common fields:**

| Field | Type | Mutable | Notes |
|---|---|---|---|
| `id` | `UnitId` (int) | no | Monotonic counter per match, starting at 1, assigned at spawn, **never reused**. Ticks iterate units in ascending `UnitId` order, so order is deterministic. A dead unit's id stays invalid, so stale references (e.g. AI actions) fail cleanly. |
| `typeId` | `UnitTypeId` | **no** | A reference by id only, never to the `UnitType` object. A morph is a despawn plus a new spawn, which gives a new `UnitId`. _(Reversed by [35](35-morph-runtime-spawn.md)/[ADR 0015](../docs/adr/0015-morph-keeps-unitid.md): mutable, and a morph keeps the `UnitId`.)_ |
| `factionId` | `FactionId` | **yes** | Capture/conversion is allowed. On change, health is clamped to the new faction's max (see below). The `FactionId` type and how neutral is represented belong to [23](23-faction-ownership-model.md). |
| `position` | `Position` | yes | Per [13](13-coordinate-system.md). |
| `health` | int | yes | Absolute value. See **Health**. |
| `heading` | `Heading` (int `0–4095`) | yes | Binary angle. See **Heading**. |
| `state` | per-type `UnitState` | yes | The discriminated-union payload. |

[19](19-movement-model.md) may add movement fields (target, velocity) to the common set, since the engine applies movement, not the behaviour.

_Amended by [19](19-movement-model.md):_ the added common fields are `moveIntent` (written by the Behaviour), plus `moveOutcome`, `speed`, `blockedTicks` and `path` (written by the engine). `baseMoveSpeed` below is now `maxSpeed(unit, faction)`.

**No per-instance overrides.** `UnitType` constants (`collisionRadius`, `baseMoveSpeed`, …) are authoritative. A Unit never shadows or copies them. Per-unit variation comes from modifiers computed from the unit's state, and a unit that needs different constants is a different `UnitType`.

**Health replaces energy** ([ADR 0005](../docs/adr/0005-health-replaces-energy.md)). There is no separate energy concept, and `EnergyLevel` is removed.
- `health` is an absolute stored integer. `UnitType.maxHealth(faction) => int` is a pure function of the faction's tech state (shape is decided in [23](23-faction-ownership-model.md)), so a future tech tree can raise or lower max health per unit type and faction.
- **Max change:** health is never rescaled. If max goes from 100 to 150, a unit at 80 stays at 80/150. If max drops, health is clamped to the new max.
- **Clamp at change event:** since `maxHealth` is pure in faction state, only two events can move a unit's max: a faction tech-state change, or a change of the unit's `factionId`. Both paths clamp the affected units. Invariant: stored `health ≤ maxHealth(faction)` always.
- **Death:** health is floored at 0. Units at 0 are removed at a fixed step at the end of the tick, which makes the result independent of update order within the tick. The `UnitId` is retired. There is no corpse record.
- **Fill:** the Renderer computes fill level = `health / maxHealth(faction)` as a float. It's cosmetic and never enters SimCore. Behaviours branch on absolute health, and relative thresholds use integer cross-multiplication (e.g. `health * 10 < max * 3` for under 30%).

**Heading** ([ADR 0006](../docs/adr/0006-binary-angle-heading.md)). The name is "Heading" because "Facing" is the camera's term.
- Sim-relevant: behaviours, movement ([19](19-movement-model.md)) and fog ([25](25-fog-visibility-computation.md)) may read it.
- Binary angle, an integer `0–4095` (about 0.088° per step). Wrapping is `h & 4095`, which handles negatives with no extra code. The shortest-turn delta is `((a - b + 2048) & 4095) - 2048`.
- Convention: `0` = +X, increasing toward +Z (counter-clockwise seen from above, Babylon left-handed Y-up). `dx = cos(h)`, `dz = sin(h)`, matching `atan2(dz, dx)`.
- SimCore trig uses only a fixed-point sine lookup table (quarter turn = 1024, so the same table gives cos), never `Math.sin`.
- Authored degree values are rounded once at load. The debug formatter prints both the raw value and degrees to 0.1°, e.g. `682 (59.9°)`.
- The Renderer converts to mesh `rotation.y` at the sim/render boundary.

**Value rule.** Unit fields, including `state`, may hold only:
- safe integers
- booleans
- string-enum values
- `Position`
- `UnitId` references
- nested plain records or arrays of these.

No floats, `Map`, `Set`, `Date`, functions or class instances. JSON round-trips exactly, and a snapshot hash is just key-sorted serialisation. A `UnitId` reference may go stale after death, so readers must resolve it and handle "gone".

**Spawn.**
- Placement supplies `typeId`, `factionId`, `position`, and an optional `heading` (default `0`).
- SimCore assigns `id`, sets `health = maxHealth(faction)` (full), and sets `state = UnitType.initialState()`.
- Placement cannot set `health` or `state`.

**Downstream ripples:**
- [17](17-unittype-config-schema.md) amended: `energyLevel(unit)` is dropped, and `maxHealth(faction)` and `initialState()` are added.
- [09](09-fill-percentage-semantics.md) superseded: fill is the health fraction, not a per-type attribute function.
- [28](28-fill-percentage-function-contract.md) is moot: the fill contract is just `health / maxHealth(faction)`.
- [22](22-behavior-interface.md) decides who may write which Unit fields, and the Unit container/storage (with [30](30-sim-render-module-boundary.md)).
- [23](23-faction-ownership-model.md) owns `FactionId`, neutral representation, and the faction tech state that feeds `maxHealth`.
- [19](19-movement-model.md) may extend the common fields and uses Heading plus the lookup table.
- [25](25-fog-visibility-computation.md) may read Heading (e.g. vision cones).

## Amended by 22

[22](22-behavior-interface.md):
- New common field `flagAssignment: FlagId | null`. It's written by the engine at Recruitment, cleared by a voluntary `leaveFlag` or by the flag's death, and spawns as `null`.
- A Behaviour writes `state` and `moveIntent` only through its returned result, never by mutation.
- Unit storage belongs to [30](30-sim-render-module-boundary.md). The Behaviour view promises only lookup by `UnitId` and ascending-id iteration.

## Amended by 35

[35](35-morph-runtime-spawn.md), [ADR 0015](../docs/adr/0015-morph-keeps-unitid.md):
- `typeId` is **mutable**, and only a morph changes it. A morph keeps the `UnitId` and isn't a despawn plus a new spawn. `state` is replaced with the new type's `initialState()` in the same step.
- On a morph, `health` is clamped to the new `maxHealth(faction)` and never raised.
- The spawn rule above now applies only to Spawn Effects and level placement.

## Amended by 42

[42](42-behaviour-attributes.md), [ADR 0016](../docs/adr/0016-traits-common-unit-field.md):
- New common field `traits: Record<TraitName, int>` (each `0–1000`), fixed for the unit's life.
- Spawn rolls it from the type's `traitRanges`, unless a Spawn Effect hands over a full set. Placement can't set it, so level-placed units always roll.
- A morph and a Conversion keep it unchanged.
- On a morph, `state` is the new type's `initialState()` with every top-level field that both types declare copied over (amends the [35](35-morph-runtime-spawn.md) amendment above).
