# Behavior interface

Type: grilling
Status: resolved
Blocked by: 17, 18

## Question

Define the shared Behavior interface each unit type's strategy class implements (per [05](05-behavior-architecture.md)): method signatures, what a Behavior can read from the unit/world/tick, and what actions it can issue.

## Inherited from 18

- Unit is plain data. Per-type mutable state lives in `unit.state`, a discriminated union on `typeId` ([18](18-unit-individual-value-schema.md)).
- Still open here: which Unit fields a Behavior may write directly and which only through issued actions, and the Unit container/storage (with [30](30-sim-render-module-boundary.md)).

## Answer

**No unit Commands — indirect control** ([ADR 0010](../docs/adr/0010-indirect-control-doctrine-flags.md)). Players (human or AI) never instruct units. The **Command** concept from [19](19-movement-model.md) is retired. Player input is two things, and each unit's Behaviour decides what to do from them:
- **Doctrine**: a parameter record per faction × `UnitTypeId` (e.g. "tanks: max cautious"). Its shape is declared by the UnitType, like `UnitState`. It lives in faction state ([23](23-faction-ownership-model.md)).
- **Flag**: a faction-owned marker with a `kind` (e.g. attack, defend) and a `volume` (e.g. low, mid, high).

The exact Doctrine parameters, flag kinds and volumes are iterated after the first prototype.

**Interface.** `dt` from [05](05-behavior-architecture.md) is dropped, because ticks are fixed ([07](07-sim-timestep.md)).

```ts
interface Behaviour<S> {
  update(unit: Readonly<Unit>, view: BehaviourView): BehaviourResult<S>;
  considerFlag(unit: Readonly<Unit>, flag: Flag, view: BehaviourView): boolean; // accept?
}

interface BehaviourResult<S> {
  state?: S;                       // omitted = unchanged
  moveIntent?: MoveIntent | null;  // omitted = unchanged, null = cancel
  leaveFlag?: true;
  effects?: Effect[];
}

interface BehaviourView {          // read-only, start-of-tick
  tick: int;
  rng: KeyedRng;
  grid;           // explored cells only (26) — amended by 26: the faction's Terrain memory, plus isVisible(cell)
  ownUnits;       // every field
  visibleOthers;  // observable fields only
  flags;          // own faction
  doctrine;       // own faction × this unit's type
  faction;        // own faction's tech state (23)
}
```

**Write scope.** A Behaviour affects only its own unit, and only through its returned result: `state`, `moveIntent`, and leaving its flag. Anything that touches another unit or the world is an emitted **Effect**: damage, spawn, morph, despawn, faction change. The engine resolves Effects in their own phase. _(Amended by [35](35-morph-runtime-spawn.md): morph is a self field on the result, not an Effect.)_ A Behaviour never mutates its inputs.

**Read view.**
- **Snapshot.** Every read during the Behaviour phase sees the start-of-tick world, so the result doesn't depend on UnitId order. Since Behaviours only return results, and the engine commits them all after the phase, nothing changes mid-phase and the snapshot needs no copy.
- **Fog.** The view holds all own-faction units, plus only the other units the faction currently sees (visibility predicate from [25](25-fog-visibility-computation.md)). The Grid is also fogged: a Behaviour sees only the cells its faction has explored ([26](26-fog-state-representation.md)).
- **Exposure.** A visible other-faction unit exposes only observable fields: `id`, `typeId`, `factionId`, `position`, `heading`, `speed` and `health`. Own-faction units expose every field, including `state`, `moveIntent`, `path`, `moveOutcome` and `flagAssignment`.
- **Storage.** The view promises only lookup by `UnitId` and iteration in ascending `UnitId`. The container itself belongs to [30](30-sim-render-module-boundary.md).

**Flag.** `{ id: FlagId, factionId, kind, volume, anchor: Cell | UnitId }`. A faction may hold many flags, and only its own Behaviours see them.
- A `UnitId` anchor must be an own-faction unit (escort or defend). Attacks anchor to a Cell, so enemy anchors never need fog handling.
- A flag dies when its anchor unit dies or leaves the faction. All its assignees are cleared.
- A morph moves the anchor to the new `UnitId` ([35](35-morph-runtime-spawn.md)). _(Moot per 35: a morph keeps its `UnitId`.)_
- There's no cap on placing flags.

