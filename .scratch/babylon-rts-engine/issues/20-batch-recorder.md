# 20 — Batch & Recorder

**What to build:** A training engineer runs `batch <match.json> --games N [--seed base] [--concurrency K] [--timeout s] [--recorder id] [--out dir]`. N games run with seeds base+i, each in its own child process. Results are identical for any K, the batch fails fast and leaves an atomically rewritten `batch.json`, and a pluggable Recorder writes training logs during `run` and `replay`.

**Blocked by:** 02

**Status:** done

Reference: [spec](../spec.md) § Headless harness and CLI. Map decisions 31, 32.

- [x] Each game runs `run` in its own child process, at most K at once (default: CPU count); a config that sets `seed` is a batch load error
- [x] `--timeout` SIGKILLs the game and marks it `timeout`; a signal-killed child is `crash`
- [x] Fail fast: no new games after the first failure, in-flight games finish, the rest are `skipped`, non-zero exit
- [x] `<out>/batch.json` rewritten atomically with per-game seed and status; `<out>/<i>/` holds the Replay and Recorder files
- [x] Recorder registry keyed by `RecorderId` with factory `(outDir)`; `record(tick, factionId, view, inputs)` at each AI decision plus `end`; read-only; `run --recorder` and `replay <file> [--recorder]`
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T32.1–T32.8

## Implementation notes

- **Decisions made here (open to the user's review):**
  1. **`replay --recorder` writes into the Replay's own directory** (`dirname(file)`). There is no `--out` flag (the user's choice). Re-extracting a batch game writes next to `<out>/<i>/replay.json`.
  2. **`record` runs once the decision's inputs are applied.** It is called after the step, as `record(tick − 1, …)`, for each due faction in faction order.
     - A decision whose Tick fails is never recorded: an AI error, an invalid input, or a SimCore or end-predicate error.
     - That makes replay's calls equal run's in every end case.
     - The price: a Recorder error ends the run on the Tick after the decision it was recording.
  3. **A Recorder error** gives `{ reason: 'error', tick, message: 'Recorder: …' }` with no `factionId`. The state is whole, so the final checkpoint is kept.
     - If `end` throws on a run that has already failed, the first failure stands.
     - If `end` throws on an `ok` run, the Replay's end becomes the Recorder error, but `end` was called with the original end. Its replay then calls `end` with the error, so run and replay differ, but only for a Recorder that fails.
  4. **The manifest lists all N games from the start.** `status` is absent until a game ends or is skipped. Results are by index, so the manifest doesn't depend on K.
  5. **Load errors:**
     - The batch itself checks:
       - the config, strictly (`loadBatchConfig` in `config.ts`, including its `seed`);
       - the RecorderId (own keys only: `toString` is unknown);
       - the flags.
     - Other load errors (Level, AiPlayerId, bindings) fail each in-flight game as `crash` (non-zero exit, no Replay), and the child's stderr is shown.
  6. **Flags:**
     - `--timeout` takes whole seconds, 1..`MAX_TIMEOUT_S` (2147483, the most a Node timer can wait).
     - `--concurrency` must be at least 1 and defaults to `os.availableParallelism()`.
     - `--out` defaults to `.`, like `run`.
  7. **The `run` error line no longer says "SimCore"** when no faction is named, since a Recorder or end-predicate error isn't SimCore's: `run: failed at tick N: Recorder: …`.
- **Recorder** (`src/harness/recorder.ts`):
  - `record` and `end` may return a Promise, since [32] says "throws or rejects", and both are awaited.
  - `Registries` gains `recorders`. `gameRegistries.recorders` is `{}`, with no `RecorderId` enum, because the game has no Recorder yet: a training pipeline adds its own.
- **`replayMatch` is async and steps to `finalTick`**, checking each checkpoint as its Tick comes up.
  - Before, it stopped at the last checkpoint, which for a SimCore- or predicate-error Replay lies before `finalTick`. T32.7's predicate-error case needs those Ticks.
  - With a Recorder, it takes the due factions' views before each step and records after it.
