# 34 — Renderer: the Crown's look and Float

**What to build:** the Crown's UnitTypeVisual from Map decision 59:
- a round, hollow, seven-point crown;
- a third Motion, **Float**: it hovers, turns slowly about its own axis whatever its Heading, and leans a little into its motion.

Fill, shell, Slosh and Corpse are the same as every unit's.

**Blocked by:** [33](33-crown-starter-roster.md) (the `UnitTypeId`)

**Status:** ready-for-agent

Reference:
- Map decision [59](../../babylon-rts-spec/issues/59-crown-prototype.md), its first Answer.
- The prototype is [crown.html](../../babylon-rts-spec/prototypes/crown.html), look A: Round. It opens on the chosen values, which are also preset "0 Picked".
- CONTEXT: **Float**, **UnitTypeVisual**.
- It amends [39](../../babylon-rts-spec/issues/39-unit-motion-visual-hop-roll.md) (a third motion) and ADR 0004's note on `motion`.

- [ ] **`Motion.Float`** in `src/renderer/unitVisual.ts`.
- [ ] **The crown mesh** in `src/game/visuals.ts`. Port the prototype's `crownShape(g, S, true)` and `ring` with these values (in units of the top's radius):

  | Value | Chosen |
  |---|---|
  | points | 7 |
  | wall thickness | 0.2 |
  | base width | 0.85 |
  | notch height | 0.45 |
  | point height | 0.9 |
  | band | none |

  - Segments: 2 per half-wave, so 28 around the ring.
  - Outer and inner sides take each column's smooth normal; the top and bottom rims are flat.
  - It is scaled to the radius-1 footprint with its base at Y = 0 (T29.1).
- [ ] **Float** where units are posed today (`motion.ts`, `drawnUnit.ts`):
  - Height: `FLOAT_HOVER` above the unit's Position, 0.1 cells, at rest and moving. No hop phase.
  - Turn: a phase from the UnitId, plus one full turn per `FLOAT_TURN_MS` (30 000) of sim time. It ignores Heading.
  - Lean: `FLOAT_LEAN` (3°) × speed / MaxSpeed, toward the interpolated motion.
  - Slosh: as every unit's. The prototype rotates the world-frame tilt into the turned mesh frame.
- [ ] **Corpse:** a Float unit's Corpse starts rising from its hover height, as a mid-hop unit's does from its hop height (T59.11).
- [ ] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): **T59.10, T59.11**, and still T27.1–T27.6, T29.1, T39.1–T39.8 and T55.1–T55.5.

## Implementation notes

- **Prototype sources:**
  - `crownShape` and `ring`: the geometry, with walls of thickness `thick` and smooth normals `no` for the round look.
  - The frame loop's `if (crown)` branch: the turn, the lean (`bank × velocity / MaxSpeed`) and the Slosh rotated into the turned frame.
  - Bob and wobble are 0 in the picked values, so leave them out.
- **The fill reads right on a hollow crown.** The shader's back faces inside the wall show the fill's top surface, as for every closed unit. The prototype ran on the ported unit shader unchanged.
- **The turn depends on time and UnitId only**, never on Heading or speed. The same UnitId gives the same picture in a replay, as with Corpses.
- **Lean direction:** toward the motion, so the top leads. The prototype adds the lean to the turn as a Rodrigues rotation in `writeMatrix`.
- ADR 0004's `## Amended` lists `motion: Hop | Roll` from [39]. Add one line: [59] adds Float.