**Recruitment: the Flag recruits, the unit decides.**
- New common Unit field `flagAssignment: FlagId | null`, written by the engine. A unit holds at most one assignment.
- Each tick, flags are processed in `FlagId` order. A flag under quota asks candidates one at a time via `considerFlag` until one accepts:
  1. own-faction units with no assignment, by distance to the anchor;
  2. then units assigned to another flag, by distance. Accepting moves them to this flag.
  - `UnitId` breaks ties, and the anchor unit is never a candidate.
- At most **one recruit per flag per tick**. Flags are handled one after another, so flag 2 sees flag 1's recruit from this tick. This is deterministic.
- **Quota** is one shared pure engine function `flagQuota(volume, faction) => int`. It's deliberately fuzzy: a blend of an absolute count and army size, in integer math, tuned after the prototype. A bigger army staffs each flag with more units and can serve more flags. A small army simply under-serves extra flags.
- **Leaving is voluntary only.** A unit leaves by returning `leaveFlag: true` (low health, scared, exhausted, …). A flag never releases a unit; once over quota, it just stops recruiting.

**Randomness.** `view.rng` is a counter-based generator keyed by (matchSeed, tick, `UnitId`, phase), plus `FlagId` inside `considerFlag`. It returns integers only. A unit's rolls never depend on how many draws other units made.

**Tick phases** (amends [19](19-movement-model.md)):
0. **Recruitment.**
1. **Behaviours**, which return results.
2. **Commit** all results: `state`, `moveIntent` (a new intent resets `moveOutcome` and re-paths, per 19), and `leaveFlag`.
3. **Effects.** These apply in (emitter `UnitId`, emit index) order.
   - Damage adds up and is floored at 0. _(Catalogue set by [49](49-effect-catalogue-combat.md): damage, heal, Spawn, terrain. Only damage is hostile, and a stale target is dropped.)_
   - An Effect whose target is already gone this phase (e.g. despawned by a morph) is dropped. _(Per 35, a morph no longer despawns.)_
   - Spawn and morph are fit-checked one at a time against pre-movement positions ([ADR 0009](../docs/adr/0009-units-never-overlap.md)), so the lower id wins contested space.
4. **Movement** ([19](19-movement-model.md)).
5. **Deaths**, still at end of tick ([18](18-unit-individual-value-schema.md)). This clears flags anchored to dead units. End-of-tick was kept over "deaths before movement" so the movement phase can deal damage later.

**New CONTEXT terms:** **Behaviour**, **Effect**, **Doctrine**, **Flag**, **Flag assignment**, **Recruitment**, **Quota**. **Command** is removed.

## Testing Decisions

