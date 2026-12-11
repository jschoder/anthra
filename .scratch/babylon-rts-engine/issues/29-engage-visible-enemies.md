# 29 — Every unit engages visible enemies (starter roster)

**What to build:** Map decision 56 in the starter roster. Every player unit heads for the nearest visible non-Neutral unit within `CHASE_RANGE` (10 cells) before it serves its Flag or follows its role, and every type strikes. Game content only, still provisional: no engine change.

**Blocked by:** —

**Status:** done

Reference: Map decision [56](../../babylon-rts-spec/issues/56-engage-visible-enemies.md), which amends 44 and T44.4. It amends ticket [26](26-starter-roster-demo.md), decision 7 (roles while serving no Flag).

- [x] `gameBehaviour` (`src/game/roster.ts`) runs `chase ?? serveFlag ?? role` for every type. A due morph and `leaves` still come first.
- [x] Ball and Pyramid gain a strike: Ball 2 damage / 1500 reach, Pyramid 4 / 2500. Cube and D20 are unchanged.
- [x] Doc comments: the roster header, `CHASE_RANGE` (no longer "an idle Cube or D20"), and `serveFlag`'s limitation note (adds the stale chase Unreachable, below).
- [x] T44.4 fixture worlds have no visible non-Neutral unit within `CHASE_RANGE` of the servant.
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): **T56.1, T56.2**, the amended **T44.4**, and still T33.2, T34.22, T42.7, T42.8.

## Implementation notes

- **`chase` must tell "no foe" from "hold".** Today it returns `{}` in both cases. With `chase` first, a held chase would fall through to `serveFlag`, which sees an intent outside the roam range and re-targets the anchor, so the next Tick `chase` re-targets the foe: flip-flop and churn (T34.22). `chase` returns `null` when there is no foe.
- **`role` is no longer `chase` for Cubes and D20s.** Their role, reached only with no foe and no Flag, does nothing. Keep it a plain no-op role. Don't call `chase` twice.
- **Accepted limitation:** an Explore Ball whose chase move ends Unreachable, with its foe gone on the next Tick, completes its Flag where it stands. `serveFlag` is stateless and can't tell a chase's Unreachable from its own. Don't add state for it (56).
- **Pyramids** stop producing while a foe is in range. That is accepted (56): engaging replaces the role, and the role's Effects are dropped too.
- `Skirmish` is unchanged. Its Attack Flag rule ("move once the enemy leaves the roam range") still holds.
- **Done:**
  - `chase` is a plain function, not a Role. Cubes and D20s get a no-op role, `stand`.
  - `STRIKE` (a per-type record) and `CHASE_RANGE` are exported so the tests can read reach and range. `Options.strike` is now required.
  - Tests in `test/property/game-registry.test.ts`, per game type:
    - **T56.1:** engage or hold, the Flag kept, with `fc.pre` and guards that both assigned and unassigned scenes ran. A held intent must be exactly the one it would pick afresh.
    - **T56.1 range edge:** a foe at `CHASE_RANGE` is engaged, one cell beyond it is not. Random scenes (≤ 6×6) never exceed the range.
    - **T56.1 T56.2 Neutral (metamorphic):** a unit's intent and strikes stay the same with every unit it may not engage removed from sight.
    - **T56.2:** one strike on the nearest foe within the type's reach, and none without one.
  - T44.4's Servant asserts that no foe is ever in sight.
  - Mutations, each caught:
    - serveFlag before chase;
    - Neutral counted as a foe or a strike target;
    - a held chase returning null (T34.22);
    - `{}` on no foe (T44.4);
    - Neutral engaging or striking;
    - Ball wired to Pyramid's strike;
    - no `CHASE_RANGE`;
    - a hold that ignores style.
  - **Not caught, by design:** changing a reach number, because the tests read `STRIKE`.
