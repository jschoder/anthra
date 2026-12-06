# 13 — Pathfinder core

**What to build:** A deterministic pathfinder that plans a minimum-cost route for a unit on its faction's Terrain memory. It prices fog, danger and crowding by the intent's PathStyle and string-pulls the route to its turning points with a `collisionRadius` sweep. It is a pure function tested against a Dijkstra oracle; the Pathing phase hookup is 14.

**Blocked by:** 11

**Status:** ready-for-agent

Reference: [spec](../spec.md) § Pathfinding. Map decision 34; ADR 0014.

- [ ] 8-connected A*, no corner cutting; step cost `floor(b · fogFactor) + dangerCost · danger + crowdCost · crowd`; unexplored cells passable at a cost
- [ ] PathStyle `{ fogCost, dangerCost, crowdCost }` validated; `danger` uses `dangerRadius` = `sightRange`, and Neutral units are never a danger
- [ ] At most `width × depth` expansions, asserted; no cap
- [ ] String-pulling with a `collisionRadius` sweep; unexplored cells always sweep-clear
- [ ] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T34.1, T34.2, T34.3, T34.5, T34.6, T34.7, T34.18, T34.19, T34.20, T34.21