- **Batch** (`src/harness/batch.ts`, `runBatch`):
  - Each game spawns `process.execPath [...execArgv, process.argv[1], 'run', …]`. The CLI re-runs itself, so the test entry's children get the fixture registries.
  - Children get `stdio: ['ignore', 'ignore', 'inherit']`.
  - Before a game starts, `<out>/<i>/replay.json` is removed, so a stale one from an earlier batch can't turn a crash into an `error`.
  - Status:
    - a signal → `timeout` if the batch's timer killed it, else `crash`;
    - exit 0 → `ok`;
    - non-zero exit with a readable Replay ending in `error` → `error`;
    - anything else → `crash`.
  - `play` never throws. A spawn `'error'`, or a cut-short `replay.json`, is a `crash`, so fail-fast still holds.
  - `endReason` and `finalTick` come from the game's Replay when there is one.
  - The pool runs `min(K, N)` workers, each pulling the next index while nothing has failed.
  - The manifest is written with `writeFileSync(batch.json.tmp)` and then `renameSync`: once at the start, after each game, and after the skips.
  - The CLI prints `batch: game i (seed s): <status>` for each failed game.
- **Fixtures:**
  - `failingAt` (Throw, Reject, Hang, Crash) takes an optional `params.aiSeed`, so it fails only in the game whose aiSeed matches. This lets one game of a batch fail.
  - `FixtureRecorderId.Log` appends each call as a JSON line to `<outDir>/recorder.jsonl`. It needs `node:fs`, so only the test CLI entry (`test/fixtures/cli.ts`) adds it: browser tests import `fixtureRegistries`.
- **Tests:**
  - Scenario, `test/scenario/run.test.ts`:
    - **T32.7**: the spy's calls from `runMatch` equal those from `replayMatch` over the JSON round-tripped Replay. It runs with Slow AIs returning tech inputs, `decisionInterval` 2 on one faction, and four ends: maxTicks, an AI error, an invalid input, and an end-predicate error past the last checkpoint.
    - **T32.8**: `record` throws, `record` rejects, and `end` throws (on an ok run, and on one that has already failed).
  - Harness, new `test/harness/batch.test.ts`:
    - **T32.1** (K=1 against K=3);
    - **T32.2** (wraparound at 2^32, and a drawn base);
    - **T32.3** (a config `seed`, an unknown and a prototype-key RecorderId);
    - out-of-range flags;
    - **T32.4** (K=2, N=6: game 1 throws while game 0 runs for ~1 s);
    - **T32.5** (Hang with `--timeout 1`, and Crash);
    - **T32.6** (a detached batch, its process group SIGKILLed after the first game ends);
    - `--recorder` reaching every game.
  - Harness, `run-replay.test.ts`: `run --recorder Log` and then `replay --recorder Log` on a copy write identical files. An unknown RecorderId on `run` and on `replay` is a load error.
  - Mutation checks, each caught:
    - no fail fast;
    - timeout reported as crash;
    - replay stopping at the last checkpoint;
    - replay ignoring `decisionInterval`;
    - `end` overriding an earlier failure.
  - Not caught: writing the manifest in place, without the rename. The reader's window is microseconds, so T32.6's 5 ms polling almost never hits it. Atomicity rests on the code.
- **Limitations and follow-ups:**
  - Each game end rewrites the whole manifest, which is O(N²) bytes for a huge N. [32] chose this.
  - Children's stderr lines from concurrent games interleave.
  - `run` now creates `--out` and the Recorder before `runMatch`'s load checks. An unknown AiPlayerId can leave an empty directory, or a Recorder's files, with no Replay (T31.9 still holds).
  - A reused `--out` keeps the old Recorder files, and the old directories of games that are now skipped. Only `replay.json` is cleared.
  - The run loop and `replayMatch` each derive the decision Ticks (`decisionInterval ?? 1`, factions by id). T32.7 pins that they agree.
  - Pre-existing: the `aiPlayers[id]` lookup in `runMatch` accepts prototype keys (`toString`). The RecorderId check uses `Object.hasOwn`.
  - Glossary: CONTEXT.md lists "game" under Match's _Avoid_, but [32] and `--games` use it, as does this code (`GameResult`, `GameStatus`).
