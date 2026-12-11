# Engage visible enemies, even away from the Flag

Type: grilling
Status: resolved

## Question

User, 2026-12-10: when an enemy unit is visible, a unit moves toward it, even if that takes it away from its Flag for a while. Neutral units don't count.

Today:
- A unit serving a Flag only approaches its anchor and roams there, whatever it sees ([44](44-flag-look-prototype.md), `serveFlag` wins over the role at [roster.ts:78](../../../src/game/roster.ts#L78)).
- Only a Cube or a D20 that serves **no** Flag chases. It heads for the nearest visible non-Neutral unit within `CHASE_RANGE` = 10 cells of itself ([roster.ts:175](../../../src/game/roster.ts#L175)).
- Strikes need no move intent: Cubes and D20s hit the nearest enemy within 2 or 2.5 cells every Tick, Flag or not.

## Points to settle

- **Which types.** Only Cubes and D20s strike. A Ball that walks up to an enemy can't hurt it, and a Pyramid would leave the spot where it makes units. Recommendation: only types that strike, i.e. the existing `chase` role is tried before `serveFlag`.
- **What counts as visible.** `visibleOthers` is the whole faction's Visible set ([25](25-fog-visibility-computation.md)). Without a range, one sighting anywhere pulls every fighter off every Flag. Candidates: `CHASE_RANGE` from the unit (as today), the unit's own Sight range, or a range from the anchor (next point).
- **What "for a while" means**, i.e. what ends the chase:
  - (a) The enemy dies, leaves sight or moves out of range. Then `serveFlag` brings the unit back. Stateless, 0 new constants. Cost: a Flag has no pull while any enemy is within range.
  - (b) A leash: only enemies within `L` cells of the **anchor** count. Stateless, 1 new constant, and a Guard Flag keeps its meaning. A leash on the **unit's** distance instead would flip on and off at the edge.
  - (c) A time limit: a new UnitState counter, plus a cooldown so the unit doesn't re-engage the next Tick. 2 special cases.
- **Which Flag kinds.** All kinds the type takes, or Attack only. On Guard the unit leaves the unit it guards. On Persuade it fights instead of persuading ([52](52-neutral-to-faction-conversion.md), still open). Only Balls take Explore.
- **The assignment stays.** A chasing unit keeps its `flagAssignment` and still counts toward the Flag's assigned count ([22](22-behavior-interface.md): units leave only by `leaveFlag`). Accept, or have it leave?
- Prefer a design with no new special cases. A limitation is acceptable if it avoids one.

## Inherited

- [44](44-flag-look-prototype.md): one rule for every kind, get close and then roam within `FLAG_ROAM_RANGE` = 4 cells. The engine is blind to kinds, so this is Behaviour content only.
- [23](23-faction-ownership-model.md): all player factions are mutually hostile, and Neutral never attacks. `nearestFoe` already skips Neutral units.
- [25](25-fog-visibility-computation.md): an enemy is visible iff its Cell is in the faction's Visible set.
- [34](34-pathfinding.md), T34.22: no churn. `chase` re-targets only when the foe changes Cell (`sameIntent`).
- Engine ticket [26](../../babylon-rts-engine/issues/26-starter-roster-demo.md), decision 7: the roles of units serving no Flag. All of it is provisional content.

## Amends on resolution

- [44](44-flag-look-prototype.md) "one rule for every kind", and CONTEXT **Flag** ("get as close as they can, then roam").
- T44.4 in [33](33-testing-strategy-scope.md#catalogue): "every move target lies within `FLAG_ROAM_RANGE`" holds only while no enemy is engaged.
- A follow-up engine ticket for `src/game/roster.ts` and `serveFlag.ts`.

## Out of Scope

- Engine changes.
- Fear: gating or shading engagement by Traits or Doctrine (courage, `caution`). The user asked for it on 2026-12-11 ("unless something like fear prevents them"), and it is deferred to [57](57-fear-gates-engaging.md).
- Directly controlled unit types (user, 2026-12-11: "will come later"). They conflict with [ADR 0010](../docs/adr/0010-indirect-control-doctrine-flags.md) and CONTEXT **Player** (players never command individual units), so they need their own issue.
- Neutral units engaging anyone ([23](23-faction-ownership-model.md)).

## Answer

Resolved 2026-12-11 (grilling with the user).

- **Every player type engages, and every type strikes.** User: a unit moves toward the enemy and attacks, unless its type is directly controlled (later) or something like fear stops it ([57](57-fear-gates-engaging.md)). Balls and Pyramids gain a strike: Ball 2 damage / 1500 reach, Pyramid 4 / 2500. Cube 3 / 2000 and D20 5 / 2500 stay. Neutral units never engage and never count as foes ([23](23-faction-ownership-model.md)).
- **Engage comes first:** `chase ?? serveFlag ?? role`, for every type. The existing `chase` becomes every type's first step. A due morph and leaving a Flag when hurt still come before it.
- **Range: `CHASE_RANGE` = 10 cells from the unit**, as today. The foe is the nearest visible non-Neutral unit within it, also on the way to the Flag. The chase ends when the foe dies, leaves the Visible set or leaves the range. Then `serveFlag` brings the unit back. Stateless, 0 new constants. Accepted cost: a Flag has no pull on a unit while an enemy is within 10 cells of it, and a faster foe can lead the unit far away.
- **Every Flag kind.** Guard units leave what they guard, Persuade units fight, Explore Balls chase. Behaviours stay blind to kinds ([44](44-flag-look-prototype.md)).
- **The assignment stays.** A chasing unit still counts toward its Flag's assigned count. It builds no neglect and needs no new Recruitment ([22](22-behavior-interface.md)).
- **A Pyramid stops producing while it engages.** Engaging replaces the role, with no merge rule. Accepted limitation: any enemy within 10 cells of a Pyramid, a scout Ball for example, pauses its production.
- **Accepted limitation, stale Unreachable.** `serveFlag` is stateless and can't tell a chase's Unreachable from its own. Take an Explore Ball whose chase ends Unreachable, with the foe gone on the next Tick: it completes its Flag where it stands. A fighter in that spot just roams back toward the anchor. This joins `serveFlag`'s existing "old Unreachable" limitation.
- **Content only:** no engine change. No ADR, since this is provisional content and easy to reverse. No new CONTEXT term. CONTEXT **Flag** is amended.
- Amends [44](44-flag-look-prototype.md) (see its "Amended by 56") and T44.4. Engine ticket [29](../../babylon-rts-engine/issues/29-engage-visible-enemies.md).

## Testing Decisions

T56.1 and T56.2 in [33](33-testing-strategy-scope.md#catalogue), plus T44.4 amended there.
