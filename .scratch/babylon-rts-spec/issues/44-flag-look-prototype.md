# Flag look (prototype)

Type: prototype
Status: answered (look signed off 2026-12-06)

## Question

How does a Flag look on the map, and how do different Flags look different from each other? This follows [41](41-terrain-rendering-prototype.md): the terrain and the unit look ([27](27-fill-rendering-technique.md)) are settled first, and a Flag has to read against both.

The user asked for this on 2026-12-05. They gave no direction on the look yet.

## Inherited

- **What a Flag is** ([22](22-behavior-interface.md), [23](23-faction-ownership-model.md), CONTEXT.md): `{ id, factionId, kind, volume, anchor: Cell | UnitId }`. A Flag anchored to a unit moves with it and dies with it, or when that unit converts.
- **What can be shown:** an own Flag in the view carries its kind, its volume and a derived assigned count, but no quota ([30](30-sim-render-module-boundary.md), [37](37-faction-view-observer-view.md)). The quota is never visible, so "staffed vs wanted" can't be drawn.
- **Who sees it:** only the owning faction's Faction view and the Observer view ([37](37-faction-view-observer-view.md), [ADR 0011](../docs/adr/0011-players-receive-only-faction-view.md)). The Observer view shows every faction's Flags at once.
- **Colour:** a Flag is drawn in its Faction colour, with no tween ([24](24-faction-color-config.md)). Colour belongs to units and Flags only, and the terrain stays colourless ([41](41-terrain-rendering-prototype.md)). Neutral holds no Flags.
- **Kinds and volumes aren't fixed yet.** "Attack" and "defend" and "low / mid / high" are only examples, iterated after the first prototype ([22](22-behavior-interface.md), map.md). The look has to take new kinds without a redesign.
- **Terrain** ([41](41-terrain-rendering-prototype.md)): blocks may hide up to one cell behind them, the camera has 4 Facings, explored-but-not-visible cells are dimmed toward void, and unexplored cells are void.
- **Units** ([27](27-fill-rendering-technique.md)): faction-coloured fill under a see-through milky empty part, crisp shadows. A Flag must not be confused with a unit.

## Points to settle

- **Shape language:** how kinds differ (silhouette, symbol, pattern), so that an unknown future kind still fits.
- **Volume:** shown or not, and how (size, count of marks, intensity).
- **Assigned count:** shown on the map, in UI only, or not at all.
- **Anchor:** how a cell Flag and a unit Flag differ, and how a unit Flag sits on or follows its unit without hiding its fill.
- **Recruits:** whether the units serving a Flag are marked (lines, rings, nothing).
- **Readability:** a Flag behind a block, on a dimmed or unexplored cell (can one be placed there, and is it drawn over fog?), at every Facing and zoom level.
- **Observer view:** many factions' Flags on screen at once.
- **Life cycle:** how a new Flag appears, how one disappears (removed or killed), and the one-tick wait before the view confirms a placed Flag ([30](30-sim-render-module-boundary.md)).

## Prototype

Build on [prototypes/terrain.html](../prototypes/terrain.html): its terrain, fog and units, plus Flags with a few example kinds and volumes, both anchor types and two factions (Observer view).

## Out of Scope

- Placing and removing Flags (input UI, the cursor, and invalid placement feedback).
- Flag kinds, volumes and the `flagQuota` formula themselves ([22](22-behavior-interface.md)).
- Other faction-coloured UI such as the minimap and labels ([24](24-faction-color-config.md)).

## Decisions (grilling, user, 2026-12-05)

Prior art: Majesty's reward flags (Attack, Explore; Defend and Fear in Majesty 2), Dungeon Keeper's Call to Arms, KeeperRL banners. Fear was dropped: it recruits nobody.

