# 26 — Starter game registry & demo match (provisional content)

**What to build:** A small provisional game registry (ball, cube, pyramid, d20 UnitTypes with UnitTypeVisuals and simple Behaviours) and a demo Level. Opening the browser build shows a watchable AI-vs-AI Match, and every game-registry property test runs on real types. Behaviours, numbers, Doctrine shapes and Quota are game content, all marked provisional; Map tickets 51–54 will revise them.

**Blocked by:** 21, 22, 23, 24, 25

**Status:** ready-for-agent

Reference: [spec](../spec.md) § Further Notes (contracts without content, starter roster). Map decisions 22, 34, 35, 42, 44, 50.

- [ ] Four UnitTypes and their visuals; the game registry passes every load assert (T34.4's "the game registry loads")
- [ ] Simple Behaviours that use Flags, PathStyle shaded by Traits, damage Effects and at least one Morph or Spawn
- [ ] A demo Level plus Match config with two AI factions and Neutral units, runnable in the browser and through `run`
- [ ] The Behaviour contract suite (T33.2) and T44.4 pass over every game UnitType
- [ ] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T42.7, T42.8, T42.9, T34.22, T35.11
