# 30 — MoveIntent `useMaxSpeed` and `ROAM_SPEED` (SimCore)

**What to build:** Map decision 58, engine part. `MoveIntent` gains an optional boolean `useMaxSpeed`, where absent means `true`. When it is `false`, Movement caps the unit's speed at `min(ROAM_SPEED, MaxSpeed, MAX_STEP)` instead of `min(MaxSpeed, MAX_STEP)`. `ROAM_SPEED = 25` sub-units per Tick (0.25 cells/s) is a SimCore named constant, the same for every type.

**Blocked by:** —

**Status:** done

Reference: Map decision [58](../../babylon-rts-spec/issues/58-roam-when-idle.md). CONTEXT **MoveIntent**.

- [x] `MoveIntent.useMaxSpeed?: boolean` in `src/sim/behaviour.ts`. Result validation accepts the field and throws when it is present and not a boolean (`moveIntent()`, [behaviour.ts:106-114](../../../src/sim/behaviour.ts#L106-L114)).
- [x] `ROAM_SPEED = 25` in `src/sim/movement.ts`, beside `MAX_STEP`. The cap at [movement.ts:100](../../../src/sim/movement.ts#L100) reads it when `useMaxSpeed === false`.
- [x] `sameRoute` ([match.ts:277](../../../src/sim/match.ts#L277)) is unchanged: like `fitRadius`, `useMaxSpeed` doesn't re-plan. Its doc comment says so. Commit already stores the new intent either way.
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): **T58.1, T58.2, T58.3**, and still T19.3–T19.6, T20.5, T33.2, T34.13. The coverage gate holds.

## Implementation notes

- **No game content here.** No game Behaviour sets the field until ticket [31](31-roam-when-idle.md), so the demo is unchanged.
- **The cap only lowers the target speed.** Braking and turn limits already work from `cap`. A unit moving faster than the new cap slows at its own `decel(weight)`, like any other drop in `desired`.
- **T58.2's slow type:** a fixture type with `MaxSpeed` below `ROAM_SPEED` keeps its own `MaxSpeed`.
- **Tests read `ROAM_SPEED`** and never assert its value (spec § Named constants).
- Morph, Tech and Conversion clamp `speed` to `maxSpeed` ([effects.ts:94](../../../src/sim/effects.ts#L94), [inputs.ts:123](../../../src/sim/inputs.ts#L123)). They don't need the roam cap: Movement applies it on the next step.
- No Renderer change: Hop and Slosh read only `speed`.
- **Done:**
  - Validation: `useMaxSpeed` present and not a boolean throws `…moveIntent.useMaxSpeed: expected a boolean, got …`. An explicit `undefined` counts as absent, like `fitRadius`.
  - The cap is `min(MaxSpeed, MAX_STEP, useMaxSpeed === false ? ROAM_SPEED : MAX_STEP)`: `MAX_STEP` still bounds a roam, since nothing at load checks `ROAM_SPEED ≤ MAX_STEP`.
  - Tests:
    - **T58.1** (`test/scenario/behaviour-results.test.ts`): `1`, `"false"` and `null` throw; `true` and `false` pass.
    - **T58.2** (`test/scenario/movement.test.ts`): the top speed to arrival is exactly the cap, for `MaxSpeed` = `MAX_STEP` and `⌊ROAM_SPEED / 2⌋`, with the field `false`, absent and `true`.
    - **T58.3**: no re-path in `test/scenario/pathing.test.ts` (beside T34.13); the cap from that Tick in `test/scenario/movement.test.ts` (speed drops by `decel` on the switch Tick).
  - Mutations, each caught: `sameRoute` comparing `useMaxSpeed` (T58.3); the cap ignoring `useMaxSpeed` (T58.2, T58.3).
  - **Not updated (spec docs):** `spec.md` still gives the MoveIntent shape as `{ target, style, fitRadius? }` and doesn't list `ROAM_SPEED` among the SimCore named constants; ADR 0008 gives the speed as `min(maxSpeed, MAX_STEP)`.
