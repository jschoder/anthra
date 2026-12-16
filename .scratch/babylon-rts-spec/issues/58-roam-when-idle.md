# Roam when there is nothing else to do

Type: grilling
Status: resolved

## Question

User, 2026-12-16: a unit should not stand still for a long time. With no particular point to move to, it moves around with short pauses. This also applies when it serves a Flag, but then with a bias toward staying close to the Flag.

Today (demo Match, seeds 1–3, 3000 Ticks; share of all unit-ticks spent standing still in streaks of 3 s or more):
- **Stuck with a target, 34–49%:** Cubes and D20s serving a Flag, and Neutral Balls. Every long stuck streak checked (seed 1) is engine bug [27](../../babylon-rts-engine/issues/27-unit-wedge-liveness.md): `blockedTicks` reaches `BLOCKED_REPATH_TICKS`, the re-path keeps the same one-waypoint route, and the loop repeats.
- **No target, 21–22%:** Neutral D20s (all match), Pyramids, and Cubes and D20s serving no Flag. These run the `stand` and `produce` roles.
- **A foe within `CHASE_RANGE`, 4–12%:** fighting.
- **Serving a Flag with no target, about 0%:** `serveFlag` already roams within `FLAG_ROAM_RANGE` of the anchor. It picks the next spot as soon as a move ends.

## Points to settle

- **Scope:** units with no target only, or stuck units too. 27 is an engine bug, and this issue is Behaviour content.
- **Which moves are random**, and how fast they go.
- **How the slow speed is set:** a `MoveIntent` field (engine), or a `UnitState` flag that `maxSpeed(unit)` reads (content only).
- **Pauses:** how long they are, and whether they need state.
- **Where a unit with no Flag goes:** the range, and whether it prefers unexplored cells (the Ball's `scout` today).
- **Pyramids:** do they move while they produce?
- **The bias toward the Flag:** the current hard disc, a softer bias inside it, or no hard limit.
- Prefer a design with no new special cases. A limitation is acceptable if it avoids one.

## Inherited

- [44](44-flag-look-prototype.md): a unit serving a Flag gets as close as it can, then roams within `FLAG_ROAM_RANGE` = 4 cells of the anchor. T44.4.
- [56](56-engage-visible-enemies.md): `chase ?? serveFlag ?? role` for every type. A due morph and leaving a hurt Flag come first.
- [22](22-behavior-interface.md): a Behaviour is stateless and sees its own unit in full (`speed` and `blockedTicks` included). It draws randomness only from `view.rng`.
- [34](34-pathfinding.md), T34.22: no churn. An intent that plans the same route doesn't re-path.
- [45](45-sim-tick-rate.md): 10 Ticks/s. Roster `MaxSpeed`, in sub-units per Tick: Ball 120, Cube 80, D20 70, Pyramid 40.
- Engine ticket [26](../../babylon-rts-engine/issues/26-starter-roster-demo.md), decisions 7 and 8: the roles of units serving no Flag, and the Pyramid's spawn rule. All provisional content.

## Out of Scope

- Fixing engine bug [27](../../babylon-rts-engine/issues/27-unit-wedge-liveness.md). Moves with a goal (a chase, the way to a Flag's anchor, a morph fit) still get stuck until it lands.
- Shading roaming or pauses by Traits or Doctrine.
- Fear ([57](57-fear-gates-engaging.md)).

## Answer

Resolved 2026-12-16 (grilling with the user).

- **Every unit Roams when it has nothing else to do.** The order stays: a due morph, leaving a hurt Flag, then `chase ?? serveFlag ?? role`. Roaming is what remains with no foe and no goal. This covers every type and every faction, `Neutral` included. The `scout` and `stand` roles and `SCOUT_RANGE` go away.
- **One rule, two centres.** A roam goes to a Cell near a centre: the Flag's anchor (its Cell, or the anchor unit's Cell as it moves), or the unit itself when it serves no Flag. Draw two Cells within `FLAG_ROAM_RANGE` (4) of the centre that are on the map, not the unit's own Cell and not known to block, and take the one closer to the centre. That is the bias: a unit serving a Flag stays about 2 cells from the anchor on average, and a roam with no Flag is about 2 cells long. The Ball's preference for unexplored Cells goes too: the user wants random directions, and slower exploration without an Explore Flag is welcome.
- **Roaming is slow.** A roam's `MoveIntent` sets `useMaxSpeed: false`. Movement then caps the speed at `min(ROAM_SPEED, MaxSpeed, MAX_STEP)`. `ROAM_SPEED = 25` sub-units per Tick (0.25 cells/s, about a third of the roster's average `MaxSpeed`). It is the same for every type. It is a SimCore named constant, like `FLAG_ROAM_RANGE`, so every Behaviour roams at the same speed. Chasing, approaching a Flag's anchor and a morph fit leave `useMaxSpeed` unset and run at full speed.
- **Pauses, and getting stuck, with no state.** A unit that would roam and stands at speed 0, with or without a held target, picks a new roam with a 1-in-15 chance per Tick, from its own draw of `view.rng`. Pauses average 1.5 s: 95% end within 4.5 s and 99.9% within 10 s. The same trigger frees a roaming unit stuck by 27. On a scratch copy, re-picking cut the long stuck share of unit-ticks from 44–51% to 4–6% in seeds 1–2. In seed 3, units stuck on a morph fit (not a roam) remained.
- **A Pyramid roams and produces in the same Tick.** It gets no rule of its own. A spawn already uses the Pyramid's current Position. A Guard Flag anchored on it moves with it.
- **`useMaxSpeed` (engine):** an optional boolean on `MoveIntent`, absent meaning `true`, so no existing intent changes. It doesn't trigger a re-plan (`sameRoute` ignores it, like `fitRadius`). The roster's `sameIntent` compares it, so T34.22 still holds.
- **Accepted:**
  - A leftover goal move, such as a chase toward a foe that has since left range, still runs to its end at full speed, as today. If it stands still, the re-pick takes over.
  - A heavy unit turning in place at speed 0 can sometimes re-pick mid-turn.
  - Pyramids produce faster, since a new unit roams out of the 1.5-cell wait range instead of waiting to be recruited. More units serving no Flag means more desertion to Neutral. Units serving no Flag drift about 13 cells over a 3000-Tick match.
  - The roam re-pick hides 27 for roaming units. 27 stays open for moves with a goal.
- **No ADR.** This is provisional content plus one optional engine field, easy to reverse (as in [56](56-engage-visible-enemies.md)).
- CONTEXT: **Roam** is new, and **MoveIntent** and **Flag** are amended. Amends [44](44-flag-look-prototype.md) (see its "Amended by 58") and engine ticket [26](../../babylon-rts-engine/issues/26-starter-roster-demo.md) decision 7. Engine tickets [30](../../babylon-rts-engine/issues/30-move-intent-use-max-speed.md) (SimCore) and [31](../../babylon-rts-engine/issues/31-roam-when-idle.md) (roster).

## Testing Decisions

T58.1–T58.7 in [33](33-testing-strategy-scope.md#catalogue). T44.4 and T34.22 still hold as written.
