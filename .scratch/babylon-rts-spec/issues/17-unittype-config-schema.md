# UnitType config schema

Type: grilling
Status: resolved

## Question

Define the shared/general config schema every UnitType carries (mesh reference, collision radius, base movement speed, behavior class reference, etc.) — the fields common to a unit type regardless of individual unit instances.

## Answer

**Nature — code-defined registry.** Unit *types* are authored in TypeScript, not external data. Because a type holds a behaviour (a class instance) and an energy function, it can't serialise to JSON. The data-driven/JSON layer is unit *placement* (which type spawns where — the deferred starting-placement format), which references types by id.

**Two records, one key.** Since SimCore carries no Babylon dependency ([02](02-sim-render-split.md), [30](30-sim-render-module-boundary.md)), the "shared config" is split — see [ADR 0004](../docs/adr/0004-unittype-sim-render-split.md):

- **`UnitType`** (SimCore-side): `{ id, collisionRadius, baseMoveSpeed, behavior, energyLevel(unit) }`, plus a marked extension point for future per-type sim constants.
- **`UnitTypeVisual`** (Renderer-side): mesh / sub-mesh setup, materials, and the mesh-customization hooks of [29](29-mesh-submesh-customization.md) — everything Babylon-touching. Looked up by the same id. Headless runs ([31](31-headless-cli-harness.md)) load only the SimCore registry.

**Identity.** `UnitTypeId` is a **string-valued TypeScript enum** (e.g. `Tank = 'tank'`) — the exhaustive key for both registries and the one field that crosses into placement JSON. Missing-key lookups are a hard load-time error, matching the strict-validation stance of [14](14-grid-cell-data-structure.md).

**SimCore `UnitType` fields:**

| Field | Type | Notes |
|---|---|---|
| `id` | `UnitTypeId` | Shared key into both registries. |
| `collisionRadius` | integer **sub-units** | The footprint `Position` deliberately doesn't carry ([13](13-coordinate-system.md)). Keeps collision checks ([20](20-collision-unit-vs-unit.md), [21](21-collision-unit-vs-height1-cell.md)) in pure integer math. |
| `baseMoveSpeed` | integer **sub-units per tick** | Native unit for the fixed-tick sim ([07](07-sim-timestep.md), [19](19-movement-model.md)); `base` = the type's baseline before per-instance/energy/terrain modifiers. |
| `behavior` | shared **stateless** Behaviour instance | One instance per type, all units run through it ([05](05-behavior-architecture.md), [22](22-behavior-interface.md)); `update(unit, world, dt)` reads/writes state *on the unit*, holding none itself. |
| `energyLevel(unit)` | `(unit) => EnergyLevel` | Pure, derived, never-stored integer `[0,1000]` per-mille. SimCore behaviour may branch on it (`0` = exhausted); the Renderer divides by 1000 for fill. Fixed-point (not float) to preserve cross-replay determinism. |

Faction is **not** here (per-instance ownership, [23](23-faction-ownership-model.md)); mesh/materials are **not** here (they're `UnitTypeVisual`).

**Behaviour is a single shared stateless instance (option b, not per-unit instances).** Chosen over per-unit behaviour objects so there's no hidden per-instance behaviour state to serialise or desync in headless replays ([32](32-batch-execution-training.md)), and it's lighter for the many-units training harness. **Consequence:** *all* per-unit mutable state must be modelled explicitly on the `Unit` ([18](18-unit-individual-value-schema.md)) — nothing tucked into behaviour private members.

**Downstream ripples:**
- [18](18-unit-individual-value-schema.md) becomes the *sole* home of per-unit mutable state; `EnergyLevel` is derived from those values, not stored.
- [22](22-behavior-interface.md) inherits the shared-stateless constraint.
- [28](28-fill-percentage-function-contract.md) is **reframed**: energy now lives in SimCore (`UnitType.energyLevel`), so the Renderer-side "fill contract" is just "read `energyLevel`, divide by 1000, draw the fill."
- [29](29-mesh-submesh-customization.md) lands on `UnitTypeVisual`.

Scope note: the concrete energy formula and any base attribute values it reads are deferred with the attribute model (already flagged in `map.md`); this ticket fixes the *container* and the `energyLevel` *signature*, not the metrics.

## Amended by 18

[18](18-unit-individual-value-schema.md) / [ADR 0005](../docs/adr/0005-health-replaces-energy.md): `energyLevel(unit)` and the `EnergyLevel` concept are **dropped**. `UnitType` gains:
- `maxHealth(faction) => int`: pure, reads the faction's tech state.
- `initialState() => UnitState`: the per-type mutable record a new unit starts with.

Fill is now `health / maxHealth(faction)`, computed in the Renderer.

## Amended by 19

[19](19-movement-model.md) / [ADR 0007](../docs/adr/0007-inertial-steering.md):
- `baseMoveSpeed` is **replaced** by `maxSpeed(unit, faction) => int` (sub-units/tick). It's pure and derived, and each type applies its own modifiers (e.g. a health threshold).
- New `weight: int ≥ 1`. `turnRate`, `accel`, `decel` and `stopTurnAngle` are derived from it by engine-wide `K / weight` formulas, so they aren't per-type fields.

## Amended by 20

[20](20-collision-unit-vs-unit.md): `collisionRadius` is an integer `≥ 1` sub-units, validated at load. There is no "0 = non-colliding" mode and no upper bound here. The registry-wide minimum radius also bounds the engine's `MAX_STEP` ([ADR 0008](../docs/adr/0008-endpoint-collision-global-step-cap.md)).

## Amended by 21

[21](21-collision-unit-vs-height1-cell.md): `collisionRadius` is capped at `≤ 500`, validated at load, so a unit is never wider than one cell. The `MAX_STEP` assert is now `MAX_STEP + 1 < 2 · min(collisionRadius)` ([ADR 0008](../docs/adr/0008-endpoint-collision-global-step-cap.md)).

## Amended by 29

[29](29-mesh-submesh-customization.md): `UnitTypeVisual` = `{ id, createMesh(scene) => Mesh }`. It's one mesh built in code from geometric shapes, and all of it fills. Its X/Z footprint lies inside a radius-1 circle, and the Renderer scales it by `collisionRadius / 1000`. There are no mesh-customization hooks for now.

## Amended by 33

[33](33-testing-strategy-scope.md) / [ADR 0013](../docs/adr/0013-unittype-registry-injected.md): the SimCore registry is passed to `createMatch` as a required argument, not imported globally. `UnitTypeId` is a string-valued enum **per registry**: the game has its own, and tests use a fixture registry with its own enum. It is no longer one exhaustive enum for the whole codebase. A level that places a `UnitTypeId` the passed registry lacks is a load error.

## Amended by 34

[34](34-pathfinding.md): `collisionRadius ≤ MAX_RADIUS = 450` (replaces `≤ 500`), and a load assert ties it to `weight`: `max(1, ACCEL_K / weight) · ALIGN_SAFETY ≤ 500 − collisionRadius`.

## Amended by 42

[42](42-behaviour-attributes.md), [ADR 0016](../docs/adr/0016-traits-common-unit-field.md): UnitType gains `traitRanges: Record<TraitName, { min, max }>`, with `0 ≤ min ≤ max ≤ 1000` for every trait in the catalogue. A missing or invalid range is a load error. The ranges govern only the roll at Spawn. `initialState()` keeps taking no arguments.
