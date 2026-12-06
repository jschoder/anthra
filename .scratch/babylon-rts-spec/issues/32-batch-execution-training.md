# Batch execution for training

Type: grilling
Status: resolved

## Question

Define how many games get run in sequence/parallel for AI training purposes: process/worker model, output/log format each game produces for later consumption by a training pipeline, and how failures/crashes in one game are isolated from a batch run.

## Inherited from 31

- Unblocked by [31](31-headless-cli-harness.md).
- One game is a **Match**, stepped by `match.step(inputs)`; views are pulled with `match.factionView(id)` / `match.observerView()`. A batch runner or a trainer can drive `step` directly instead of going through the CLI harness.
- One run writes one self-contained **Replay** (seed, Match config, embedded level, stamped inputs, state-hash checkpoints, build id, end reason). Per-tick observation/reward logs are decided here.
- A run fails loudly: an AI error, a SimCore error or (headless) any invalid input aborts it, with a partial Replay and a non-zero exit. How a batch isolates and reports such failures is decided here.
- Seeds are uint32. AI Players come from a code registry (`AiPlayerId` → factory `(aiSeed, params)`), with `aiSeed = hash(matchSeed, factionId)`.
- A run ends at a required `maxTicks` or an optional end predicate.

## Decided (2026-11-30, user)

- A Batch is an offline rollout generator only. Online trainers aren't served by it.
- Input is one Match config × N seeds. Game i's seed is `base + i`.
- Each game runs in its own child process.
- The per-game timeout is optional, with no default, and kills with SIGKILL.
- Fail fast: in-flight games finish.
- Per-tick logs come from a pluggable **Recorder**, not a fixed format. It's called at AI decisions, its factory takes `(outDir)` only, and it also runs on replay.
- Output: a directory per game, plus a `batch.json` manifest that is rewritten atomically.

## Answer

**A Batch generates training data offline.** It runs N Matches with fixed AI code and params, writes files and exits. Policy updates happen between batches, never during one. An online trainer (gym-style, with a changing policy) drives `Match.step` itself ([31](31-headless-cli-harness.md)), and this ticket defines no protocol for it.

**Input: one Match config × N seeds.**

```
batch <match.json> --games N [--seed <uint32 base>] [--concurrency K] [--timeout <s>] [--recorder <RecorderId>] [--out <dir>]
```

- Game i (`0 ≤ i < N`) gets seed `(base + i) mod 2^32`. Seeds never collide within a batch (a hashed derivation would hit the uint32 birthday bound at large N). The sim's RNG already hashes (seed, tick, unit, phase), so adjacent seeds are fine. Batches that must not overlap need non-overlapping ranges, and the manifest shows each range.
- `--seed` is optional. When it's left out, the base is drawn from crypto and recorded, as in 31.
- A Match config that sets its own `seed` is a load error, because the batch owns every seed.
- Running other levels or opponents means running separate batches.

**Process model: one child process per game.** The batch spawns 31's `run` CLI for each game, with at most K running at once (default: the CPU count).
- This isolates every kind of failure: thrown errors, hangs, OOM and native crashes (e.g. onnxruntime).
- There's no second run path. Exit codes and partial Replays come from 31 unchanged.
- Each game depends only on (config, seed), so K never affects results.
- Node startup and AI model load happen once per game. That's small next to a Match of thousands of ticks.

**Timeout.** `--timeout <s>` is an optional per-game wall-clock limit with no default. When it expires, the batch SIGKILLs the child and records the game as `timeout`. No Replay is promised: a hung synchronous loop blocks Node's event loop, so a signal handler couldn't flush one reliably. The game is deterministic, so `run --seed <seed>` reproduces the hang. Wall-clock only decides whether a game finishes, never what happens in it.

**Fail fast.** The first game that ends `error`, `timeout` or `crash` stops the batch from starting new games. Games still running finish, bounded by the timeout if one is set. Games never started are `skipped`, and the batch exits non-zero. Finished `ok` games remain valid output. Every failure is a bug (31's fail-loudly rule), so it's not worth spending more compute.

**No resume.** A fix means a new build id, and a new build id invalidates the old Replays (31), so a fixed batch is re-run from the start.

**Per-tick logs: a Recorder.** The engine fixes no observation, action or reward format. A **Recorder** writes training logs in whatever format it wants.
- Recorders sit in a code registry keyed by a string enum `RecorderId`, the same pattern as `AiPlayerId`. The factory takes `(outDir)` only. The Recorder owns its file names and format, and variants are separate registry entries. An unknown id is a load error.
- It's chosen with `run --recorder <id>`, which the batch passes through. Without it, nothing is written per tick.
- `record(tick, factionId, view, inputs)` is called at every AI decision, with the Faction view the AI got and the inputs it returned. Only views that are already built are passed, so it adds no view cost.
- `end(endReason, finalTick)` is called when the run stops.
- It's read-only and has no channel back into the sim. Views given to AIs and Recorders are read-only by contract (documented, not enforced, like the `Math.random` rule).
- A Recorder that throws or rejects fails the game like an AI error: partial Replay, end reason `error`.
- Reward is Recorder or training-pipeline code over views, never engine code.

**Recorders run on replay too.** `replay <file> --recorder <id>` makes the same calls:
- Decision ticks come from each Player's `decisionInterval` in the embedded Match config.
- Views are re-derived by the replay.
- `inputs` are the ones stamped at tick + 1, or `[]` if there are none.

A Recorder can therefore be added or changed after a batch has run, without re-running the games, as long as it's on the same build (31).

**Output layout:**

```
<out>/
  batch.json        manifest
  <i>/              one dir per game: its Replay + Recorder files
```

The manifest holds the format version, build id, base seed, Match config, N, timeout and Recorder id, and per game `{ index, seed, status, endReason, finalTick }`. It is rewritten atomically (write, then rename) after each game ends, so a batch that gets killed still leaves a valid manifest.

| status    | meaning                                              |
|-----------|------------------------------------------------------|
| `ok`      | child exited 0                                       |
| `error`   | non-zero exit, Replay end reason `error`             |
| `timeout` | killed by the batch's `--timeout`                    |
| `crash`   | any other death (signal, OOM, no Replay)             |
| `skipped` | never started, because fail-fast stopped scheduling  |

Failed games keep their partial files for debugging. A training pipeline consumes only `ok` games.

**Amends [31](31-headless-cli-harness.md):** `run` gains `--recorder <id>`, and there is a `replay <file> [--recorder <id>]` command.

**New CONTEXT terms:** **Batch**, **Recorder**.

## Testing Decisions

Moved to [33](33-testing-strategy-scope.md#catalogue) as `T32.*`.

## Out of Scope

- A protocol for online trainers. They drive `Match.step` directly ([31](31-headless-cli-harness.md)).
- Observation encoding, reward definition and the AI's strategy. These belong to Recorder, pipeline or AI code.
- Resuming a batch.
- Mixing configs in one batch.
