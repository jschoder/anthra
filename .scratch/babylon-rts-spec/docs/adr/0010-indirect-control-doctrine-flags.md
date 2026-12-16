# Indirect control: players steer through Doctrine and Flags, never with unit commands

Players, human or AI, never instruct individual units. Their only inputs are **Tech decisions** (faction-level research choices, added by [23](../../issues/23-faction-ownership-model.md)), **Doctrine** (standing parameters per faction × UnitType, e.g. "tanks: max cautious") and **Flags** (a marker with a kind and a volume, anchored to a Cell or an own-faction unit). Each unit's Behaviour decides for itself from these, from its own state and from what its faction sees ([22](../../issues/22-behavior-interface.md)). This is a deliberate game-design choice. Units are autonomous, and how a player's intent turns into unit actions is meant to be fuzzy: a Flag's volume yields a quota from army size plus an absolute count, not an exact headcount. This retires the **Command** concept from [19](../../issues/19-movement-model.md).

It also suits AI Players ([36](../../issues/36-indirect-control-ai-benefits.md)):

- **Player inputs don't scale with army size.** One decision needs a few Flags and Doctrine changes, not one input per unit. The possible Flag placements do still grow, with own unit count (`UnitId` anchors) and with map size (`Cell` anchors).
- **A low decision cadence suits Flags.** A Flag recruits at most one unit per tick, and moving one means removing it and placing a new one, which starts recruitment over. Changing Flags often works against the player, so an AI that acts only every `decisionInterval` ticks ([31](../../issues/31-headless-cli-harness.md)) loses little. Doctrine is the exception: a change takes effect for every unit at once.
- **No superhuman micro.** No player controls single units, so an AI can't win through per-unit reaction speed. Fast Doctrine switching remains an AI speed edge, accepted for now ([43](../../issues/43-doctrine-change-rate.md)).

## Considered options

- **Direct unit commands** (the usual RTS model): a player sends a Command to a unit and its Behaviour translates or refuses it. We looked at three ways to deliver one: a one-shot per tick, an engine-held "current order", or a persistent queue on the unit. All three were rejected because players don't command units in this game.
- **Units claim flags through their own state**: rejected. Under start-of-tick reads, every unit sees the same under-filled flag and all of them claim it at once (overshoot, then oscillation). Instead the Flag recruits, asking one unit per tick by distance, and each unit accepts or declines.

## Consequences

- The AI player's action set is just Tech decisions, Doctrine changes, and placing and removing Flags. It's the same action set a human player has.
- Credit assignment is harder for AI training. A fuzzy quota, recruitment that units can decline and autonomous Behaviours put many ticks between a Player input and its outcome.
- Every Behaviour implements `considerFlag` as well as `update`. A unit leaves a flag only by its own choice, and a flag never sends units away.
- Adding direct commands back later means reworking the inputs to the Behaviour view, the MoveIntent ownership in [19](../../issues/19-movement-model.md), and the AI API.

## Amended by 59

[59](../../issues/59-crown-prototype.md) adds the **Crown**: one unit per player Faction that its Player moves directly. It is the one exception to "never instruct individual units". Every other unit stays under indirect control.

- A fourth Player input sends the Crown to a Cell. It sets the Crown's MoveIntent, which the Crown's Behaviour never sets. That Behaviour only strikes and heals. The input is not a Command, and Command stays retired.
- "No superhuman micro" still holds, without a cooldown:
  - A strike hits whatever is in reach each Tick, with no projectile, so there is nothing to dodge.
  - The Crown is slower than every unit (0.3 cells/s), so it can't escape or kite.
  - At weight 25 it speeds up at 1 cell/s² (the picked acceleration) and brakes at 2 cells/s². It needs 3 Ticks to reach full speed, 2 to stop and 5 to reverse, so a command every Tick gains almost nothing.
  - A cooldown on the Crown move was rejected for the 3 special cases [43](../../issues/43-doctrine-change-rate.md) counted for a Doctrine cooldown. Revisit if AI Crown micro turns out to decide matches.
- Inputs still don't scale with army size: each Player has one Crown.
- The AI player's action set gains the Crown move.
- The rework the last Consequence foresaw happens in part. MoveIntent ownership ([19](../../issues/19-movement-model.md)) gets one exception, and the AI API gains the Crown move. The Behaviour view is unchanged.
