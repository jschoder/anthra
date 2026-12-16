# 33 — The Crown in the starter roster, the demo Level and Skirmish

**What to build:** Map decision 59 as game content:
- the Crown UnitType;
- one crown per player faction in the demo Level;
- Skirmish guards its crown and never moves it.

Still provisional, like the rest of the roster.

**Blocked by:** [32](32-crown-simcore.md)

**Status:** ready-for-agent

Reference: Map decision [59](../../babylon-rts-spec/issues/59-crown-prototype.md), its Answers. The prototype is [crown.html](../../babylon-rts-spec/prototypes/crown.html), and it opens on the chosen values. It amends ticket [26](26-starter-roster-demo.md) (the roster and the demo) and [29](29-engage-visible-enemies.md) (every player unit chases).

- [ ] `UnitTypeId.Crown = 'Crown'`.
- [ ] **The Crown UnitType** in `src/game/roster.ts`, with `crown: true`:

  | Field | Value |
  |---|---|
  | collisionRadius | 400 (0.4 cells) |
  | weight | 25: speeds up at 10 sub-units/Tick² (1 cell/s²), brakes at 20. `alignOk(400, 25)` holds |
  | maxSpeed | 30 sub-units/Tick (0.3 cells/s), slower than every type, just above `ROAM_SPEED` |
  | maxHealth | 300, with no Tech change |
  | sight | 5 (decision 1) |
  | strike | damage 1, reach 1500 |

- [ ] **Its Behaviour:**
  - It strikes the nearest visible non-Neutral enemy in reach every Tick, as `STRIKE` does for the other types.
  - It heals like every player unit, every `REGEN_TICKS`.
  - Nothing else: no `moveIntent`, no Flag handling, no desertion, no morph, no Effects but the strike and the heal. `considerFlag` returns `false`, though 32 never calls it.
- [ ] **The demo Level** (`levels/demo.json`): one crown per player faction, on a free spot beside its starting Pyramid.
- [ ] **Skirmish:**
  - It puts a Low Guard Flag on its crown, as on each Pyramid.
  - It never sends a `moveCrown`.
  - Docstring updated.
- [ ] Doc comments: the roster header (the Crown, and that it never chases, roams or serves).
- [ ] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)):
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
