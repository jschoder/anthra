# 31 — Every unit Roams when there is nothing else to do (starter roster)

**What to build:** Map decision 58 in the starter roster. Every unit with no foe and no goal Roams: a slow move (`useMaxSpeed: false`) to a random Cell near a centre, with random short pauses. The centre is its Flag's anchor, or the unit itself when it serves no Flag. A roaming unit that stands still, stuck or not, re-picks at random. This covers every type and every faction, Neutral included. Game content only, still provisional.

**Blocked by:** [30](30-move-intent-use-max-speed.md)

**Status:** done

Reference: Map decision [58](../../babylon-rts-spec/issues/58-roam-when-idle.md), which amends 44. It amends ticket [26](26-starter-roster-demo.md), decision 7 (roles while serving no Flag).

- [x] **One roam step** for both centres (for example `roam(unit, view, style, centre)` beside `serveFlag`):
  - At speed 0, with or without a held intent, it picks a new roam with a 1-in-`ROAM_PAUSE` (15) chance per Tick, from its own draw of `view.rng`. Otherwise it returns nothing, so the unit keeps its intent or keeps standing.
  - The spot: draw two Cells from those within `FLAG_ROAM_RANGE` of the centre that are on the map, not the unit's own Cell and not known to block. Take the one closer to the centre; on a tie, take the first. With no candidate, it doesn't move.
  - The intent: `{ target, style, useMaxSpeed: false }`.
