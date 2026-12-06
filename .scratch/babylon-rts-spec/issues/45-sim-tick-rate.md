# Sim tick rate

Type: grilling
Status: resolved

## Question

How many Ticks per second does a browser Match run? [07](07-sim-timestep.md) fixes only that ticks are fixed and discrete. Several resolved tickets already assume or depend on a rate, and every per-tick engine constant turns into a real-world speed only once this is set.

## Points to settle

- The rate itself. Recommended start: 5 ticks/s, which [41](41-terrain-rendering-prototype.md) already assumed (200 ms per tick, fog fade of 3 ticks).
- Whether it is one engine constant or a Match config value. A config value changes what a Replay must record ([31](31-headless-cli-harness.md)). Recommended: one engine constant, since per-tick constants (`MAX_STEP`, accel, `BLOCKED_REPATH_TICKS`) are tuned against it.
- What it means in cells/s: `MAX_STEP + 1 < 2·min(collisionRadius)` ([21](21-collision-unit-vs-height1-cell.md)) caps the fastest unit per tick. Check that the smallest planned unit can still move at a playable speed.
- Game speed and pause in the browser: whether "faster" means more ticks per wall-clock second (same `tickMs` in sim time, [40](40-death-visual-sink.md)) or something else.
- Whether Doctrine flip-switching at this rate changes [43](43-doctrine-change-rate.md)'s acceptance.
- Prefer a design with no new special cases. A limitation is acceptable if it avoids one.

## Inherited

- [07](07-sim-timestep.md): fixed, deterministic ticks.
- [21](21-collision-unit-vs-height1-cell.md) / [ADR 0008](../docs/adr/0008-endpoint-collision-global-step-cap.md): the per-tick step cap.
- [30](30-sim-render-module-boundary.md): the Worker owns the tick clock, and the Renderer interpolates one tick behind. A slower rate means more input latency (input lands next tick, then one tick of interpolation lag).
- [31](31-headless-cli-harness.md): headless runs ignore the rate entirely.
- [40](40-death-visual-sink.md): Corpse timing is in sim time, `(renderTick − deathTick) × tickMs`.
- [41](41-terrain-rendering-prototype.md): fog fade 600 ms, assumed 5 ticks/s.

## Out of Scope

- Tuning the per-tick movement constants themselves.
- View size per tick ([47](47-view-size-huge-maps.md)), which depends on this.

## Answer

Resolved 2026-12-06 (grilling with the user).

- **One engine constant**, `TICK_MS`, in SimCore. It is not a Match config value. Per-tick constants (`MAX_STEP`, accel, `BLOCKED_REPATH_TICKS`) stay tuned against one rate. A Replay needs nothing new, because the build id already pins the constant. 0 special cases.
- **10 ticks/s:** `TICK_MS = 100`. Compared with 5 Hz, it doubles the speed cap in cells/s (`(2·minR − 2) × 10 / 1000`; at minR 150 that's 3 cells/s) and cuts the worst-case input delay to about 200 ms (applied next tick, plus 1 tick of interpolation). The cost is twice the per-second sim work and view traffic ([47](47-view-size-huge-maps.md)). [41](41-terrain-rendering-prototype.md)'s 600 ms fog fade is now 6 ticks. Its rule (a fade may outlast a tick) still holds, so only its "5 ticks per second" example is out of date.
- **Game speed and pause are wall-clock only.** The browser Worker scales the real time between ticks (e.g. ½×, 1×, 2×), and pause stops its clock. `TICK_MS` and the sim never change. Speed is not a Player input, it isn't in the Replay, and headless runs ignore it ([31](31-headless-cli-harness.md)). Sim-time Renderer timings ([40](40-death-visual-sink.md)) scale with it automatically. 0 special cases.
- **[43](43-doctrine-change-rate.md) stands.** At 10 Hz an AI can flip Doctrine up to 10 times a second, but the effect still goes through Behaviours, Weight inertia, Paths and Recruitment, and the size of the edge is still unknown. 43's revisit trigger and its cooldown fallback stay as they are.
- The speed cap in cells/s is checked once the first UnitTypes exist. There are none yet, so no smallest radius to check against.
- No ADR: changing the constant later means retuning, not redesigning. CONTEXT: **Tick** now says each tick is the same span of game time.

## Testing Decisions

Moved to [33](33-testing-strategy-scope.md#catalogue) as `T45.*`.