Moved to [33](33-testing-strategy-scope.md#catalogue) as `T22.*`.

## Out of Scope

- The Effect catalogue (exact kinds and payloads) and combat rules. _(Resolved by [49](49-effect-catalogue-combat.md): damage, heal, Spawn, terrain. There is no engine combat.)_
- Doctrine parameter sets, flag kinds and volumes, and the `flagQuota` formula, all iterated after the prototype.
- The visibility predicate and explored-state representation: [25](25-fog-visibility-computation.md), [26](26-fog-state-representation.md).
- Unit container/storage: [30](30-sim-render-module-boundary.md).
- Morph and spawn mechanics: [35](35-morph-runtime-spawn.md).
- How players or AI submit Doctrine and Flag changes (the AI action API).

## Amended by 23

[23](23-faction-ownership-model.md):
- `BehaviourResult` gains a self **Conversion** field (for now, only to Neutral). It is applied at Commit and does three things: it clamps health, clears `flagAssignment`, and kills flags anchored to the unit. "Faction change" stays an Effect only for changing *other* units (the neutral → faction mechanism is deferred).
- Players have a third input: **Tech decisions**, alongside Doctrine and Flags.
- In the Effects phase, a hostile Effect whose emitter is currently Neutral is dropped.

## Amended by 29

[29](29-mesh-submesh-customization.md): the observable fields gain `maxHealth`, which the engine derives from the owner faction's Tech state when it builds the view. Without it, a viewer couldn't compute an enemy's fill, since it holds only its own Tech state. Observable fields are now `id`, `typeId`, `factionId`, `position`, `heading`, `speed`, `health`, `maxHealth`.

## Amended by 30

[30](30-sim-render-module-boundary.md):
- **Inputs phase.** Tick order gains a first phase: **Inputs → Recruitment → Behaviours → Commit → Effects → Movement → Deaths → Terrain memory refresh** ([26](26-fog-state-representation.md)). Player inputs that arrive during tick N are applied at the start of tick N+1, in `(factionId, arrival order)`, and stamped with that tick. Invalid inputs are dropped there. This resolves "how players or AI submit Doctrine and Flag changes" for timing.
- **Storage.** The unit container is one `Map<UnitId, Unit>`. Iteration in ascending `UnitId` follows from insertion order, because units are inserted only at spawn with a fresh, highest id.
- `BehaviourView` is built from the same pure data as the Faction view. `grid`/`isVisible` are helpers over typed arrays.

## Amended by 34

[34](34-pathfinding.md):
- Tick order gains **Pathing** before Movement: **Inputs → Recruitment → Behaviours → Commit → Effects → Pathing → Movement → Deaths → Terrain memory refresh**.
- A returned `moveIntent` sets `repathPending` only if it differs from the current one. A Behaviour that re-issues an identical intent causes no re-path.
- A `PathStyle` with `fogCost < 1`, `dangerCost < 0` or `crowdCost < 0` is a malformed result and throws.

## Amended by 35

[35](35-morph-runtime-spawn.md):
- Morph is no longer an Effect. `BehaviourResult` gains the self field `morph?: UnitTypeId`, resolved in the Effects phase at the unit's own (emitter `UnitId`) slot, interleaved with Spawn Effects.
- A morph keeps the `UnitId` ([ADR 0015](../docs/adr/0015-morph-keeps-unitid.md)), so the anchor move ("A morph moves the anchor to the new `UnitId`") is moot. Anchors and `flagAssignment` are simply unchanged.
- A Spawn Effect is `{ typeId, position, heading? }`, fit-checked once and refused on failure, with no placement search and no outcome feedback.

## Amended by 42

[42](42-behaviour-attributes.md), [ADR 0016](../docs/adr/0016-traits-common-unit-field.md):
- **Doctrine is monotonic.** Moving a Doctrine parameter one way never pushes any unit's decision the other way. Each parameter declares, with the Doctrine shape, which decisions it pushes which way. The contract suite checks this (T42.8).
- Behaviours also read `traits` (own unit and other own-faction units, all fields). Each trait has a fixed direction in every type (T42.7).

## Amended by 44

[44](44-flag-look-prototype.md) (user, 2026-12-05):
- **Kinds are set:** Attack, Guard, Persuade, Explore. Every kind recruits; there is no non-recruiting zone kind. Volumes and `flagQuota` stay deferred. (Patrol was merged into Guard on 2026-12-06.)
- **Get close, then roam** (2026-12-06): a unit serving any Flag moves as close to its anchor as it can. Once it arrives or its `moveOutcome` is Unreachable, it roams, picking its own spots within `FLAG_ROAM_RANGE` = 4 cells of the anchor, never a fixed spot. Explore completes at that point instead (below), so its units never roam.
- **Persuade** sends units to win over Neutral units. It needs the neutral → faction mechanism, still deferred (amendment by 23).
- **Anchors per kind:** only Guard may anchor to a `UnitId` (own faction only). Attack, Persuade and Explore anchor to a Cell only. A placement that breaks this is an invalid input, dropped in the Inputs phase.
- **One Flag per anchor per faction.** Placing on an anchor the faction already flags is remove + place: the old Flag dies (assignees cleared), the new one gets a fresh `FlagId` and recruits from zero. This replaces "no cap on placing flags" for the same anchor.
- **Flag completion:** `BehaviourResult` gains the self field `completeFlag?: true`. At Commit it kills the unit's assigned Flag, as if removed, and clears all its assignees. It is ignored for an unassigned unit. Several assignees completing in one tick kill the Flag once. The engine has no kind-specific rule: an Explore Behaviour completes on arrival or on `moveOutcome` unreachable.
