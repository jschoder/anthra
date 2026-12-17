# 33 — The Crown in the starter roster, the demo Level and Skirmish

**What to build:** Map decision 59 as game content:
- the Crown UnitType;
- one crown per player faction in the demo Level;
- Skirmish guards its crown and never moves it.

Still provisional, like the rest of the roster.

**Blocked by:** [32](32-crown-simcore.md)

**Status:** done

Reference: Map decision [59](../../babylon-rts-spec/issues/59-crown-prototype.md), its Answers. The prototype is [crown.html](../../babylon-rts-spec/prototypes/crown.html), and it opens on the chosen values. It amends ticket [26](26-starter-roster-demo.md) (the roster and the demo) and [29](29-engage-visible-enemies.md) (every player unit chases).

- [x] `UnitTypeId.Crown = 'Crown'`.
- [x] **The Crown UnitType** in `src/game/roster.ts`, with `crown: true`:

  | Field | Value |
  |---|---|
  | collisionRadius | 400 (0.4 cells) |
  | weight | 25: speeds up at 10 sub-units/Tick² (1 cell/s²), brakes at 20. `alignOk(400, 25)` holds |
  | maxSpeed | 30 sub-units/Tick (0.3 cells/s), slower than every type, just above `ROAM_SPEED` |
  | maxHealth | 300, with no Tech change |
  | sight | 5 (decision 1) |
  | strike | damage 1, reach 1500 |

- [x] **Its Behaviour:**
  - It strikes the nearest visible non-Neutral enemy in reach every Tick, as `STRIKE` does for the other types.
  - It heals like every player unit, every `REGEN_TICKS`.
  - Nothing else: no `moveIntent`, no Flag handling, no desertion, no morph, no Effects but the strike and the heal. `considerFlag` returns `false`, though 32 never calls it.
- [x] **The demo Level** (`levels/demo.json`): one crown per player faction, on a free spot beside its starting Pyramid.
- [x] **Skirmish:**
  - It puts a Low Guard Flag on its crown, as on each Pyramid.
  - It never sends a `moveCrown`.
  - Docstring updated.
- [x] Doc comments: the roster header (the Crown, and that it never chases, roams or serves).
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)):
  - **T59.8**;
  - T56.2 with the Crown, and the amended **T56.1, T58.4, T58.6**, which leave it out;
  - still T58.7 and the demo tests.

## Implementation notes

- **Decisions made here (open to the user's review):**
  1. **Sight 5**, the Cube's, in the middle of the roster (Ball 7, D20 6, Pyramid 4). Decision 59 settled only that the crown is an ordinary unit under fog.
  2. **Traits:** fixed mid ranges. Nothing reads them, since the crown never takes a Flag, never deserts and never chases.
  3. **`defaultDoctrine()` is `{}`.** Nothing of the crown's reads Doctrine, its path style included (32's `CROWN_PATH_STYLE`).
  4. **Skirmish guards its crown at Low** and leaves it where it starts. It is the simplest AI that doesn't just give its crown away.
- **The demo now ends.** A Match can stop before `maxTicks` (3000) when a crown falls. Check every test that assumes the full run: ticket 26's demo tests ("watchable", the ascension at Tick 900) and T58.7 at Tick 300.
  - If the demo ends too early to show the ascension, move the crowns behind their armies. Don't change the rules.
  - Report the end Tick and the winner for seeds 1–3.
- **`STRIKE`** gains the Crown entry. `CHASE_RANGE` and the chase don't apply to it.

## Done

- **Code:**
  - `src/game/roster.ts`: the Crown type, `crownBehaviour`, and `strikeAndHeal`, the strike and heal now shared by every type's Behaviour. The Crown's `initialState()` is `{}` (no `neglect`: it never deserts), its traits are fixed at 500, `defaultDoctrine()` is `{}`. Decision 2 was not quite right: its charisma is read, by recruits to the Guard Flag on it. `REGEN_TICKS` is exported for T59.8.
  - `levels/demo.json`: faction 1's crown at Cell (38, 42), faction 2's at (64, 42), 2 cells beside each Pyramid, mirrored. Appended after the other units, so every other UnitId is unchanged (the crowns are 23 and 24).
  - `src/game/skirmish.ts`: Low Guard Flags on each Pyramid and the Crown (`GUARDED`). No `moveCrown`.
