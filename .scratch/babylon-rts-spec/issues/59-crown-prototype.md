# The Crown (prototype)

Type: prototype
Status: resolved 2026-12-16 (see the three Answers)

## Question

User, 2026-12-16: "Let us add one more unit: The crown. It is the only figure that can be directly controlled by the player and doesn't follow any flags. It is represented a floating crown, that slowly returns around its axis. Each player has exactly one crown. When it gets destroyed the player has lost the game."

The user asked for one prototype that covers both the look and the control. It can't settle the rules, which break settled decisions (see Conflicts). Those need grilling.

## Conflicts

- [ADR 0010](../docs/adr/0010-indirect-control-doctrine-flags.md) and CONTEXT **Player**: players never command individual units. The crown is the first exception. [56](56-engage-visible-enemies.md) sent directly controlled types to their own issue, and this is that issue.
- ADR 0010's AI reasons ([36](36-indirect-control-ai-benefits.md)), "no superhuman micro": an AI could steer the crown every Tick.
- CONTEXT **Player input**: there are three kinds, and the crown adds a fourth.
- CONTEXT **Match** ("It has no end of its own") and the map's Out of scope (win/lose/draw): losing the crown ends the game for that player.
- CONTEXT **UnitTypeVisual**: a type either Hops or Rolls. Floating is a third motion, and its turn ignores Heading.
- "Exactly one per player": no Spawn, Morph ([35](35-morph-runtime-spawn.md)) or Conversion ([52](52-neutral-to-faction-conversion.md)) may make or remove a crown.

## Prototype

[prototypes/crown.html](../prototypes/crown.html). Switch the look with the bottom bar, the ← → keys or the hash (`#round`, `#faceted`). Switch the control in the panel, with the keys 1 2 3 or a hash suffix (`:click`, `:steer`, `:keys`). It uses the unit shader from `src/renderer/units.ts`, Hop and Slosh from `motion.ts`, and the Corpse from [55](55-death-visual-ascend-prototype.md).

How the look got here (user, 2026-12-16):
- Round 1 had four looks: circlet, solid crown, floating points, imperial. The circlet's hollow shape came closest.
- Round 2 built the user's three side-view sketches (a zigzag-topped body over a separate band) from the fewest points. The user picked sketch 2's five points and dropped the rest.
- Round 3: thick walls, the number of points on a slider, and a round variant.
- Round 4: the user picked Round and tuned it (see Answer). It is the page's default, and the "Picked" preset.

Both looks are one hollow crown: a band, a gap, then a thick wall whose top runs from a point down to a notch and up to the next point. The wall flares from the base width up to radius 1. Each look keeps its own slider values: points, wall thickness, base width, notch and point height, band and gap.

| Look | The wall | Points, triangles (5 points) |
|---|---|---|
| A Round | a circle in segments, smooth sides like the ball. The top still runs straight from point to notch | 240, 480 |
| B Faceted | a flat wall between two points, the notch mid-wall. Flat faces, like the other units | 60, 120 |

An odd number of points shows every point from every side.

A Preset dropdown holds 25 shape presets, each with the feeling it aims for (Royal, Tyrant, Toy king, … Star). Choosing one switches to its look. Export copies the shown crown's look, shape and float values as one line of JSON, for the Answer here.

Every look hovers, bobs, turns, wobbles and leans into its motion, each on a slider, and the defaults are the picked values. A radius of 0.4 cells and MaxHealth 300 are placeholders. The fill, Slosh and Corpse are the same as every unit's.

| Control | Input | Engine fit |
|---|---|---|
| 1 Select, right-click (picked) | left-click the crown to select it, right-click a Cell to send it, left-click elsewhere to deselect | selection is UI only. The right-click is a Player input that sets the crown's MoveIntent. Pathing, arrival and Unreachable stay as they are |
| 2 Hold to steer | hold the left button, and the crown heads for the cursor | a direction input every Tick, outside MoveIntent and Pathing |
| 3 WASD drives | screen directions, and the camera follows | as 2, and it takes WASD from camera panning |

The scene has your crown with 10 units, a hostile faction with its own crown and 10 units, and 6 Neutral units. Neither crown moves on its own, but each strikes and heals like any unit. A toggle puts a Guard Flag on your crown, so your units stay within 4 cells of it. A fallen crown shows Defeat or Victory: its player's Flags go, the other crown is the last standing and ends the Match. "Keep watching" runs on past the end, to show the fallen player's units staying loyal.

## Points to settle

From the prototype:
- ~~Faceted or round, and the shape values.~~ Settled, see Answer.
- ~~The hover, bob, turn, wobble and lean values, the size, the ground ring.~~ Settled.
- ~~Which control scheme.~~ Settled: select, then right-click.

By grilling, all settled (see the third Answer): ADR 0010, losing, Behaviour, visibility, floating, exactly one. The last two crowns falling in the same Tick: a draw.

Special cases the crown adds as decided:
1. A Player input that commands one unit (the right-click move).
2. Selection, which the game had none of. It is UI only and never reaches SimCore.
3. A Behaviour that strikes and heals but never sets a MoveIntent: the crown's comes only from its Player.
4. An end condition tied to one unit: the player loses all control and their Flags, the last crown standing ends the Match, and the last crowns falling in one Tick draw.
5. A third motion (Float), whose turn ignores Heading.
6. A type that Spawn, Morph, Conversion and Recruitment must all skip.

