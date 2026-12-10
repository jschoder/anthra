# 26 — Starter game registry & demo match (provisional content)

**What to build:** A small provisional game registry (ball, cube, pyramid, d20 UnitTypes with UnitTypeVisuals and simple Behaviours) and a demo Level. Opening the browser build shows a watchable AI-vs-AI Match, and every game-registry property test runs on real types. Behaviours, numbers, Doctrine shapes and Quota are game content, all marked provisional; Map tickets 51–54 will revise them.

**Blocked by:** 21, 22, 23, 24, 25

**Status:** done

Reference: [spec](../spec.md) § Further Notes (contracts without content, starter roster). Map decisions 22, 34, 35, 42, 44, 50.

- [x] Four UnitTypes and their visuals; the game registry passes every load assert (T34.4's "the game registry loads")
- [x] Simple Behaviours that use Flags, PathStyle shaded by Traits, damage Effects and at least one Morph or Spawn
- [x] A demo Level plus Match config with two AI factions and Neutral units, runnable in the browser and through `run`
- [x] The Behaviour contract suite (T33.2) and T44.4 pass over every game UnitType. One exception: T44.4's Guard Flag on a unit, for the Pyramid, hits engine bug [27](27-unit-wedge-liveness.md) and is marked `test.fails`.
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T42.7, T42.8, T42.9, T34.22, T35.11

## Implementation notes

- **Decisions made here (open to the user's review):**
  1. **A provisional scripted AI, `Skirmish`** (user decision; `src/game/skirmish.ts`). An Idle AI would show no Flags, Recruitment or Morph. Every 10th Tick it:
     - sends Tech `{ ascension: true }` once Tick 900 has passed;
     - keeps a Low Guard Flag on each own Pyramid;
     - keeps a High Attack Flag on the visible enemy nearest its units, moving it once that enemy leaves the Flag's roam range;
     - keeps a Mid Explore Flag on the frontier Cell nearest the map centre.
     It draws no randomness.
  2. **Tech:** a game Tech state `{ ascension?: boolean }`. With `ascension`, every Cube must morph into a D20 (`forcedMorph`), and Pyramids make D20s instead of Cubes. This is the Morph, and the Spawn is a Pyramid's.
  3. **Doctrine:** one parameter, `caution` (0..1000, default 500), shared by every type. `DOCTRINE_PARAMS` declares the directions it pushes each decision, which T42.8 reads:
     - up: fogCost, dangerCost, leaveFlag;
     - down: considerFlag.
  4. **T42.7 is read strictly:** a trait/decision pair the contract doesn't list must leave the decision unchanged. Charisma moves nothing of its own unit, only the `considerFlag` of a recruit asked by a Guard Flag on it.
  5. **Trait shading** (`pathStyle`):
     - fear (`caution` × lack of courage) raises fogCost and dangerCost;
     - low sociability raises crowdCost.
     `considerFlag` accepts while `assigned × 100 ≤ sociability + the anchor unit's charisma`, and declines when hurt below `caution`. `leaveFlag` fires below `caution − (courage + loyalty)/4` of MaxHealth.
  6. **Desertion by neglect:** a player unit counts Ticks with no Flag in a shared UnitState field `neglect`. It converts to Neutral once `neglect × (1000 − loyalty) > 600 000`. Pyramids, which never get a Flag of their own, have loyalty 1000.
  7. **Roles while serving no Flag:**
     - Ball: scouts a random cell within 8, unexplored first;
     - Cube and D20: chase the nearest visible enemy;
     - Pyramid: makes units.
     Flag kinds per role: Balls take Explore and Persuade, Cubes and D20s Attack, Guard and Persuade, and Pyramids only Guard. Cubes and D20s strike the nearest enemy in reach every Tick (3 or 5 damage). Every hurt player unit heals 1 every 10 Ticks, so fights ebb instead of ending in a full wipe.
  8. **Spawn per [35]:** a Pyramid makes a unit in a random direction, just outside its circle, while its faction has under 30 units and no unassigned own unit stands within 1.5 cells of it. The new unit itself ends the condition. There's no cost in UnitState, and a refused spawn simply retries.
  9. **Morph fit per [35]:** a unit due to morph first steers to its own Cell with `fitRadius`. If that move ends and the morph is still refused (units in the way), it steers to a random known-walkable neighbour, which [35] leaves to the Behaviour.
  10. **The fixture visuals reuse the game meshes** (`ballMesh` and the others, exported from `src/game/visuals.ts`), so T27.2's shapes and the game's can't drift.
- **Structure** (`src/game/`):
  - `unitTypeId.ts` holds the `UnitTypeId` enum. `roster.ts` holds `gameUnitTypes`: radii 200/300/400/350, the Behaviours, and the numbers on top.
  - `doctrine.ts`, `tech.ts`, `skirmish.ts`.
  - `registries.ts`: `AiPlayerId.Skirmish`.
  - `visuals.ts`: Ball rolls, the rest hop.
  - `serveFlag.ts`: `inRange` is now exported, and the AI uses it.
  - `levels/demo.json`: 96×80, unchanged map. Each faction has a Pyramid, 4 Cubes and 3 Balls, 26 cells apart. Neutral has 3 Balls and 3 D20s in between.
  - `levels/demo.match.json`: two Skirmish factions, `maxTicks` 3000. `main.ts` takes its factions.
- **Tests:**
  - `test/fixtures/scene.ts`: random scenes for any registry and type (Grid, walls, factions, Flags, Tech, Doctrine, per-unit draws). T33.2 (`behaviour-contract.test.ts`) now runs on it, over the fixture and game registries.
  - `test/property/game-registry.test.ts`, per game type: **T42.7** per trait plus anchor charisma, **T42.8** per Doctrine parameter, **T34.22**, **T35.11**, and **T42.9** over all type pairs, with non-vacuity guards.
  - **T44.4** (`flags.test.ts`) runs over `serveFlag` alone (fixture types only) and every game type.
  - **The demo:**
    - Scenario, `demo.test.ts`: the config binds two AIs and Neutral units of the roster. Over 1200 Ticks: both factions place Flags, units die, a Pyramid spawns, and a starting Cube becomes a D20.
    - Harness, `demo.test.ts`: the shipped bin, built in global setup, runs `run levels/demo.match.json` and then `replay`; both exit 0.
    - Chromium, `demo.test.ts`: 400 Ticks on the shipped sim and AI Workers, drawn by the Renderer with `gameVisuals`, then `replayInNode(…, 'game')` meets every checkpoint. This is ticket 25's "T33.1 on the game roster".
  - Probe: seeds 1–3 over 3000 Ticks. Each faction keeps about 10–15 units, the fights go on, and most Cubes become D20s around Tick 900–1200.
  - Mutation checks, run by hand; each caught:
    - courage raises the fear costs: T42.7;
    - sociability raises crowdCost: T42.7;
    - considerFlag reads courage: T42.7;
    - anchor charisma lowers acceptance: T42.7 anchor;
    - loyalty raises desertion: T42.7;
    - caution lowers leaveFlag: T42.8;
    - caution moves crowdCost: T42.8;
    - the style changes once an intent is held: T34.22;
    - no morph while serving: T35.11;
    - a D20's `neglect` is a string: T42.9.
  - Full suite: 62 files, 816 passed, 1 expected fail (below). Coverage gate holds.
- **Limitations and follow-ups:**
  - **[27](27-unit-wedge-liveness.md), engine:** a unit can wedge against a standing one. Its stuck re-path keeps the same route, so the move never ends. T44.4's Pyramid case with a Guard Flag on a unit is `test.fails` until 27 lands. `test.fails` passes on any failure, not just this one.
  - **serveFlag's stale-outcome limitation is kept.** An idle recruit still holding an old Unreachable roams at once, and an Explore recruit completes its Flag at once. A shared UnitState field could fix it, if wanted.
  - **The morph fit reads a stale outcome too:** a unit idle with an old Arrived at ascension skips its own Cell and steps to a neighbour first.
  - **A unit-blocked morph can wait indefinitely** ([35] accepts this). In the probe, 1–3 Cubes per faction never morph.
  - **The demo can stall:** in seeds 2 and 3, the armies lose sight of each other after Tick ~1200–2400.
  - **Test weaknesses:**
    - T34.22's "saw an intent" guard is global over all types, because the Pyramid rarely writes one;
    - the anchor-charisma test is vacuous for the Ball, which takes no Guard Flag;
    - T35.11's oracle is `forcedMorph` itself.
  - **Self-heal** wasn't asked for. It keeps the demo going.
  - **Review leftovers:**
    - `sameIntent` duplicates SimCore's private `sameRoute` (plus `fitRadius`);
    - the `visual` helper is in both the game and fixture visuals;
    - the Chromium demo test repeats `browser-match.test.ts`'s play loop;
    - scene.ts casts state to mutable in several places;
    - `behaviourInputs` keeps getting the same arguments.