- [x] **`serveFlag`**: the approach is unchanged (full speed, toward the anchor until within range or Unreachable), and so is Explore completion. Roaming goes through the roam step, centred on the anchor's Cell. A held intent within range of the anchor is a roam: it stands unless the re-pick fires. **Amended (user, 2026-12-16):** the held approach itself stands. See Done.
- [x] **`gameBehaviour`** runs `chase ?? serveFlag ?? roam` (centred on the unit itself) for every type. The `scout` and `stand` roles and `SCOUT_RANGE` go away. The Pyramid's `produce` adds its Effects in the same Tick as its roam. That is its only extra, with no rule of its own (user: the Pyramid is an early prototype).
- [x] `sameIntent` compares `useMaxSpeed` (T34.22).
- [x] Doc comments: the roster header, `serveFlag` (the roam and its limitations), and `FLAG_ROAM_RANGE` ([flags.ts:11-14](../../../src/sim/flags.ts#L11-L14): also the roam range for a unit serving no Flag).
- [x] **Ticket 27's repro:** the T44.4 case "Pyramid, a Guard Flag on a unit" is marked `test.fails` ([flags.test.ts:415-418](../../../test/scenario/flags.test.ts#L415-L418)). It is a roam, which the re-pick may now free, so `test.fails` would fail. Make that case a plain test if it passes. Re-home 27's repro on a move with a goal (an approach or a `fitRadius` move), and update 27's Repro section.
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): **T58.4, T58.5, T58.6, T58.7**, and still T33.2, T34.22, T42.7, T42.8, T44.4, T56.1, T56.2, and the demo tests.

## Implementation notes

- **Draw indices:** 0 is the roam spot today (`roamSpot`, `scout`), 1 is the Pyramid's spawn heading, and 2 is `fitSpot`. The pause and the second spot need their own indices. A draw index never changes meaning within one Tick.
- **T34.22 with the re-pick:** on the same view, a second `update` makes the same draws. A unit standing at speed 0 that re-picks on the first call picks the same spot again on the second. `sameIntent` then returns `{}`.
- **T44.4's window:** at `ROAM_SPEED` and with pauses, roams take longer. The test may need more Ticks to see 3 distinct targets. Consecutive targets still differ, because a re-pick of the held target is filtered by `sameIntent`.
- **Consequence of the rule (accepted, 58):** after an approach ends Unreachable far from the anchor, the next roam heads for a Cell near the anchor at `ROAM_SPEED`, which can be a long, slow walk. It stays stateless, with 0 special cases.
- **Accepted (58):** a leftover goal move still runs to its end at full speed. A heavy unit turning in place at speed 0 can sometimes re-pick. Pyramids produce faster and desertion rises.
- **Probe and report:** seeds 1–3 over 3000 Ticks, compared with ticket 26's probe (each faction keeps about 10–15 units):
  - the share of unit-ticks standing still in streaks of 3 s or more, by cause: stuck with a goal, roaming, or fighting;
  - army sizes, desertions to Neutral, and Pyramid spawns.
  - The scratch probes from the decision session measured stillness by cause; rebuild them if they are gone.

## Done

- **Held approach stands (user decision, amends the `serveFlag` item).** The literal rule broke T34.22. Scene units stand at speed 0, so an update returning the approach, then holding it (its target, the anchor, is in range), ran the roam step and re-picked 1 Tick in 15. In `serveFlag`, a held intent that `sameIntent`s the approach returns `{}`. Any other held intent in range (a roam, or a leftover goal move) goes through the roam step. T34.22 and T44.4 hold as written. Accepted: a wedged approach stays wedged until [27](27-unit-wedge-liveness.md) lands, as 58's Out of Scope says. Also accepted: a stale approach no longer `sameIntent`s the approach, and at speed 0 it may give way to a roam before it arrives. That happens when a unit anchor has moved a Cell (Pyramids now roam) or the PathStyle has changed. It is untested, because T44.4 anchors on an inert Post.
- **Code:**
  - `roam(unit, view, style, centre)`, `ROAM_PAUSE` and `sameIntent` (moved from the roster, now comparing `useMaxSpeed`) live in `src/game/serveFlag.ts`.
  - Draws: 0 is the first spot, 1 the spawn heading, 2 `fitSpot`, 3 the second spot, 4 the pause.
  - With no candidate Cell, the roam returns nothing; the old fallback to the anchor goes.
  - In the roster, `gameBehaviour(preset, { strike, takes, produce? })` runs `chase ?? serveFlag ?? { ...roam, ...produce }`.
- **Tests:**
  - **T58.4** (`test/property/game-registry.test.ts`): `sceneOf`, 15 Ticks of draws per scene. The roam case is: no Flag, a held intent in range of the anchor, or no intent with Unreachable or the unit in range (not Explore). Outside it, no intent is slow. Guard counters keep it from being vacuous.
  - **T58.5:** a lone unit on an open 11×11 Grid, with no Flag, Neutral, or serving a Flag, over 3000 Ticks. The mean target distance is below the midpoint between the mean over candidates and the exact expected closer-of-two distance. A plain "below the mean" didn't catch a single draw: every type shares the same draws, so it had only 2 independent samples.
  - **T58.6:** the same scenes. The share of new roams is within ±25% of `1/ROAM_PAUSE`, with no intent and holding a roam to the anchor's own Cell. Moving, it never returns an intent.
  - **T58.7** (`test/scenario/demo.test.ts`): every Neutral unit and Pyramid at Tick 300 is off its Level start.
  - Added, for mutations no test caught:
    - T56.1 also holds a slow intent to the foe's Cell, and gets the full-speed chase back;
    - "T44.4 holding its approach at speed 0" (property file): it never re-picks.
  - T44.4's Pyramid Guard-on-unit case is a plain test now. The 1000-Tick window was enough.
  - The demo "watchable" test now counts every unit ever seen as a Cube: in seed 1 all the starting Cubes die before ascension (the last at Tick 851). The user approved this; it amends ticket 26's "a starting Cube becomes a D20".
- **27's repro** moved to a `test.fails` in `test/scenario/pathing.test.ts`: a fixture unit with 27's exact geometry and a scripted move. A held approach could have carried it too, but the fixture doesn't depend on game content (user decision). Traced first: the Position stays frozen, the path stays `[(9, 7)]` and `blockedTicks` cycles 1–10. 27's Repro section is updated.
- **Mutations, each caught:**
  - `sameIntent` ignoring `useMaxSpeed` (T56.1, T58.6);
  - no pause (T58.6);
  - a single draw (T58.5);
  - a roam at full speed (T58.4, T58.6);
  - re-picking while moving (T58.6);
  - a held approach re-picking (T44.4, held approach);
  - taking the farther spot (T58.5);
  - no roam without a Flag (T58.5, T58.6, T58.7).
- **Full suite:** 63 files, 882 passed, 1 expected fail (27). The coverage gate holds.
- **Probe**, seeds 1 / 2 / 3, 3000 Ticks. Shares are of all unit-ticks standing still in streaks of 3 s or more. "Fighting" means an enemy player unit within `CHASE_RANGE`, sight ignored.

  | | before (HEAD `2669470`) | after |
  |---|---|---|
  | stuck with a goal | 34.0 / 49.4 / 37.4% | 1.7 / 14.4 / 3.9% |
  | no target / roaming | 21.9 / 22.5 / 21.4% | 15.5 / 17.4 / 13.4% |
  | fighting | 12.1 / 3.7 / 11.0% | 2.7 / 5.1 / 2.8% |
  | armies f1/f2/Neutral at Tick 1000 | 11/10/6, 10/10/6, 12/10/6 | 2/7/6, 21/15/6, 15/10/6 |
  | at Tick 3000 | 2/2/6, 0/9/6, 4/0/6 | 0/30/7, 3/3/6, 5/0/6 |
  | desertions to Neutral | 0 / 0 / 0 | 1 / 0 / 0 |
  | spawns | 63 / 46 / 51 | 64 / 47 / 55 |

  - What's still stuck with a goal is mostly approaches (Cube 1.3 / 8.9 / 3.2%, D20 in seed 2), which is the accepted cost of the held approach standing, plus morph fits (Cube 4.8% in seed 2, as 26 noted).
  - What's still roaming is mostly units **serving a Flag, holding a roam, blocked** (5.1 / 10.0 / 4.5%): crowding near the anchor, which the closer-of-two bias makes worse. Each re-pick turns the unit toward another spot that is often blocked too. Turning in place holding a roam is 2–4%, and pauses with no intent 3–5%.
  - Ticket 26's "about 10–15 units per faction" no longer holds at HEAD: since ticket 29, fights wipe out armies. After this ticket, seed 1 ends 0 against 30, at `ARMY_CAP`.
