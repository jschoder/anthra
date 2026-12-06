# 20 — Batch & Recorder

**What to build:** A training engineer runs `batch <match.json> --games N [--seed base] [--concurrency K] [--timeout s] [--recorder id] [--out dir]`. N games run with seeds base+i, each in its own child process. Results are identical for any K, the batch fails fast and leaves an atomically rewritten `batch.json`, and a pluggable Recorder writes training logs during `run` and `replay`.

**Blocked by:** 02

**Status:** ready-for-agent

Reference: [spec](../spec.md) § Headless harness and CLI. Map decisions 31, 32.

- [ ] Each game runs `run` in its own child process, at most K at once (default: CPU count); a config that sets `seed` is a batch load error
- [ ] `--timeout` SIGKILLs the game and marks it `timeout`; a signal-killed child is `crash`
- [ ] Fail fast: no new games after the first failure, in-flight games finish, the rest are `skipped`, non-zero exit
- [ ] `<out>/batch.json` rewritten atomically with per-game seed and status; `<out>/<i>/` holds the Replay and Recorder files
- [ ] Recorder registry keyed by `RecorderId` with factory `(outDir)`; `record(tick, factionId, view, inputs)` at each AI decision plus `end`; read-only; `run --recorder` and `replay <file> [--recorder]`
- [ ] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T32.1–T32.8
