# Babylon.js RTS Engine

A 3D real-time-strategy game engine (Babylon.js + TypeScript), split into a Babylon-independent SimCore and a Renderer layer. This glossary covers spatial and unit vocabulary shared across SimCore and the Renderer.

## Language

**Tick**:
One fixed, numbered step of the sim, always the same span of game time. Everything in the sim happens on ticks. The Renderer only draws between them, and each `Faction view` belongs to one tick.
_Avoid_: frame (that's the Renderer), step, turn

**Match**:
One game on one level, played by a fixed set of `Faction`s with one set of `UnitType`s, from one seed, and advanced `Tick` by `Tick`. It ends when at most one `Player`'s `Crown` is left: that Player wins. If the last Crowns die in the same Tick, it is a draw. Whoever runs it may still stop it sooner.
_Avoid_: game, episode, session

**Level**:
What a `Match` is played on, written before any `Player` is bound: its `Grid`, how many player `Faction`s it is made for, the `Unit`s each faction starts with, and optionally each faction's starting `Tech state` and `Doctrine`, `Neutral` included. A starting unit's `Trait`s are always rolled.
_Avoid_: map, scenario, mission

**Match config**:
What a `Match` starts from: the level, the seed, and each `Faction`'s `Player` and settings. The same config serves a browser match and a headless run.
_Avoid_: settings, scenario, setup

**Replay**:
The record that reproduces a `Match` exactly: its seed, `Match config` and level, every applied `Player input` stamped with its `Tick`, and checkpoints that show where a re-run diverges. It is only valid for the build that made it.
_Avoid_: recording, log, save game

**Batch**:
Many `Match`es from one `Match config`, each with its own seed from a consecutive range and run independently of the others, to produce training data. It starts no new match after the first failure.
_Avoid_: job, sweep, episode set

**Recorder**:
Code that watches every AI `Player`'s decisions, live or during a `Replay`, and writes them out as training logs in its own format. It sees what the Player saw and returned, and can't change the `Match`.
_Avoid_: logger, tracer, hook (unqualified)

**Player input**:
One change a `Player` asks for: a `Doctrine` change, placing or removing a `Flag`, a `Tech state` decision, or sending its `Crown` to a `Cell`. It takes effect at the start of the next `Tick`, and a replay records it with that tick. A Player whose Crown has died gives none.
_Avoid_: command, order, action (unqualified)

**Selection**:
The own `Unit` a human `Player`'s UI has picked. Only a `Crown` can be selected. A left-click on it selects it and shows its ground ring, and a left-click anywhere else clears it. A right-click on a `Cell` then sends the selected Crown there, as a `Player input`. It is UI only: it never reaches SimCore, and an AI player has none.
_Avoid_: focus, pick

**UnitType**:
The SimCore-side shared, immutable config every unit of one type carries: `{ id, collisionRadius, weight, maxSpeed(unit, faction), sightRange(unit, faction), behavior, maxHealth(faction), initialState(), traitRanges }`, with a marked extension point. Code-defined (a TypeScript registry entry, not JSON), so it can hold a Behaviour instance and functions directly. Its constants are authoritative — a `Unit` never overrides them. Carries zero Babylon dependency — appearance lives in the paired `UnitTypeVisual`. Distinct from a `Unit`, which is one placed instance of a `UnitType` and holds all the mutable per-instance state.
_Avoid_: unit class, unit template, unit definition (unqualified — use "UnitType" for the SimCore config record)

**UnitTypeVisual**:
The Renderer-side appearance of a unit type: one mesh, built from geometric shapes, paired to a `UnitType` by shared `UnitTypeId`. Its footprint always stays inside the unit's `CollisionRadius` circle, and all of it shows the fill level (`Health` / `MaxHealth`). It also states whether the type moves with a `Hop`, a `Roll` or a `Float`. It depends only on `Observable field`s, so a unit looks the same to every viewer. Holds everything Babylon-touching, so it is absent from headless runs; it is not itself part of the sim.
_Avoid_: mesh config, unit skin (unqualified — use "UnitTypeVisual")

**UnitTypeId**:
The name of a unit type within one registry, a string-valued TypeScript enum (e.g. `Tank = 'tank'`). The game's registry and a test registry each have their own enum. Within the game, it is the key shared by the `UnitType` and `UnitTypeVisual` registries. Every `Unit` carries it, and only a `Morph` changes it. It is the one unit-type field that crosses into placement JSON. A level naming an id that the match's registry lacks is a load-time error.
_Avoid_: unit type name, unit key, type string (unqualified — use "UnitTypeId")

**CollisionRadius**:
A `UnitType`'s fixed circular footprint radius in sub-units, from 1 to 450, so a unit is at most 90% of a cell wide. Every `Unit` of that type is a solid circle of this radius centred on its `Position`, and it blocks every other unit regardless of faction. Touching is allowed, overlap is not.
_Avoid_: size, footprint, hitbox (unqualified — use "CollisionRadius")

**Unit**:
One placed instance of a `UnitType`, held as plain data: common fields (`UnitId`, `UnitTypeId`, faction, `Position`, `Health`, `Heading`, the movement fields `MoveIntent`, `MoveOutcome`, speed and `Path`, its `Flag assignment` and its `Trait`s) plus its type's `UnitState`. The sole home of per-unit mutable state.
_Avoid_: entity, actor, unit instance (use "Unit")

**UnitId**:
A `Unit`'s identity within one match, assigned at `Spawn`, kept through a `Morph` or `Conversion`, and never reused, even after death. Also fixes the deterministic order units are processed in.
_Avoid_: handle, unit index

**UnitState**:
The per-type mutable record on a `Unit` (e.g. a tank's ammo), whose shape is declared by its `UnitType`. Holds everything the shared stateless behaviour needs to remember about that unit. A field name means the same thing, on the same scale, in every type's `UnitState`, because a `Morph` copies shared fields over.
_Avoid_: attributes, attrs, behaviour state (unqualified — use "UnitState")

**Trait**:
One integer from 0 to 1000 describing a `Unit`'s nature (e.g. courage). Every unit has every trait of one shared catalogue, and its `UnitType` sets the range each trait is rolled in. Rolls cluster around the middle of that range, so two units of one type differ, and extremes are rare. It never changes during the unit's life: anything that builds up or drains, such as hunger or frustration, is ordinary `UnitState`, and `Tech state`, `Doctrine` and `Flag`s adjust decisions, never the trait itself. A unit's traits are rolled at `Spawn` or handed over by its spawner, and a `Morph` keeps them as they are, even outside the new type's ranges, which only govern rolling. They are not `Observable field`s: only the unit's own `Faction` knows them. Raising a trait pushes a unit's decisions the same way in every type, or not at all. Its `Behaviour` combines them with `Doctrine` and its situation into graded decisions such as its `PathStyle`.
_Avoid_: attribute, stat, ability score, personality, temperament

**Health**:
A `Unit`'s absolute, stored durability value; never above its `MaxHealth`, and the unit dies at `0`. The only "how much is left" concept — there is no separate energy.
_Avoid_: HP, energy, EnergyLevel, hitpoints

**MaxHealth**:
The upper bound of a `Unit`'s `Health`, supplied by its `UnitType` as a function of the owning faction (its tech state), so it varies per type and per faction. It is an `Observable field`, so other factions can see it without seeing the owner's tech state. The Renderer's **fill level** is `Health / MaxHealth`.
_Avoid_: health cap, base health

**Fill level**:
How much of a `Unit`'s mesh shows its `Faction colour`: `Health / MaxHealth`. The colour rises from the mesh's base to that fraction of the mesh's height. Everything above is a see-through milky white, the same for every faction. It is measured by height, not volume, so two units at the same fill level have their boundary at the same relative height whatever their shape. While the unit moves, the line tilts (`Slosh`) but still crosses the mesh's centre at that fraction. It is cosmetic and never part of the sim.
_Avoid_: fill percentage, energy level, health bar

**Slosh**:
The tilt of a unit's fill line as the unit speeds up, brakes, turns or lands from a `Hop`. It settles when the unit is still, and it never shows at full or empty fill. It is cosmetic and never part of the sim.
_Avoid_: wobble, wave

**Hop**:
The repeated jump of a moving unit whose type hops. Lighter types hop higher, up to a fifth of a cell, and every hop covers the same distance, so faster units hop more often. A unit at rest stands on the ground. It is cosmetic and never part of the sim.
_Avoid_: bounce, jump, bob

**Roll**:
How a type that doesn't `Hop` moves: it slides upright along the ground, and only its `Slosh` shows the motion. By convention, ball-shaped types roll.
_Avoid_: spin, glide

**Float**:
How a `Crown` shows, at rest or moving: it hovers a tenth of a cell above the ground, turns about its own axis once every 30 s whatever its `Heading`, and leans a little into its motion. It is cosmetic and never part of the sim: for collision the Crown stands on the ground.
_Avoid_: hover, fly, levitate

**Corpse**:
What the Renderer draws of a `Unit` after its death: its fill empties at once, it waits, then it rises, stretches and dissolves into the air above where the unit died ([55](issues/55-death-visual-ascend-prototype.md)). It exists only for units the viewer saw both alive and dying, has no body in the sim, blocks nothing and is seen by no unit. It's cosmetic, and absent from headless runs.
_Avoid_: dead unit, ghost, body, wreck

**Heading**:
The direction a `Unit` points on the ground plane, as a binary angle (4096 steps per full turn), `0` pointing along +X and increasing toward +Z. Sim-relevant — unlike the camera's `Facing`.
_Avoid_: orientation, rotation, facing (that's the camera), angle (unqualified)

**MoveIntent**:
A `Unit`'s wish to go somewhere: a target `Cell` plus a `PathStyle`, or nothing. It can optionally carry a fit radius, which delays arrival until a circle of that radius at the unit's position clears every `Blocking cell`. It can also say not to use `MaxSpeed`: then the unit moves at `ROAM_SPEED`, one slow speed for every type, or at its `MaxSpeed` if that is lower. Only the unit's Behaviour sets it, except a `Crown`'s, which only its `Player` sets. The engine carries it out and may fail to (see `MoveOutcome`).
_Avoid_: move order, move command, destination (unqualified)

**Roam**:
What a `Unit` does when it has nothing else to do: a slow move to a random `Cell` near a centre, with short pauses between moves. The centre is its `Flag`'s anchor, or the unit itself when it serves none. Of two random Cells within 4 cells of the centre, it takes the one closer to it, so a unit serving a Flag stays near it. A roaming unit that stands still, stuck or not, soon picks another Cell, so no unit stands still for long. Every unit except a `Crown` roams, `Neutral` ones included. A chase, the way to a Flag's anchor and a morph fit are not roams, and run at full speed.
_Avoid_: wander, stroll, idle walk, patrol

**PathStyle**:
How a `MoveIntent` weighs the route: how much it avoids fog, `Danger radius`es and `Crowding`, each as a graded number rather than a named mood. The unit's `Behaviour` works it out per intent from several factors, so a more scared unit avoids fog more.
_Avoid_: temperament, mood, path mode, scared/cautious/bold (as fixed categories)

**Danger radius**:
How far from a visible hostile unit a route counts as dangerous for a moving `Unit`. For now it equals the moving unit's own `Sight range`. Later it may come from the hostiles' weapon ranges. `Neutral` units are never a danger.
_Avoid_: threat range, aggro radius

**Crowding**:
How many units, own or other, a route passes close by. A `PathStyle` can make a slightly longer route through fewer units win.
_Avoid_: congestion, traffic, density

**Pathing**:
The `Tick` phase, just before movement, where the engine plans a `Path` for every unit that needs one: after a new `MoveIntent`, when stuck, or when its faction's `Terrain memory` changed near its route.
_Avoid_: path request, routing step

**Behaviour**:
A `UnitType`'s shared, stateless decision logic. Each tick it looks at one `Unit` and the world as its faction sees it at the start of the tick, and says what that unit wants: a new `UnitState`, a `MoveIntent`, whether to leave its `Flag`, and any `Effect`s. It never changes anything directly. It also decides whether the unit answers a `Flag`'s recruitment.
_Avoid_: AI, controller, script (unqualified — "AI" means the AI player)

**Effect**:
A request a `Behaviour` emits to change something beyond its own unit, such as damage, a `Spawn` or a faction change. The engine resolves all Effects together in a fixed order after every Behaviour has run.
_Avoid_: action, event, command

**Morph**:
A `Unit` turning itself into another `UnitType` in place. It keeps its `UnitId`, faction, `Position`, `Flag assignment` and `Trait`s. Its new `UnitState` is the new type's starting state with every field that both types' states share copied over; the new `Behaviour` brings copied values within its own limits. It happens only when the new footprint fits; otherwise nothing changes and the unit may try again. Only the unit's own `Behaviour` asks for it, also when `Tech state` demands it.
_Avoid_: evolve, upgrade, transform, respawn

**Spawn**:
A new `Unit` entering a running match, with a fresh `UnitId`, full `Health`, its type's starting `UnitState`, and the `Trait`s its spawner hands over, or else freshly rolled ones. A spawn by another unit is an `Effect` placed at an exact `Position`. It happens only if the unit fits there; otherwise nothing happens.
_Avoid_: production, create, instantiate (unqualified)

**Faction**:
One side in a match. It owns `Unit`s and holds its own `Doctrine`, `Flag`s, tech state and fog. The sim knows only factions, never who drives them.
_Avoid_: player, team, side (unqualified — use "Faction")

**Player**:
Whoever drives exactly one `Faction` from outside the sim. A player has four inputs: `Doctrine`, `Flag`s, `Tech state` decisions and moving its `Crown`. The Crown is the one unit they command, and they never command any other. When its Crown dies, the player has lost and has no inputs any more. A human player and an AI player are equivalent.
_Avoid_: faction (for the driver), controller, user

**Crown**:
The one `Unit` per player `Faction` that its `Player` moves directly. Every `Level` places exactly one per player faction, and `Neutral` has none. No `Spawn`, `Morph`, `Conversion` or `Recruitment` makes, changes or takes one. It moves only when its Player sends it to a `Cell`, and otherwise stays where it is. Its `Behaviour` sets no `MoveIntent`, but strikes and heals like any unit's. Fog, collision and `Blocking cell`s treat it as any unit: it `Float`s only in its look. When it dies, its Player has lost: their `Flag`s are removed at once, and their units stay loyal and fight on. The last Player with a Crown wins the `Match`.
_Avoid_: king, leader, hero, commander

**Tech state**:
A `Faction`'s current research choices. The `Player` decides them directly, and they can be either-or choices or steps in a tree, and can sometimes be reverted. `MaxHealth`, `MaxSpeed` and the like read it. When it changes, the faction's units are brought back within their new limits straight away.
_Avoid_: upgrades, research (unqualified), tech level

**Neutral**:
The single reserved `Faction` that no `Player` drives. Its units never attack, and it holds no `Flag`s. It knows the whole map's shape from the start, but that knowledge goes stale like any faction's `Terrain memory`, and it sees other factions' units only through fog. All neutral units share it.
_Avoid_: unowned, wild, no faction, null faction

**Faction colour**:
The one colour that marks a `Faction`, the same for every viewer. Each player faction's colour is set per match. `Neutral`'s is always the same very light, almost white grey. A `Unit`'s fill and its faction's `Flag`s are drawn in it, and a converting unit blends from its old faction colour to its new one.
_Avoid_: player colour, team colour

**Faction view**:
Everything one `Faction` may know at a moment: its own units in full, other factions' units only where it sees them and only what can be observed, the map's size, its `Terrain memory` and which cells are in its `Visible set` right now, its own `Flag`s, `Doctrine` and `Tech state`. It is all a `Player` ever receives, and a `Behaviour` decides from it too.
_Avoid_: observation, snapshot, perspective (unqualified)

**Observable field**:
A `Unit` field that any `Faction` seeing the unit may know: `UnitId`, `UnitTypeId`, faction, `Position`, `Heading`, speed, `Health` and `MaxHealth`. It is all a `Faction view` shows of another faction's units, and the only thing a unit's appearance depends on.
_Avoid_: public field, visible field, exposed state

**Sight range**:
How far a `Unit` sees, in whole cells, supplied by its `UnitType` as a function of the unit and its faction. It's a disc around the centre of the unit's `Cell`, and it doesn't depend on `Heading`. `0` means the unit sees only its own cell.
_Avoid_: vision radius, view distance, sight radius

**Line of sight**:
Whether a `Unit` can see a cell inside its `Sight range`. The straight line from its cell's centre to the target cell's centre must not touch any `Blocking cell`, edges and corners included. The target cell itself doesn't count, so a wall's face is visible. Units never block sight.
_Avoid_: LOS (in prose), visibility check, raycast

**Visible set**:
The `Cell`s a `Faction` currently sees: every cell that one of its units has in range and in `Line of sight`. Another faction's unit is visible exactly when its `Cell` is in the set. It's recomputed each tick and never remembered. What a faction remembers is its `Terrain memory`.
_Avoid_: vision, sight map, visible area, fog (unqualified)

**Terrain memory**:
What a `Faction` remembers of the map: the `CellData` of each cell as it last saw it. Cells it currently sees always show the real terrain. Out of sight, the memory can be out of date until the faction looks again. It holds terrain only, never units.
_Avoid_: explored map, fog map, shroud, remembered grid

**Explored cell**:
A `Cell` a `Faction` has in its `Terrain memory`, because it has seen it at least once (or because the faction is `Neutral`). A cell the faction has never seen is unexplored, and nothing is known about it.
_Avoid_: discovered, revealed, uncovered, hidden (for an unexplored cell)

**Observer view**:
The unfiltered view of the whole match, every faction's units and `Flag`s included. It belongs to no `Player` and can't steer anything. It is for replays, spectating and debugging.
_Avoid_: god view, spectator mode, omniscient view

**Conversion**:
A `Unit` changing `Faction`. A conversion to `Neutral` is the unit's own choice: its `Behaviour` decides from its own state (e.g. hunger, frustration). The unit keeps its `UnitId` and loses its `Flag assignment`.
_Avoid_: recruitment (that's a Flag gathering own units), capture, defection, faction change

**Doctrine**:
A faction's standing parameters for one `UnitType` (e.g. "tanks: max cautious"). Its shape is declared by the type. It's one of the two ways a player steers units, the other being `Flag`s. Units read it and decide for themselves, but moving a parameter one way never pushes any unit's decisions the other way: a unit's own nature only shades how far it goes.
_Avoid_: command, order, global config, settings

**Flag**:
A faction-owned marker with a kind and a volume. The kinds are Attack, Guard, Persuade (win over `Neutral` units) and Explore. Units serving it get as close as they can, then `Roam` within 4 cells of it. A unit that sees an enemy nearby leaves it for a while to fight, and stays assigned. It's anchored to a `Cell`. Only a Guard flag may instead be anchored to one of the faction's own units, and then it dies with that unit. When a faction's `Crown` dies, all its flags are removed at once. A faction holds at most one flag per anchor: placing another there replaces it. Only its own faction sees it, in its `Faction view`, along with its kind, its volume and how many units serve it. Other factions never learn of it directly. It draws units to it through `Recruitment`, and every kind recruits.
_Avoid_: command, order, waypoint, rally point, patrol (merged into Guard)

**Flag completion**:
A `Unit` serving a `Flag` ending that flag itself, because its purpose is met or out of reach (e.g. an Explore flag reached, or no way to get closer). The flag dies as if removed. The engine never decides this for any kind.
_Avoid_: expiry, timeout

**Flag assignment**:
The one `Flag` a `Unit` currently serves, if any. It's gained only by accepting `Recruitment`, and lost when the unit chooses to leave or the flag dies.
_Avoid_: claim, membership, squad

**Recruitment**:
How a `Flag` gathers units: while under its `Quota`, it asks its faction's units one at a time, nearest unassigned first, and each unit's `Behaviour` accepts or declines. A flag adds at most one unit per tick and never sends units away.
_Avoid_: allocation, assignment phase

**Quota**:
How many units a `Flag` wants. It's derived from the flag's volume and the faction's army size, in a deliberately fuzzy blend, so bigger armies staff each flag with more units and can serve more flags.
_Avoid_: capacity, slot count

**MoveOutcome**:
How a unit's last `MoveIntent` ended: arrived (stopped inside the target cell) or unreachable (no path as far as its faction knows, e.g. the target is a known `Blocking cell` or overcrowded). It's empty while an intent is active or after a cancel.
_Avoid_: move result, move status

**Path**:
The engine's planned route for a `MoveIntent`: an ordered list of waypoint `Cell`s ending at the target, keeping only the turning points. It is planned on the faction's `Terrain memory`, never on the true map, so it can be wrong where the memory is stale or unexplored. The unit steers toward the center of the next waypoint until it has room to head for the one after.
_Avoid_: route, waypoint list (use "Path"; a single entry is a "waypoint")

**Weight**:
A fixed per-`UnitType` inertia value. Heavier units turn, accelerate and brake more slowly, and brake earlier for sharp turns. Wide units must be heavy enough to line up precisely in tight gaps.
_Avoid_: mass, inertia (as field names)

**MaxSpeed**:
The highest speed a `Unit` may currently reach, supplied by its `UnitType` as a function of the unit and its faction, so damage or tech can lower or raise it.
_Avoid_: base speed, move speed (unqualified)

**Cell**:
An integer `(i, j)` pair identifying one square of the grid. Corner-indexed: cell `(i, j)` spans world `[i, i+1) × [j, j+1)`.
_Avoid_: Tile, grid cell (when unqualified — use "Cell" as the canonical type name)

**Position**:
The fixed-point integer `(x, z)` world coordinate of any positioned entity (a `Unit`, or a future non-unit element like a treasure box) — 1000 sub-units per world unit. This is SimCore's only position representation; SimCore never stores floats. A `Position` identifies a single point (an entity's center) — it carries no radius/footprint information.
_Avoid_: SubUnitPosition, coordinate

**Sub-unit**:
The fixed-point precision unit for `Position`: 1000 sub-units = 1 world unit. Chosen over a power-of-two scale (e.g. 1024) for debug/log readability, since integer divide vs. bit-shift has no measurable perf difference at this scale.

**Grid**:
The level's full set of cells: `{ width, depth, cells: CellData[][] }`. `width`/`depth` are stored fields (X/Z extents, not derived from array shape). `cells[i][j]` matches `Cell(i, j)`'s indexing. Read via the sole accessor `Grid.cellAt(cell: Cell): CellData`, which never throws for out-of-bounds `Cell`s — it returns a shared "off-map" sentinel with `height = 1` instead.
_Avoid_: Map, Level (when referring to the data structure itself — use "Grid")

**CellData**:
The per-cell payload held at each `Grid` position: currently `{ height: Height }` only, with a marked extension point for future fields (not yet designed). Distinct from `Cell`, which is the `(i, j)` coordinate identifying a cell, not its data.
_Avoid_: Cell (when referring to the data payload — use "Cell" only for the coordinate pair, "CellData" for what's stored there)

**Height**:
A distinct non-negative-integer type for a cell's terrain height. Open-ended, not a boolean: `0` = flat/ground, `1` = the current collision-blocking threshold; higher values are reserved for future terrain tiers.
_Avoid_: plain number (for cell height specifically — use `Height` to prevent mixing with `width`/`depth` or unrelated integers)

**Blocking cell**:
A `Cell` whose `Height` is at least 1, including every off-map cell. Solid to every `Unit`: no part of a unit's `CollisionRadius` circle may enter it.
_Avoid_: wall, obstacle, height-1 cell, impassable cell

**Cells visible**:
The Renderer's canonical zoom unit: the number of grid cells spanning the camera's horizontal orthographic extent. Since one grid cell equals one world unit, this value is used directly as the ortho half-extent — no conversion factor needed.
_Avoid_: zoom level, view size (unqualified — use "cells visible" so the unit is always explicit)

**Facing**:
One of the 4 discrete corner-on camera orientations the Renderer snaps between via Q/E rotation — an integer index `0–3`, where index `0` is the initial `alpha = −3π/4`. Each Q/E step changes the index by ±1 (mod 4), so facings wrap freely. A Renderer-only concept: it is never part of `SimCore` state and is absent from headless runs.
_Avoid_: rotation, orientation (unqualified — use "Facing" for the discrete camera-orientation index)
