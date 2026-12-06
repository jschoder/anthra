# 25 — Browser AI Workers & cross-environment determinism

**What to build:** In the browser, each AI Player runs in its own Worker and speaks the same protocol as the human client, receiving exactly the Faction view the Renderer would get. A fixed Match config and seed give the same checkpoint hashes in a Chromium Worker as in Node. Game speed and pause never reach the sim.

**Blocked by:** 03, 08, 16

**Status:** ready-for-agent

Reference: [spec](../spec.md) § Architecture and boundaries, § Match API, § Testing Decisions (cross-environment). Map decisions 30, 31, 37, 45; ADR 0011, 0012.

- [ ] AI Player Worker protocol: receives the Faction view each Tick, posts Player inputs back
- [ ] Browser Match runs AI-vs-AI from a Match config using the AI registry from 02
- [ ] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T33.1, T45.1, T37.4
