# Tech tree contents & Tech decision input

Type: grilling
Blocked by: first playable prototype (outside this map)
Status: open

## Question

What does a Faction's `Tech state` contain, and what does a Player's Tech decision input look like? [23](23-faction-ownership-model.md) fixed only the contract and deferred the contents until after playtesting.

## Points to settle

- The shape: either-or choices, steps in a tree, or both, and which choices can be reverted under which conditions.
- The Tech state shape a level's `startingState` uses, for every faction including Neutral ([46](46-starting-unit-placement.md)).
- The Tech decision `Player input` format, and what makes one invalid (dropped in the browser, abort headless, [31](31-headless-cli-harness.md)).
- Costs or conditions: [35](35-morph-runtime-spawn.md) says Spawns have conditions, not costs. Same for Tech?
- What it may modify: `MaxHealth`, `MaxSpeed`, `Sight range`, forced Morphs; `weight` and radius go to [51](51-tech-modified-weight-radius.md).
- Prefer a design with no new special cases. A limitation is acceptable if it avoids one.

## Inherited

- [23](23-faction-ownership-model.md): Tech state is plain data; any change, including a revert, clamps that faction's units immediately; health is never rescaled.
- [29](29-mesh-submesh-customization.md): `MaxHealth` is Observable, derived when the view is built, so other factions never see Tech state.
- [35](35-morph-runtime-spawn.md): a Tech-forced Morph goes through the unit's own Behaviour.

## Out of Scope

- Balance.