**Model** (amends [22](22-behavior-interface.md), see its "Amended by 44"; tests T44.1–T44.3 in [33](33-testing-strategy-scope.md))
- Kinds: **Attack, Guard, Persuade, Explore**. Every kind recruits. _(Patrol was a fifth kind until 2026-12-06, when it was merged into Guard: see the Answer.)_
- Units serving any Flag get as close as they can, then roam around it: see the Answer.
- Persuade: units win over Neutral units. It needs the deferred neutral → faction mechanism.
- Only Guard may anchor to a unit (own only). The other kinds are Cell-only.
- One Flag per anchor per faction. Placing again is remove + place.
- **Flag completion:** an assigned unit may end its Flag (`completeFlag`). Explore completes on arrival or when unreachable. The engine stays blind to kinds.
- The Observer view keeps every faction's Flags. Two factions on one Cell simply overlap.

**Look**
- A faint small circle on the cell's ground, with a larger **kind symbol** hovering above it. The symbol is a solid 3D shape in Faction colour and spins clockwise around the vertical axis, so every Facing sees the same thing. _(The symbol now sits flat on a spinning coin: see the Answer.)_
- Symbols (first pick): Attack = sword, Guard = shield, Patrol = lantern, Persuade = open hand, Explore = spyglass. Thin parts are kept chunky. Reopened below, with more options. _(Final symbols in the Answer.)_
- Volume is not drawn: low/mid/high are placeholders for a later gradient design.
- A Guard on a unit hovers a fixed gap above the unit's top and follows it, with no circle. The missing circle is what marks a unit anchor. _(Changed: it hovers at the same height above the floor as a cell Flag, see the Answer.)_
- Fog: a Flag is never dimmed (it's current input, not memory). On a dimmed cell the circle sits on the remembered top. On a void cell there is no circle, and the symbol sits at a fixed default height.
- The symbol's underside hovers above block height (1.0), so a block in front never hides it fully. The circle may be hidden. No x-ray. Re-check when height tiers come.
- Disappearing: one fade-out for every cause (removed, replaced, killed, completed). The view carries no end reason.

**Open, decided in the prototype by toggles** ([prototypes/flags.html](../prototypes/flags.html)). _All settled in the Answer below._
- Assigned count above the symbol: a number facing the camera, a number spinning with the symbol (double-sided, never mirrored), or orbiting dots (one per unit).
- Marks on assigned units: none, a small pip showing the kind, or a tiny point that is the same for every kind.
- Appearing: a ghost at once from the sent input (translucent and still, turning solid when the view confirms it and fading if the input is dropped), or nothing until the view confirms it.
- Zoom: world size, or a minimum on-screen size.
- Symbol per kind (user, 2026-12-05): Guard = heater shield (bent) or round shield (domed); Patrol = lantern, torch, boots or watchtower; Persuade = open hand or heart; Explore = spyglass, compass or rolled map. Attack stays the sword, now with a rounded grip and crossguard.
- Symbol opacity, and fuzziness (a soft halo in Faction colour around the symbol).

## Answer (prototype sign-off, user, 2026-12-06)

Prototype: [prototypes/flag2.html](../prototypes/flag2.html), a copy of [flags.html](../prototypes/flags.html) with the chosen look fixed and the tuned values as defaults. flags.html keeps every option that was tried.

**Kinds and behaviour** (amends [22](22-behavior-interface.md), see its "Amended by 44")
- **Patrol is merged into Guard.** The kinds are **Attack, Guard, Persuade, Explore**. Guard may anchor to a Cell or to an own unit.
- **One rule for every kind: get close, then roam.** A unit serving a Flag moves as close to its anchor as it can. Once it arrives or gives up (`moveOutcome` Unreachable), it roams: it keeps picking its own spots within `FLAG_ROAM_RANGE` = 4 cells of the anchor, never a fixed spot. On a unit anchor the range moves with the unit. A unit that gives up farther away heads for spots within the range.
- **Explore** still completes on arrival or Unreachable ([22](22-behavior-interface.md), Flag completion), so its units never get to roam. This is the completion rule, not a roaming exception.
- This is the Flag part of every Behaviour. The engine stays blind to kinds.

**Look**
- **Parts:** a thin ring on the ground (Cell anchors on a known cell only), a light beam rising from the ground, and above it a **hexagon coin** that spins clockwise around the vertical axis and carries the kind symbol.
- **Coin:** a solid hexagon frame, pointy at the top, with its own opacity. A straight hole the size of the indentation runs through the full thickness. One see-through **pane** closes the hole, as thick as the coin minus twice the indentation depth. The flat symbol sits on both faces of the pane, so it reads from either side. The pane and the symbol share one opacity. The frame, the pane and the symbol each have their own brightness (× Faction colour).
- **Symbols** are flat cut-outs. Inner detail is cut through the shape (the pane shows through), never raised, because flat relief doesn't read from the front. They are drawn to one shared size box, and the sword is allowed 10 % taller. Attack = **sword with a flat handle** (point down), Guard = **heater shield with a rim**, Persuade = **speech bubble**, Explore = **eye**.
- **Light beam:** in Faction colour, fading out at the top and softly toward its sides, with a curved base so it reads as a column. It casts a soft light on the terrain around it.
- **Height:** the coin's underside hovers 2.5 above the floor. A Flag on a unit hovers at the **same height above the floor** whatever the unit's height, follows the unit and has no ring.
- **Not drawn:** the assigned count, marks on assigned units, symbol shadows, the volume. There is no flat far-zoom icon and no pulse when a Flag appears.
- **Appearing:** a ghost at once from the sent input (translucent), turning solid when the view confirms it and fading out if the input is dropped.
- **Fades:** fading in is the fade-out reversed. A Flag grows from 40 % to full size while fading in, and shrinks to 40 % while fading out, for every cause. Both take the same time. Each fade starts from the size and opacity shown at that moment, so nothing jumps.
- **Zoom:** world size (no minimum on-screen size).

**Tuned values** (the user, in the prototype, 2026-12-06):

| Value | Chosen |
|---|---|
| Spin | 98 °/s |
| Symbol box (world size) | 0.62 |
| Coin underside above the floor | 2.5 |
| Coin thickness (symbol box = 1) | 0.3 |
| Symbol size on the coin (share of its width) | 0.5 |
| Indentation size (share of the coin) | 0.85 |
| Indentation depth (symbol box = 1) | 0.125 |
| Frame opacity | 0.6 |
| Symbol and pane opacity | 0.62 |
| Brightness: frame / pane / symbol | 0.8 / 0.25 / 0.8 |
| Halo fuzziness | 0.31 |
| Ground ring radius / opacity | 0.2 / 0.4 |
| Light beam opacity / colour (1 = Faction colour) | 0.4 / 1 |
| Light beam height / top fade length (cells) | 2.7 / 2 |
| Light beam width (cells) / side fade | 0.08 / 0.47 |
| Light cast on the terrain | 0.4 |
| Ghost opacity | 0.34 |
| Fade in and out | 350 ms |
| `FLAG_ROAM_RANGE` | 4 cells |

**Prototype stand-ins, not decisions:** units move in straight lines with a side-step, and "gives up" means blocked for 25 ticks. The real engine uses pathfinding and `moveOutcome` Unreachable ([34](34-pathfinding.md)). Flag lights are capped at 32 in one data texture.

**Tests:** T44.4 in [33](33-testing-strategy-scope.md).

## Amended by 56

[56](56-engage-visible-enemies.md): "get close, then roam" applies only while no enemy is engaged. Every player unit first heads for the nearest visible non-Neutral unit within `CHASE_RANGE` (10 cells) of itself, whatever the Flag's kind, and keeps its assignment. `serveFlag` brings it back once the foe dies, leaves sight or leaves the range.

## Amended by 58

[58](58-roam-when-idle.md): the roam is now a **Roam**. Of two random Cells within `FLAG_ROAM_RANGE` of the anchor, the unit takes the one closer to it, at `ROAM_SPEED` (`useMaxSpeed: false`). It pauses at random between roams, about 1.5 s on average, and a roaming unit that stands still (stuck or not) soon picks another Cell. Units serving no Flag Roam the same way, centred on themselves.
