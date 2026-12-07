# 02 — Headless `run` and `replay`

**What to build:** A training engineer runs `run <match.json> [--seed] [--max-ticks] [--out]`. The Match plays headless with AI Players bound from a code registry, and a self-contained Replay is written. `replay <file>` re-runs it, refuses Replays from other builds, and throws at the first divergent checkpoint, naming its Tick.

**Blocked by:** 01

**Status:** done (33539f4)

Reference: [spec](../spec.md) § Headless harness and CLI. Map decisions 31, 33.

- [x] `runCli(argv, registries)`: the shipped bin passes the game registries, and a test-only CLI entry passes fixture registries (AIs that throw, reject, hang, resolve out of order, crash natively)
- [x] AI Player registry keyed by `AiPlayerId`, including `Idle`; `act(view)` may return a Promise and all due AIs are awaited
- [x] Per-Player `decisionInterval` (default 1); `aiSeed = hash(matchSeed, factionId)`
- [x] uint32 seed, drawn and recorded when omitted; required `maxTicks`; optional end predicate over the Observer view
- [x] Replay holds format version, build id, seed, Match config, embedded Level, stamped inputs, state-hash checkpoints every `HASH_INTERVAL` Ticks and at the final Tick, final Tick and end reason
- [x] AI or SimCore errors abort with a partial Replay and a non-zero exit
- [x] Headless load errors: missing binding, unknown `AiPlayerId`, `human` Player, missing `maxTicks`
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T31.1–T31.7, T31.9, T31.10, T30.8

## Implementation notes

- Tests for the run loop (T31.1, T31.6, T31.10, T30.8) go through an in-process `runMatch` seam in the Scenario layer. Files, exit codes, build id, seed drawing and load errors spawn the built test CLI (Harness).
- The end predicate exists only in the in-process API (`runMatch({ endPredicate })`). The CLI passes none until game win/lose content exists.
- `PlayerInput = never` until 16. AIs can only return `[]`, the Replay's stamped inputs are always empty, and T30.8 holds trivially. `step(inputsByFaction?)` has its final shape, but SimCore ignores the inputs.
- The out-of-order fixture is `Slow` (`params.ms`): binding different delays makes the factions resolve out of order. `Slow`, `Hang` and `Crash` are untested here; 16 and 20 use them.
- `FactionView` is `{ tick, factionId }` until 11. `factionView` throws for a faction outside `0..playerFactions`.
- `HASH_INTERVAL` is in `src/sim/match.ts`. Tick 0 is a checkpoint too.
- The build id is the git commit, baked in by rolldown at bundle time. `npm run build` gives `dist/anthra.js`, and the harness global setup builds the test CLI to `node_modules/.cache/anthra/test-cli.mjs`. A build with uncommitted changes shares its commit's id.
- `run` writes `<out>/replay.json` (default `--out .`). The Replay's `config` holds the seed and `maxTicks` as run (flags applied) and any colours. `level` is the embedded Level content.
- On an error end, `tick` is the last Tick the Match completed, and `factionId` is set only for an AI error. A SimCore or predicate error adds no final checkpoint, because the state may be half-changed.
- If several AIs fail on one Tick, the lowest faction is named (`Promise.allSettled`). A hanging AI hides another AI's rejection; 20's `--timeout` covers it.
- An AI factory that throws is a load error: no Replay is written.
- Beyond the spec: `replay` also refuses another format version, `act` must return an array, and the Match config loader rejects unknown keys.
- The bin uses top-level await. If an AI Promise never settles and nothing else is pending, Node exits 13, not 0.
- Follow-ups:
  - The strict-JSON helpers are duplicated in `src/harness/config.ts` and `src/sim/level.ts`.
  - `replay.json` isn't strictly validated, so a malformed one fails with a raw error.
  - `colour` accepts any string (the Renderer validates `#RRGGBB`).
  - The spec says "the headless harness depends on SimCore only", but it also imports `src/ai` and `src/game`. The spec wording needs updating.
