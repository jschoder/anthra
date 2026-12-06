# 16 — Player inputs: Doctrine & Tech state

**What to build:** Players steer between Ticks. A Player input arriving during Tick N (a Doctrine change or a Tech state decision; Flags come in 17) is applied in Tick N+1's Inputs phase in a fixed order and stamped for the Replay. A Tech change immediately brings the faction's units within their new limits. Invalid inputs are dropped in the browser and abort a headless run.

**Blocked by:** 02, 07

**Status:** ready-for-agent

Reference: [spec](../spec.md) § Match API (Inputs phase), § Factions, Neutral, Tech state, Doctrine, Flags, § Further Notes (contracts without content). Map decisions 22, 23, 30, 31, 43; ADR 0010.

- [ ] Inputs phase ordered (factionId, arrival order) in the browser and (factionId, index) headless; every applied input stamped with its Tick in the Replay
- [ ] Doctrine per faction × UnitType, with its shape declared by the type; Tech state as opaque plain data; both visible only in the faction's own view
- [ ] A Tech change, including a revert, clamps that faction's units at once
- [ ] Provisional Doctrine and Tech content is marked provisional (Map tickets 53, 54 replace it)
- [ ] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T30.3, T30.4, T31.8, T31.11, T23.5
