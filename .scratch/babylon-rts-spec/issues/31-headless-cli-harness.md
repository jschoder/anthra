# Headless/CLI simulation harness

Type: grilling
Status: resolved

## Question

Define how a single game runs headlessly from the command line: the fixed-tick loop driver (per [07](07-sim-timestep.md)), RNG seeding for determinism, and how the SimCore/Renderer boundary from [30](30-sim-render-module-boundary.md) is bypassed entirely in headless mode.

## Inherited from 37

- In headless runs, the AI Players still receive only their Faction views. Any replay or log meant to be viewed later is viewed through the **Observer view** ([37](37-faction-view-observer-view.md)).

## Inherited from 30

- In the browser, SimCore runs in a Web Worker and owns the tick clock ([ADR 0012](../docs/adr/0012-simcore-in-web-worker.md)). Headless (Node) runs call SimCore directly, with no Worker and no Renderer.
- Player inputs are applied in an Inputs phase at the start of the next tick and stamped with that tick. A replay = seed + level + stamped inputs.
- In the browser each AI Player has its own Worker, so live matches aren't seed-reproducible.

## Decided (2026-11-30, user)

- **Headless runs step AI Players synchronously.** Each tick the harness hands every AI Player its Faction view, waits for its inputs, then runs the next tick: view → inputs → next tick. Wall-clock never enters the loop, so a run is reproducible from seed + level + AI policies.

## Answer

**A Match is stepped, not run.** SimCore exposes `createMatch(level, config, seed)` and `match.step(inputsByFaction) → tick`. One call runs one full Tick, with the given inputs applied in its Inputs phase ([30](30-sim-render-module-boundary.md)). The browser Worker's accumulator, the CLI harness and any future trainer (gym-style, the trainer calls `step`) are thin loops over that one primitive. The Match has no end of its own.

**Views are pulled on demand.** `step` returns only the new tick. `match.factionView(factionId)` and `match.observerView()` build a view of the current tick when asked. A headless AI that acts every k ticks doesn't pay for k−1 unused views.
- Consequence: an AI that skips ticks misses the `deaths` lists of the skipped ticks. The Renderer pulls every tick, so it's unaffected.

**The headless loop**, run as fast as possible (wall-clock and the tick rate never enter it):
1. For every Player whose `decisionInterval` divides the current tick, pull its Faction view and call `act(view)`.
2. Await all of them together. `act` may return inputs or a Promise of inputs, so async inference (e.g. onnxruntime-node) fits.
3. Order the inputs by (factionId, index in the returned array), the headless form of 30's (factionId, arrival order).
4. `step` with them. Inputs answering the view of tick N always apply in tick N+1.
5. Stop at `maxTicks`, or when the end predicate returns true, or on an error.

**AI cadence.** Each Player has a `decisionInterval` in ticks, default 1. It's a headless harness setting only. In the browser, AI Workers still get every pushed view and throttle themselves.

**Seeding.**
- The match seed is a uint32, so 22's keyed RNG hashes with plain 32-bit integer math, no BigInt.
- `--seed` is optional. When it's left out, the harness draws one from crypto and records it, so every run can be repeated.
- Each AI gets `aiSeed = hash(matchSeed, factionId)` at creation. The AI contract forbids `Math.random` and wall-clock reads (documented, not enforced). A whole run is then re-runnable from seed + level + Match config + AI code, not only replayable from its stamped inputs.

**Match end.** `maxTicks` is required headless. An optional end predicate `(observerView) → boolean`, written as game-content code, is checked after every step. That's where future win/lose logic plugs in (win/lose itself stays out of scope). The Replay records which one stopped the run.

**AI binding.** AI Players are a code-defined registry keyed by a string enum `AiPlayerId`, the same pattern as UnitType ([17](17-unittype-config-schema.md)). Each entry is a factory `(aiSeed, params) → AiPlayer`.
- An unknown id is a load error.
- Every player faction must be bound in a headless run; a missing binding is a load error. A do-nothing opponent is just an `Idle` registry entry that returns `[]`. So "a Player drives exactly one faction" ([23](23-faction-ownership-model.md)) holds with no special case.
- Neutral can never be bound.

**One Match config for browser and headless:**

```ts
{
  level,               // level file (14)
  seed?,               // uint32
  maxTicks?,           // required headless (file or flag)
  factions: [{
    id,
    player: { ai: AiPlayerId, params, decisionInterval? } | 'human',
    colour?,           // Renderer-only (24), ignored headless
  }],
}
```

- Headless rejects `'human'`. The browser ignores `decisionInterval`.
- CLI: `run <match.json> [--seed <uint32>] [--max-ticks <n>] [--out <dir>]`. Flags override file values.
- Starting-unit placement stays with the level format, which is still unticketed (map.md). _(Resolved by [46](46-starting-unit-placement.md): the level declares `playerFactions` N, and the config must bind exactly `1..N`.)_

**Output: one self-contained Replay per run.** It holds the format version, the sim build id (git commit), the seed, the Match config, the level content embedded (not a path, so a replay survives level edits), the stamped inputs, the state-hash checkpoints, the final tick and the end reason. Nothing per-tick: training logs are [32](32-batch-execution-training.md)'s.

**Desync guard.** A hash of the full SimCore state is taken every `HASH_INTERVAL` ticks and at the final tick. Replaying refuses a Replay from a different build id, and throws at the first checkpoint that doesn't match, naming its tick. UnitTypes and Behaviours are code ([17](17-unittype-config-schema.md)), so a replay is only valid against the build that made it.

**Fail loudly.** An AI that throws or rejects, or any SimCore error, aborts the run. The harness still writes the Replay up to the last completed tick, with end reason `error` (faction, tick, message), and exits non-zero. There's no retry and no "treat it as Idle" fallback: a silently idle AI corrupts training data.

**Strict inputs headless.** With synchronous stepping, the view and the Inputs phase are adjacent: Deaths of tick N happen before view N, so every unit and Flag the AI saw still exists in tick N+1's Inputs phase. An invalid input can therefore only be an AI bug, and it aborts the run like a throw. The browser keeps 30's silent drop, because its late inputs can legitimately go stale.

**New CONTEXT terms:** **Match**, **Match config**, **Replay**.

## Testing Decisions

Moved to [33](33-testing-strategy-scope.md#catalogue) as `T31.*`.

## Out of Scope

- Running many games, parallelism, per-tick training logs, isolating failures across a batch: [32](32-batch-execution-training.md).
- The starting-unit placement format (still unticketed, map.md). _(Resolved by [46](46-starting-unit-placement.md).)_
- Win/lose logic: content, out of scope for the map. Only the predicate hook is defined here.
- The sim tick rate (still open in map.md). It doesn't affect headless runs. _(Resolved by [45](45-sim-tick-rate.md): 10 ticks/s. Game speed is wall-clock only, so headless runs still ignore both.)_
- AI strategy.

## Amended by 33

[33](33-testing-strategy-scope.md) / [ADR 0013](../docs/adr/0013-unittype-registry-injected.md):
- The signature is `createMatch(registry, level, config, seed)`. The UnitType registry is a required argument.
- The CLI's main is `runCli(argv, registries)`, which takes the UnitType, AI Player and Recorder registries. The shipped bin passes the game registries, and a test-only entry passes fixture registries. There is no flag for loading registries at runtime.