- **Added beyond the list (for review):**
  - **Pyramids take no Flag** (were: Guard only). The crown's Guard Flag recruited its Pyramid, the nearest unassigned unit, and a Pyramid serving a Flag never produces: no seed spawned a single unit. Before, no Guard Flag the Pyramid could take ever existed in the demo (Skirmish's Guard Flags were on Pyramids, and a Flag never asks its anchor). Placing the crown farther away only delays it: any open slot on the crown's Flag takes the Pyramid, which is always unassigned. The alternative, a Pyramid that also produces while it serves, is a rule change.
  - **A placeholder Crown visual** (`ballMesh`, Hop) in `src/game/visuals.ts`. The Renderer throws on a type with no visual, so the browser demo needs one until 34.
  - **Catalogue T58.5** now leaves the Crown out, as T58.4 and T58.6 do: it never roams. T44.4's game-type runs leave it out too (it serves no Flag); its catalogue text names no types.
- **The demo now ends**, every seed by faction 2's win: seed 1 at Tick 2143, seed 2 at 2020, seed 3 at 2116 (`maxTicks` 3000). The ascension at Tick 900 still shows. Both crowns stay at full health until about Tick 2000. Faction 2 winning all three is unexplained. The armies are mirrored, but the Neutral units (x 49–55 about the axis at 51.5), Skirmish's Explore tie-break ((i, j) order) and UnitId order are not.
- **Tests:**
  - `test/fixtures/scene.ts`: with a crown type in the registry, a random scene gives every player faction exactly one crown, as the Level rule asks. A crown subject is faction 1's; the other crowns stand on random walkable Cells in place of the units drawn there; a faction with no Cell left is dropped and its units are Neutral. Other placements draw no crown type, and no crown gets a Flag assignment. Scenes of the fixture registry keep their distribution (a new draw shifts the random stream).
  - `game-registry.test.ts`: **T59.8** (no `moveIntent`, `leaveFlag`, `completeFlag`, `convertToNeutral`, `morph`, no Effects but the strike and the heal, `considerFlag` false for every Flag, the strike on a nearest foe within its own reach for its own damage, a self-heal exactly when hurt on a `REGEN_TICKS` Tick). T42.7 and T42.8 hold vacuously for the Crown: it makes no graded decision, and its Doctrine has no parameter. T42.7's `considerFlag` case is now vacuous for the Pyramid too. T56.1, T58.4–T58.6 and T44.4 are skipped for the Crown; their non-vacuity guards skip its cases a crown can't have. Fixed worlds for other types (the roam draws, the CHASE_RANGE corridor) use the registry without the Crown, so they need no crowns.
  - `flags.test.ts`: T44.4 runs over the game types but the Crown, on the registry without it. With it, the test's lone faction would win at Tick 1.
  - `demo.test.ts`: Skirmish places a Low Guard Flag on each crown, never sends `moveCrown`, and each crown is where it started at Tick 300.
  - `test/renderer-browser/sim-worker.test.ts` now starts the fixture sim Worker. Its Levels have no crowns: under the shipped Worker's game registry, two fail to load and the empty one ends at Tick 1, after which the Worker's next `step` throws (stopping there is ticket 35). The shipped Worker is still run by the Chromium demo test.
- **Mutations, each caught (8):** the Crown's `considerFlag` true, its strike as the Ball's, a `leaveFlag`, no strike at all, no heal, Skirmish without the crown's Guard Flag, a Skirmish `moveCrown`, and Pyramids taking Guard Flags again.
- **Review fixes:** the roster header now leaves the Crown out of "every unit" (chase, roam, Flags, desertion); the Crown's trait comment; T59.8's heal schedule; no Flag assignment for a crown in scenes; a test comment and a shadowed binding.
- **Full suite:** under parallel load a few property tests (5 s) and Chromium tests (15 s) time out, as ticket 32 recorded at HEAD; each passes alone.
- **Open:** a crown standing within `WAIT_RANGE` of its Pyramid stops production, since it is never recruited. The demo's crowns start 2 cells away and never move, and the probe saw the Pyramid that close only in seed 1 (239 Ticks, faction 2).
