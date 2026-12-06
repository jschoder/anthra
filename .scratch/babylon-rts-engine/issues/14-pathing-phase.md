# 14 — Pathing phase

**What to build:** Units route around Blocking cells to reach their targets. The Pathing phase plans a Path for every unit that needs one, units follow the waypoints, and a stuck unit re-paths. Every MoveIntent ends `Arrived` or `Unreachable`: a known-Blocking target and an overcrowded target both fail cleanly.

**Blocked by:** 10, 13

**Status:** ready-for-agent

Reference: [spec](../spec.md) § Pathfinding, § Movement and collision. Map decisions 19, 21, 34; ADR 0014.

- [ ] Pathing phase between Effects and Movement; `repathPending` set by a changed intent and by being stuck for `BLOCKED_REPATH_TICKS` (the Terrain memory trigger is tested in 19)
- [ ] Re-issuing an identical intent doesn't re-path
- [ ] A waypoint counts as passed once the sweep to the next one clears
- [ ] A known-Blocking target is `Unreachable` in that Tick's Pathing phase; a stuck re-path treats stationary visible units as blocking
- [ ] `fitRadius` withholds `Arrived` until the circle clears every Blocking cell
- [ ] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T19.6, T21.7, T21.8, T34.8, T34.9, T34.10, T34.11, T34.13, T34.14, T34.15, T34.16
