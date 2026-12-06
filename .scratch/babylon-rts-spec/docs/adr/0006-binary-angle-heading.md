# Unit Heading is a 4096-step binary angle, not degrees

A unit's `Heading` is sim-relevant: behaviours, movement and fog may read it. It is stored as an integer binary angle `0–4095` (about 0.088° per step), not integer degrees `0–359` or decidegrees `0–3599`. At 1° steps, steering by Heading drifts about 0.44 cells over 50 cells (50 × tan 0.5°), enough to block on a neighbour or a wall. Decidegrees and binary angles are effectively tied on precision and performance. The binary angle was chosen because it removes a class of bugs:
- `h & 4095` wraps negatives correctly, whereas JS `%` returns negative results.
- The shortest-turn delta is a single expression with no branches: `((a - b + 2048) & 4095) - 2048`.
- A quarter turn is exactly 1024, so one fixed-point sine table also gives cos.

SimCore never calls `Math.sin`. Convention: `0` = +X, increasing toward +Z.

## Considered options

- **Integer degrees 0–359**: readable, but sim drift at 1°. Rejected.
- **Decidegrees 0–3599**: readable, and authored angles like 30° or 60° are exact. Rejected because every write would have to go through a hand-written double-mod wrap helper. This is a deliberate contrast with [ADR 0001](0001-fixed-point-sim-positions.md), which chose 1000 over 1024 for readability. For angles, correct wrapping outweighs readable values.

## Consequences

- Angles authored in degrees are rounded once at load (60° becomes 683). This is deterministic.
- To get back readability in logs, the debug formatter prints both the raw value and degrees to 0.1°, e.g. `682 (59.9°)`.
