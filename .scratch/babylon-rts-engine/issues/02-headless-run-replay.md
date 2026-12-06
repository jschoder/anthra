# 02 — Headless `run` and `replay`

**What to build:** A training engineer runs `run <match.json> [--seed] [--max-ticks] [--out]`. The Match plays headless with AI Players bound from a code registry, and a self-contained Replay is written. `replay <file>` re-runs it, refuses Replays from other builds, and throws at the first divergent checkpoint, naming its Tick.

**Blocked by:** 01

**Status:** ready-for-agent

Reference: [spec](../spec.md) § Headless harness and CLI. Map decisions 31, 33.

- [ ] `runCli(argv, registries)`: the shipped bin passes the game registries, and a test-only CLI entry passes fixture registries (AIs that throw, reject, hang, resolve out of order, crash natively)
- [ ] AI Player registry keyed by `AiPlayerId`, including `Idle`; `act(view)` may return a Promise and all due AIs are awaited
- [ ] Per-Player `decisionInterval` (default 1); `aiSeed = hash(matchSeed, factionId)`
- [ ] uint32 seed, drawn and recorded when omitted; required `maxTicks`; optional end predicate over the Observer view
- [ ] Replay holds format version, build id, seed, Match config, embedded Level, stamped inputs, state-hash checkpoints every `HASH_INTERVAL` Ticks and at the final Tick, final Tick and end reason
- [ ] AI or SimCore errors abort with a partial Replay and a non-zero exit
- [ ] Headless load errors: missing binding, unknown `AiPlayerId`, `human` Player, missing `maxTicks`
- [ ] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T31.1–T31.7, T31.9, T31.10, T30.8
