# A unit type is two records, split across the sim/render boundary

A "unit type" is modelled as **two paired records keyed by the same `UnitTypeId`**, not one object: a SimCore-side `UnitType` (`collisionRadius`, `baseMoveSpeed`, `behavior`, `energyLevel(unit)`) holding zero Babylon dependency, and a Renderer-side `UnitTypeVisual` (mesh, sub-meshes, materials, customization hooks) holding everything Babylon-touching. The Renderer resolves a unit's visual by the `UnitTypeId` its `UnitType` carries; headless runs load only the SimCore registry.

## Why

The original ticket ([17](../../issues/17-unittype-config-schema.md)) listed a `mesh` reference alongside sim fields as if one object. But the whole architecture rests on SimCore having **no** Babylon dependency ([02](../../issues/02-sim-render-split.md), [30](../../issues/30-sim-render-module-boundary.md)) — that is what makes the deterministic headless CLI runs ([31](../../issues/31-headless-cli-harness.md), [32](../../issues/32-batch-execution-training.md)) possible. A `mesh` field on a SimCore struct would drag Babylon into SimCore and break that invariant.

## Considered options

- **One `UnitType` object with the mesh typed as an opaque handle SimCore ignores** — rejected: it still couples SimCore's type to a render concept, invites Babylon imports to creep in, and muddies the headless load path.
- **Two registries keyed by a shared id** (chosen) — keeps SimCore Babylon-free and makes the headless path literally "don't load the visual registry."

## Consequences

- Adding a unit type means authoring in two places (sim + visual). Accepted: it's the price of the clean boundary, and the shared `UnitTypeId` enum keeps them from drifting apart silently (missing-key lookups hard-fail at load).
- `EnergyLevel` stays SimCore-side (it drives behaviour); the Renderer's fill visual is a pure consumer that reads it and divides by 1000.

## Amended

[ADR 0005](0005-health-replaces-energy.md) removed `energyLevel(unit)`. SimCore-side `UnitType` now carries `maxHealth(faction)` and `initialState()` instead. The two-record split is unchanged.

[29](../../issues/29-mesh-submesh-customization.md) dropped the "customization hooks" from `UnitTypeVisual` for now. It is `{ id, createMesh(scene) }`, with its footprint scaled from the SimCore `collisionRadius`, so the visual record reads one sim constant. The two-record split is unchanged.

[39](../../issues/39-unit-motion-visual-hop-roll.md) adds the required `motion: Hop | Roll` to `UnitTypeVisual`. The visual side now reads a second sim constant, `weight`, for the hop height. Appearance still stays out of `UnitType`.