## Answer (user, 2026-12-16): look and movement

**Round**, with these values (shape in units of the top's radius):

| Value | Chosen |
|---|---|
| Points | 7 |
| Wall thickness | 0.2 |
| Base width | 0.85 of the top's |
| Notch height | 0.45 |
| Point height | 0.9 |
| Band, gap | none |
| Hover | 0.1 cells |
| Bob | none (its period is moot) |
| Turn | 30 s per turn |
| Wobble | none |
| Lean into motion | 3° at full speed |
| MaxSpeed | 0.3 cells/s |
| Acceleration | 1 cell/s² |

- **Notch 0.45.** The user first gave 0.9, equal to the point height. That leaves no points, a plain flared ring. Asked, the user picked 0.45: the points are half the wall's height.
- **MaxSpeed 0.3**, slower than every starter type (the pyramid is slowest at 0.4) and just above `ROAM_SPEED` (0.25). The user: too slow to run away from danger, so it must be protected.
- The faceted look, the 25 shape presets and Export stay in the prototype.

## Answer (user, 2026-12-16): size, control and losing

- **Size:** collision radius 0.4 cells. **MaxHealth:** 300.
- **Selection:** the crown can be selected. A left-click on it selects it, and a left-click anywhere else deselects it. Its ground ring (the faction colour, 1.3 × its radius) shows only while it is selected.
- **Control:** a right-click on a Cell sends the selected crown there, as Click a cell did: it paths there at full speed and stops in that Cell. A right-click with nothing selected does nothing. Hold to steer and WASD stay in the prototype as the variants not picked.
- **No Behaviour:** the player controls the crown directly. Without a command it stays where it is and never roams. The prototype's hostile crown now stays put too, since no AI player gives it commands.
- **Losing:** when a player's crown falls, that player has lost the game. Their units stay loyal to the faction and fight on. The user: this will change later.
- The rule questions under Points to settle went to grilling: see the third Answer.

## Answer (user, 2026-12-16): the rules

- **ADR 0010, "no superhuman micro":** an AI player may send its crown every Tick. The user: no problem, since the crown is slow and weak. The crown is the one exception to indirect control. The user wants to keep the principle, and asked for a command only every n Ticks. Shown that such a cooldown costs 3 special cases, as ticket [43](43-doctrine-change-rate.md) counted for a Doctrine cooldown, the user chose to keep the principle by argument instead: strikes hit whatever is in reach with nothing to dodge, the crown is slower than every unit, and it needs 2 Ticks to stop and 5 to reverse (weight 25: it speeds up at 1 cell/s² and brakes at 2). No cooldown. Revisit if AI crown micro turns out to decide matches.
- **A fallen player loses all control:** no Player input any more, and every Flag of theirs is removed at once. Their units stay loyal (see the second Answer). A Guard Flag may anchor on the crown like on any own unit, and dies with it, as today.
- **Strike:** very small. 1 damage a Tick (half the Ball's, the smallest whole number), reach 1.5 cells (the Ball's). It strikes the nearest enemy in reach like any unit, but never moves to do so.
- **Healing:** like every player unit, 1 Health every 10 Ticks.
- **Visibility:** an ordinary unit. Fog hides it as any other. Its own Sight range is a game number, like every type's.
- **Floating** is only the look. For collision and Blocking cells it stands on the ground like any unit.
- **Exactly one:** every Level places one per player faction. Neutral has no crown. No Spawn, Morph, Conversion or Recruitment makes, changes or takes a crown.
- **End of the Match:** when only one player's crown is left, that player wins and the Match ends. If the last crowns fall in the same Tick, it is a draw.

The prototype shows the strike, the healing, the Flags going and the end.

**Amends:** [ADR 0010](../docs/adr/0010-indirect-control-doctrine-flags.md) (Amended by 59), [19](19-movement-model.md) (a Crown's MoveIntent comes from its Player), [39](39-unit-motion-visual-hop-roll.md) (Float, a third motion), [56](56-engage-visible-enemies.md) (directly controlled types), [58](58-roam-when-idle.md) (the Crown never roams), and the map's Out of scope (win/lose). CONTEXT: **Crown**, **Float** and **Selection** new. **Match**, **Player**, **Player input**, **MoveIntent**, **Roam**, **Flag** and **UnitTypeVisual** updated.

Engine tickets: [32](../../babylon-rts-engine/issues/32-crown-simcore.md) (SimCore and `run`), [33](../../babylon-rts-engine/issues/33-crown-starter-roster.md) (the roster, the demo Level, Skirmish), [34](../../babylon-rts-engine/issues/34-renderer-crown-float.md) (the look and Float), [35](../../babylon-rts-engine/issues/35-browser-crown-control-end.md) (playing a faction in the browser, Selection, the end screen).

## Testing Decisions

Tests T59.1–T59.13 in [33](33-testing-strategy-scope.md#catalogue). T56.1, T58.4 and T58.6 now leave the Crown out.
