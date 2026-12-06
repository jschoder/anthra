# Doctrine change rate

Type: grilling
Status: resolved

## Question

Should the rate of Doctrine changes be limited, and if so how? A Doctrine change takes effect for every unit of a type in the next tick. An AI can flip a parameter (e.g. "tanks: max cautious") on and off every tick in response to what it sees, which is faster than any human can react. That's a per-type speed edge that indirect control alone doesn't remove.

## Points to settle

- Whether a limit is needed at all, or the edge is accepted.
- The mechanism, e.g. a cooldown per faction × UnitType, a delay before a change takes effect, or units adapting gradually toward the new Doctrine.
- Whether it applies to every Player or only matters for AI. Human/AI parity ([ADR 0010](../docs/adr/0010-indirect-control-doctrine-flags.md), [ADR 0011](../docs/adr/0011-players-receive-only-faction-view.md)) argues for the same rule for both.
- How a throttled input behaves in the Inputs phase ([30](30-sim-render-module-boundary.md)): dropped, queued or clamped, and what a Replay records.
- Prefer a design with no new special cases. A limitation is acceptable if it avoids one.

## Inherited from 36

- The "no superhuman micro" reason in [ADR 0010](../docs/adr/0010-indirect-control-doctrine-flags.md) covers only per-unit micro. Fast Doctrine switching is the remaining gap ([36](36-indirect-control-ai-benefits.md)).
- Flags already resist fast changes: recruitment adds at most one unit per tick, and moving a Flag starts recruitment over.

## Answer

Resolved 2026-12-06 (grilling with the user).

**No limit. The edge is accepted for now.** That adds 0 special cases. Each option, with its special cases:

- **Cooldown per faction × UnitType:** rejected, with at least 3 special cases. It needs a new faction state field (the last change tick), a reject path in the Inputs phase, and a cooldown in the Faction view, or else inputs get dropped silently. The reject path also clashes with [31](31-headless-cli-harness.md)'s strict headless inputs, which treat an invalid input as an AI bug.
- **Fixed delay before a change takes effect:** rejected. It doesn't limit the rate: the AI still alternates every tick, just shifted. Both sides get the same extra lag, so the AI keeps its reaction margin. It would also need pending-Doctrine state and a view field.
- **Engine-side gradual adaptation** (the effective Doctrine ramps toward the target): rejected. It adds a new concept (target vs effective Doctrine), new state, and both values in the view.
- **Behaviour-side lag:** no rule. A Behaviour may already smooth Doctrine in its own `UnitState`, but the engine can't enforce that, so it is no limit.

Why accepting is fine for now: the size of the edge is unknown. The tick rate is still open (map.md). _([45](45-sim-tick-rate.md) set 10 ticks/s and confirmed this decision.)_ Doctrine works through Behaviour decisions such as PathStyle, and Weight inertia, Paths and Recruitment already slow down the physical effect.

- **Parity:** every Player has the same rule, which is none ([ADR 0010](../docs/adr/0010-indirect-control-doctrine-flags.md), [ADR 0011](../docs/adr/0011-players-receive-only-faction-view.md)).
- **Inputs phase unchanged** ([30](30-sim-render-module-boundary.md)): every valid Doctrine change is applied and stamped in the Replay.
- **Revisit** if the prototype shows that AI flip-switching decides matches. The fallback is a cooldown per faction × UnitType (map.md, "Not yet specified").
- No ADR, because adding a cooldown later is cheap. No new CONTEXT terms.

## Testing Decisions

None. No behaviour changes, so there are no `T43.*` entries in [33](33-testing-strategy-scope.md#catalogue).

## Out of Scope

- The sim tick rate (map.md). _(Resolved by [45](45-sim-tick-rate.md).)_
- Doctrine parameter sets ([22](22-behavior-interface.md)).
