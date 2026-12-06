# Indirect control: benefits for AI training and the engine

Type: grilling
Status: resolved

## Question

[ADR 0010](../docs/adr/0010-indirect-control-doctrine-flags.md) records indirect control (Doctrine and Flags, no unit commands) only as a game-design choice. Which further benefits, for AI-player training and for the engine, actually hold? Should they be written into ADR 0010 as reasons or as consequences?

## Candidate benefits (unverified)

- **Small, fixed action space.** The AI player's actions are Doctrine changes plus placing and removing Flags. Their number doesn't grow with unit count, unlike per-unit commands.
- **Low action frequency.** Doctrine and Flags are standing inputs, so a policy can act rarely instead of on every tick for every unit.
- **Human/AI parity.** Both use the same action set ([22](22-behavior-interface.md)), so there's no separate AI-only control path.
- **Compact replays and logs.** A deterministic replay needs only the seed, the level and the Doctrine/Flag changes per tick ([31](31-headless-cli-harness.md), [32](32-batch-execution-training.md)).

## Candidate costs to weigh

- **Credit assignment.** Fuzzy recruitment and autonomous Behaviours put more distance between an action and its outcome, which may make learning harder.
- **Expressiveness.** Micro-level tactics are out of the player's reach. Strength depends on the quality of Behaviours and Doctrine.

## Inherited from 22

- The action set is Doctrine changes plus placing and removing Flags. Still open: when a submitted change takes effect relative to the tick phases (map.md, "AI player observation/action API"). _(Resolved by [30](30-sim-render-module-boundary.md): applied in the next tick's Inputs phase. The map.md item was marked resolved on 2026-12-06.)_
- The scope stays interface-only. The AI's strategy is out of scope (map.md).

## Inherited from 30

- Timing resolved: inputs are applied in an Inputs phase at the start of the next tick and stamped with that tick ([30](30-sim-render-module-boundary.md)). The "compact replays" candidate holds: a replay is seed + level + stamped inputs.
- The AI Player gets exactly the human client's protocol (Faction views in, inputs out), in its own Worker in the browser. That strengthens the parity candidate.

## Inherited from 31

- Headless runs give each AI Player a `decisionInterval` (ticks between `act` calls, default 1), and views are only built when pulled ([31](31-headless-cli-harness.md)). The "low action frequency" candidate becomes a tunable that saves compute.

## Answer

The AI-training benefits that indirect control actually causes go into [ADR 0010](../docs/adr/0010-indirect-control-doctrine-flags.md) as reasons, alongside the game-design reason. A candidate counts only if indirect control causes it, not if it is merely true of the engine.

- **Player inputs don't scale with army size** (narrowed from "small, fixed action space"). One decision needs a few Flags and Doctrine changes, not one input per unit. The possible Flag placements still grow, with own unit count (`UnitId` anchors, [22](22-behavior-interface.md)) and map size (`Cell` anchors), and there's no cap on inputs per tick ([30](30-sim-render-module-boundary.md)).
- **A low decision cadence suits Flags.** Recruitment adds at most one unit per tick, and there's no move input: remove and place starts recruitment over. Changing Flags often works against the player, so an AI acting every `decisionInterval` ticks ([31](31-headless-cli-harness.md)) loses little. Doctrine is the exception, since a change takes effect at once. Travel time is not a reason, because direct commands have it too.
- **No superhuman micro** replaces "human/AI parity" as a reason. Parity doesn't come from indirect control (direct commands could be shared too). It comes from [23](23-faction-ownership-model.md), [30](30-sim-render-module-boundary.md) and [ADR 0011](../docs/adr/0011-players-receive-only-faction-view.md), and it stays in ADR 0010 as an existing consequence. Fast Doctrine switching remains an AI speed edge, which goes to [43](43-doctrine-change-rate.md).
- **Compact replays: dropped.** Determinism gives seed + level + stamped inputs. Lockstep games with direct commands replay the same way.
- **No engine reasons.** Units deciding for themselves is a game-design choice and needs no further justification.
- **Costs:** credit assignment goes into ADR 0010's Consequences. Expressiveness is dropped: keeping micro out of reach is the design intent.
- Wording: "Player input", never "action" or "action space". No new CONTEXT terms.

## Testing Decisions

None. This ticket changes no behaviour, so there are no `T36.*` entries in [33](33-testing-strategy-scope.md#catalogue).

## Out of Scope

- The AI's strategy (map.md).
- Limiting the rate of Doctrine changes: [43](43-doctrine-change-rate.md).
