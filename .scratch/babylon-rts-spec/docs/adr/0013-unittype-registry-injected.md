# The UnitType registry is passed into createMatch, not imported

SimCore's UnitType registry is a required argument: `createMatch(registry, level, config, seed)`. The game passes its own registry. Tests pass a fixture registry of test-only types (an inert blocker, a scripted mover, types with configurable radius, weight and sight). Each registry has its own `UnitTypeId` enum. Scenario and Property tests need such types, and the real game types aren't designed yet, so tests can't lean on them ([33](../../issues/33-testing-strategy-scope.md)).

## Considered options

- **Test types in the game's `UnitTypeId` enum** (e.g. `TestBlocker`), kept out of shipped levels. Rejected: test ids would ship with the game, and the enum would stop being the list of real unit types.
- **Module mocking** (`vi.mock` on the registry module). Rejected: it hides a real dependency of the Match, couples tests to module paths, and doesn't work for Harness tests that spawn a real process.

## Consequences

- `UnitTypeId` is exhaustive per registry, not across the codebase. [ADR 0004](0004-unittype-sim-render-split.md)'s shared key still holds within the game's registry pair (`UnitType` and `UnitTypeVisual`).
- The CLI composes its registries in `runCli(argv, registries)`. The shipped bin passes the game's, and a test entry passes fixtures. No runtime flag loads registries.
- Replays stay build-locked ([31](../../issues/31-headless-cli-harness.md)): the registry is code, so it is part of the build, not of the Replay.
