# 08 — Movement & steering

**What to build:** A unit whose Behaviour sets a MoveIntent on an open Grid steers there, moving while it turns, accelerating and braking by its weight, and ends `Arrived` inside the target cell without orbiting. Until Pathing lands (14), the Path is the target cell alone.

**Blocked by:** 07

**Status:** ready-for-agent

Reference: [spec](../spec.md) § Movement and collision, § Determinism rules. Map decisions 19, 20; ADR 0006, 0007, 0008.

- [ ] `MoveIntent { target, style, fitRadius? }`, `MoveOutcome`, `speed` and `path` on the Unit; a new intent resets `moveOutcome`
- [ ] Heading as a 4096-step binary angle with a fixed-point trig lookup table; displacement rounds half away from zero
- [ ] turnRate, accel, decel and stopTurnAngle derived as `K / weight`; speed approaches min(maxSpeed, braking, turnLimit)
- [ ] Global `MAX_STEP` cap; movement applied in ascending UnitId
- [ ] A scripted fixture mover reaches any reachable open-field target
- [ ] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T19.1, T19.2, T19.3, T20.5
