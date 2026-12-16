# Spec: Babylon.js RTS Engine

Status: ready-for-agent
Source: the resolved Map [babylon-rts-spec/map.md](../babylon-rts-spec/map.md), its decision tickets, [CONTEXT.md](../babylon-rts-spec/CONTEXT.md) (the glossary every term below comes from) and [ADRs 0001–0016](../babylon-rts-spec/docs/adr/). Where this spec and a decision ticket differ, the **latest amendment** in the ticket chain wins; tickets are cited as `[NN]`.

## Problem Statement

I want a 3D real-time-strategy game where players steer armies indirectly, and I want the same game to run headless at scale so AI Players can be trained against it. Today none of it exists. The two goals pull against each other: a browser RTS needs a real-time renderer, a camera and smooth visuals, while AI training needs thousands of deterministic, replayable Matches with no GPU, no wall-clock and no hidden state. If the sim and the renderer are built together, headless runs become impossible, replays drift through floating-point error, and an AI could learn from information a human Player never sees.

## Solution

An engine split at a hard boundary:

- **SimCore**: pure TypeScript with no Babylon.js dependency, advancing a `Match` in fixed integer `Tick`s (10 per second). It uses only integer maths, fixed-point `Position`s, binary-angle `Heading`s and keyed RNG, so the same seed, `Match config` and inputs always give the same state hashes, in Node and in a browser Worker.
- **Renderer**: Babylon.js, receiving only a `Faction view` (pure data, posted in full every Tick from a Web Worker). It interpolates between the last two views and draws a minimalist isometric world: units as geometric meshes whose `Fill level` shows `Health`, fogged terrain blocks, and Flags.
- **Headless harness**: a CLI over the same `Match` API (`run`, `replay`, `batch`). It produces self-contained `Replay`s and pluggable `Recorder` logs for training, and isolates each game in its own process.

Players (human or AI, treated identically) command no unit but one: their own `Crown`, which they can only send to a `Cell`. They steer everything else through `Doctrine`, `Flag`s and `Tech state` decisions, and every other unit's stateless `Behaviour` decides for itself from its faction's fog-filtered view. A player whose Crown falls has lost; the last player with a Crown wins (see "The Crown" below).

## User Stories

### Playing (human Player, browser)

1. As a human Player, I want an isometric orthographic view of the map, so that distances read the same everywhere on screen.
2. As a human Player, I want to rotate the camera in 90° snaps with Q and E, so that I can look behind blocks without losing my bearings.
3. As a human Player, I want each rotation eased and rapid presses queued as separate steps, so that rotation feels smooth and never drops or merges a press.
4. As a human Player, I want to pan with WASD, the arrow keys and screen-edge scrolling, relative to the camera, so that "up" always means up on screen.
5. As a human Player, I want panning clamped to the map edge at the current zoom, so that I never scroll into empty void.
6. As a human Player, I want to zoom with the mouse wheel between fixed bounds measured in `Cells visible`, so that zoom behaves the same on every map size.
7. As a human Player, I want panning frozen during a rotation, so that the camera never drifts mid-turn.
8. As a human Player, I want to see only what my Faction knows, so that fog of war is real and fair.
9. As a human Player, I want unexplored cells drawn as void, explored but unseen cells dimmed, and visible cells fully lit, so that I can tell the three fog states apart at a glance.
10. As a human Player, I want fog changes to fade over 600 ms, so that sight changing at tick rate doesn't flicker.
11. As a human Player, I want explored terrain drawn as I last saw it, so that I plan with my faction's memory, even when it is stale.
12. As a human Player, I want each unit's mesh filled with its Faction colour up to `Health / MaxHealth`, so that I can read every unit's condition without health bars.
13. As a human Player, I want the empty part of every unit to be the same see-through milky white, so that only the fill carries faction identity.
14. As a human Player, I want the fill line to tilt (Slosh) when a unit accelerates, brakes, turns or lands, so that motion reads physically.
15. As a human Player, I want hopping types to hop and rolling types to slide, so that types are recognisable by how they move.
16. As a human Player, I want units shaded light on screen-left and dark on screen-right, lit by a sun that follows my Facing, with crisp full-silhouette shadows, so that shapes read clearly at every Facing.
17. As a human Player, I want unit movement interpolated between Ticks, so that 10 Ticks per second still looks smooth.
18. As a human Player, I want a unit that dies in my sight to drain, pause, then sink into the floor as a Corpse, so that I can tell "killed" from "left my sight".
19. As a human Player, I want a unit that converts to another faction to blend its colour over a short tween, so that I notice the Conversion.
20. As a human Player, I want a morphing unit to scale-tween and cross-fade into its new shape, so that a Morph is visible and not a teleport.
21. As a human Player, I want raised or lowered terrain I can see to rise or sink smoothly, and terrain changes I only learn about later to swap in at once, so that terrain changes read without leaking timing.
22. As a human Player, I want my Flags drawn as a ground ring, a beam in my Faction colour and a spinning hexagon coin with a kind symbol (Attack, Guard, Persuade, Explore), so that I can find and tell apart my Flags at any zoom.
23. As a human Player, I want a placed Flag to appear at once as a ghost and turn solid when the sim confirms it, so that input feels responsive without lying.
24. As a human Player, I want to pause and change game speed, so that I can think; and I want these to never change the outcome.
25. As a human Player, I want my inputs to take effect at the next Tick, in a fixed order, so that play is deterministic and replayable.
26. As a human Player, I want Neutral units drawn in a near-white colour, so that they are clearly nobody's.

### Steering (any Player)

27. As a Player, I want to set my faction's Doctrine per UnitType, so that I shape how each type behaves in general.
28. As a Player, I want to place a Flag of a given kind and volume on a Cell, so that my units gather toward a goal.
29. As a Player, I want to anchor a Guard Flag to one of my own units, so that units protect it and the Flag dies with it.
30. As a Player, I want placing a Flag on an anchor that already has one of mine to replace the old one, so that each anchor holds at most one of my Flags.
31. As a Player, I want to remove a Flag, so that its units are released.
32. As a Player, I want Flags to recruit nearest unassigned units first, at most one per Tick, up to a fuzzy Quota that grows with my army, so that bigger armies staff more Flags.
33. As a Player, I want units to accept or decline recruitment by their own nature, so that my army has personality rather than perfect obedience.
34. As a Player, I want serving units to get as close to the Flag as they can, then roam within 4 cells of it, so that Flags behave like areas, not single points.
35. As a Player, I want a unit to end its Flag when the purpose is met or out of reach (e.g. an Explore Flag reached), so that stale Flags clean themselves up.
36. As a Player, I want to make Tech state decisions that change limits such as MaxHealth and MaxSpeed, so that research matters.
37. As a Player, I want my units brought within their new limits immediately when Tech changes, so that no unit keeps an outdated limit.
38. As a Player, I want my Faction view to show my Flags with kind, volume and live assigned count, and my own Doctrine and Tech state, so that I can steer from what I can see.
39. As a Player, I want enemy Flags never shown to me directly, so that I can only infer them from visible units.

### Unit behaviour (game designer)

40. As a game designer, I want to define each UnitType in code (collision radius, weight, MaxSpeed, Sight range, MaxHealth, Behaviour, starting UnitState, Trait ranges), so that types can hold functions and Behaviour instances directly.
41. As a game designer, I want a matching UnitTypeVisual per type (one mesh built from geometric shapes, plus Hop or Roll), so that appearance is code, with no asset files.
42. As a game designer, I want one shared, stateless Behaviour per type that returns what the unit wants (new UnitState, MoveIntent, leaving its Flag, Effects, Morph, Conversion to Neutral, Flag completion), so that all mutable state stays on the Unit and Behaviours are trivially testable.
43. As a game designer, I want a Behaviour to see the world only as its faction saw it at the start of the Tick, so that results never depend on update order and fog applies to units too.
44. As a game designer, I want each unit to carry Traits (courage, sociability, loyalty, charisma), rolled at Spawn from its type's ranges, so that two units of one type differ.
45. As a game designer, I want Traits fixed for life and only shading decisions in one direction, so that personalities are consistent and predictable.
46. As a game designer, I want Behaviours to emit damage, heal, Spawn and terrain Effects, so that combat, production and terraforming are all Behaviour-driven.
47. As a game designer, I want the engine to check only that Effects are well-formed, leaving range and Line of sight to the Behaviour, so that each type defines its own combat rules.
48. As a game designer, I want a unit to request its own Morph into another type, keeping its UnitId, Traits, Flag assignment and Position, so that units can evolve in place.
49. As a game designer, I want a Morph and a Spawn to happen only when the new footprint fits, and otherwise do nothing, so that units never overlap anything.
50. As a game designer, I want same-named UnitState fields copied across a Morph, so that ongoing state such as hunger survives.
51. As a game designer, I want a unit to be able to choose Conversion to Neutral from its own state, so that neglected units can desert.
52. As a game designer, I want Behaviours to choose a PathStyle (costs for fog, danger and crowding) per MoveIntent, so that a scared unit routes differently from a bold one.
53. As a game designer, I want own units to see each other's path, MoveIntent and UnitState, so that "make way" can be a Behaviour pattern, not engine code.
54. As a game designer, I want a Behaviour contract suite to check every UnitType automatically, so that a new type can't break purity or determinism.
55. As a game designer, I want Doctrine and Trait direction tests run over every game UnitType, so that raising a parameter never pushes a decision the wrong way.

### Movement, collision and pathing (engine behaviour)

56. As a game designer, I want units to move along their Heading while turning at a weight-derived rate and accelerating and braking smoothly, so that heavy units feel heavy.
57. As a game designer, I want units to brake before sharp turns and never orbit their target, so that movement looks deliberate.
58. As a game designer, I want units never to overlap other units or Blocking cells, so that space is solid.
59. As a game designer, I want a blocked step rejected with speed reset to zero, and probes slowing units before contact, so that collisions are clean and deterministic.
60. As a game designer, I want a unit stuck for a while to re-path, treating stationary visible units as blocking, so that crowds resolve or report Unreachable.
61. As a game designer, I want every MoveIntent to end in Arrived or Unreachable, so that Behaviours can react to failure.
62. As a game designer, I want paths planned on the faction's Terrain memory, with unexplored cells passable at a cost, so that units can walk into the unknown and never route on terrain they don't know.
63. As a game designer, I want paths string-pulled to their turning points with a radius sweep, so that units walk straight lines through open space.
64. As a game designer, I want a known Blocking target to be Unreachable at once, so that units don't wander toward walls.
65. As a game designer, I want a blocked Morph next to a wall to steer to its own cell centre (fit radius), so that it can still fit.

### Fog of war

66. As a Player, I want my Visible set computed every Tick from my units' Sight ranges and cell-based Line of sight, so that blocks hide what is behind them.
67. As a Player, I want enemy units visible exactly when their Cell is in my Visible set, so that visibility is simple and fair.
68. As a Player, I want a wall's face visible but not what lies behind it, so that terrain reads naturally.
69. As a Player, I want my Terrain memory refreshed at load and at the end of every Tick, so that what I remember is exactly what I last saw.
70. As a Player, I want map bounds known to everyone, so that the off-map edge is never a secret.

### AI Players and training (AI developer, training engineer)

71. As an AI developer, I want my AI Player to receive exactly the same Faction view a human Player's Renderer gets, so that the AI has no information advantage.
72. As an AI developer, I want my AI's `act(view)` to return Player inputs, optionally as a Promise, so that I can run async models.
73. As an AI developer, I want a per-Player decision interval, so that my AI can act every k Ticks.
74. As an AI developer, I want a deterministic per-AI seed derived from the match seed, so that my AI is reproducible without `Math.random` or the clock.
75. As an AI developer, I want a code registry of AI Players keyed by id, including an `Idle` AI, so that I can bind opponents by name in a Match config.
76. As an AI developer, I want each AI Player in the browser to run in its own Worker over the same protocol as the human client, so that browser and headless AIs are the same code.
77. As a training engineer, I want `run <match.json> [--seed] [--max-ticks] [--out] [--recorder]` to play a Match headless and write a Replay, so that I can produce one game from the command line.
78. As a training engineer, I want `replay <file> [--recorder]` to re-run a Replay and fail at the first divergent checkpoint, naming its Tick, so that desyncs are caught and located.
79. As a training engineer, I want `batch <match.json> --games N [--seed base] [--concurrency K] [--timeout s] [--recorder id] [--out dir]` to run N games with seeds base+i in isolated child processes, so that crashes, hangs and OOMs can't corrupt other games.
80. As a training engineer, I want results identical for any concurrency K, so that parallelism never changes data.
81. As a training engineer, I want a batch to stop scheduling at the first failure, let in-flight games finish and exit non-zero, so that broken builds fail fast.
82. As a training engineer, I want a `batch.json` manifest rewritten atomically with per-game seed and status (ok, error, timeout, crash, skipped), so that a killed batch still leaves a readable record.
83. As a training engineer, I want a pluggable Recorder called at every AI decision with the Tick, faction, view and inputs, so that I can write training logs in my own format.
84. As a training engineer, I want Recorders to run during `replay` too, so that I can re-extract logs from old Replays on the same build.
85. As a training engineer, I want reward computation to stay out of the engine, so that trainers own their objectives.
86. As a training engineer, I want online trainers to drive `Match.step` directly, so that RL loops don't need a protocol.
87. As a training engineer, I want headless runs to abort loudly on AI errors, SimCore errors and invalid inputs, with a partial Replay and a non-zero exit, so that silent garbage never enters training data.
88. As a training engineer, I want a Match to end at a required max Tick count or an optional end predicate over the Observer view, so that I control episode length.

### Replays, spectating and debugging

89. As a spectator, I want an Observer view that shows every faction unfiltered and can't steer anything, so that I can watch Replays and debug.
90. As an engine developer, I want each Replay self-contained (build id, seed, Match config, embedded level, stamped inputs, state-hash checkpoints, end reason), so that it survives level edits and refuses other builds.
91. As an engine developer, I want a run without a seed to draw one and record it, so that every run is reproducible.
92. As an engine developer, I want the same Match config and seed to give the same hashes in Node and in a Chromium Worker, so that browser and headless are provably the same sim.

### Levels and match setup (level author)

93. As a level author, I want a Level as strict JSON: Grid (width and depth 1–4096, per-cell height), number of player factions, starting units with type, faction, Position and optional Heading, and optional starting Tech state and Doctrine per faction (Neutral included), so that levels are data and errors are caught at load.
94. As a level author, I want the k-th starting unit to get UnitId k, so that unit order, tick order and Trait rolls are reproducible from the file.
95. As a level author, I want overlapping placements, unknown UnitTypeIds and malformed data to fail at load, so that broken levels never start.
96. As a level author, I want Neutral units placeable in a Level, so that maps can have wildlife or bystanders.
97. As a Match host, I want one Match config schema (Level, seed, a Player binding and settings per faction, Renderer-only Faction colours) for both browser and headless, so that configs move between environments unchanged.
98. As a Match host, I want a player faction without a colour to be a Renderer load error and duplicate colours allowed, so that configs are explicit.

### Terrain

99. As a game designer, I want Behaviours to raise or lower a cell (height 0 or 1) through a terrain Effect, refused when a unit is in the way, so that terraforming never traps units.
100. As a human Player, I want terrain drawn as same-height blocks with side faces only where needed and floor only on explored walkable cells, so that the map looks clean and seamless.
101. As a human Player, I want maps up to 1024² to stay responsive, so that large battles are playable.

### The Crown (any Player) [59]

102. As a Player, I want exactly one Crown, the one unit I command, so that I have a single piece to protect and steer.
103. As a Player, I want to send my Crown to a Cell and have it path there and stop, and stay put without a command, so that it goes only where I send it.
104. As a human Player, I want to select my Crown with a left-click, see its ground ring, send it with a right-click, and clear the selection with a left-click elsewhere, so that commanding it is plain RTS input.
105. As a Player, I want the Crown slow and weak (it strikes very little, and heals like any unit), so that I must guard it with my army and can't win by fast Crown micro.
106. As a Player, I want to lose when my Crown falls, with my Flags removed and my inputs ended while my units stay loyal, and the last player with a Crown to win, so that the Match has a clear end.

## Implementation Decisions

### Architecture and boundaries

- **Two layers and a harness.** SimCore has no Babylon.js dependency [02] ([ADR 0004](../babylon-rts-spec/docs/adr/0004-unittype-sim-render-split.md)). The Renderer depends on SimCore types only for the view shape. The headless harness depends on SimCore only.
- **SimCore runs in a Web Worker** in the browser build ([ADR 0012](../babylon-rts-spec/docs/adr/0012-simcore-in-web-worker.md), [30]). The Worker owns the Tick clock and posts a full, pure-data Faction view every Tick: grid data as transferable typed arrays, units and Flags as plain arrays. `cellAt` and `isVisible` are helpers on the receiving side. Headless runs call SimCore directly.
- **Players receive only their Faction view** ([ADR 0011](../babylon-rts-spec/docs/adr/0011-players-receive-only-faction-view.md), [37]). The Renderer never reads raw SimCore state. The AI observation and the human Renderer's input are the same Faction view.
- **Indirect control** ([ADR 0010](../babylon-rts-spec/docs/adr/0010-indirect-control-doctrine-flags.md), [22], [23], [36]): the only Player inputs are Doctrine changes, Flag placement and removal, Tech state decisions, and sending the faction's own Crown to a Cell. Moving the Crown is the one unit command, and it is limited to the Crown (see "The Crown" below). There is no Doctrine change-rate limit [43].
- **Design map size 1024²** [47]. Views stay full; the receiver finds dirty chunks and fading cells by comparing with the previous view. Larger maps load but may be slow (fallback, not built: chunk diffs on the wire).

### Match API (the SimCore seam)

- `createMatch(registry, level, config, seed)` → Match; `step(inputsByFaction)` → Tick; `factionView(factionId)`; `observerView()` [31], [33], ([ADR 0013](../babylon-rts-spec/docs/adr/0013-unittype-registry-injected.md)).
- The UnitType registry is **injected**, not imported. `UnitTypeId` is a string-valued enum per registry (game registry and test registry each have their own).
- With crowns in play (the registry has a crown type), a Match ends when at most one faction has a living Crown: `outcome = { winner }`, `null` for a draw, in every view, and `step` throws after it. Without crowns, a Match has no end of its own, and the caller stops it [59].
- **Tick order** (final form after [22], [30], [34]): Inputs → Recruitment → Behaviours → commit → Effects → Pathing → Movement → Deaths → Terrain memory refresh.
- **Inputs phase:** inputs that arrive during Tick N are applied first in Tick N+1, in (factionId, arrival order) in the browser and (factionId, index) headless, and stamped with that Tick for the Replay. Invalid inputs are dropped in the browser and abort a headless run.
- `TICK_MS = 100` (10 Ticks/s) is an engine constant, not a Match config value [45]. Game speed and pause are wall-clock only: the Worker scales real time between Ticks. They are not inputs and are not recorded.
- **Unit container:** one `Map<UnitId, Unit>`. Insertion order is ascending UnitId, which is processing order.

### Determinism rules

- SimCore stores **no floats**. A `Position` is fixed-point integers, 1000 sub-units per world unit ([ADR 0001](../babylon-rts-spec/docs/adr/0001-fixed-point-sim-positions.md), [13]). Any float feeding logic is rounded to a Position at once, half away from zero.
- `Heading` is a binary angle 0–4095 (0 = +X, increasing toward +Z). Trig goes only through a fixed-point lookup table ([ADR 0006](../babylon-rts-spec/docs/adr/0006-binary-angle-heading.md)). Displacement rounds half away from zero.
- RNG is keyed per (seed, Tick, unit, phase) with plain 32-bit integer hashing [22], [31]. The match seed is a uint32.
- Unit values are only integers, booleans, string enums, Positions and UnitId references [18].

### Coordinates and Grid

- 1 Cell = 1 world unit, corner-indexed: Cell (i, j) spans [i, i+1) × [j, j+1). Origin at (0, 0), non-negative bounds. X/Z is the ground plane; Y is render-only [13].
- Primitives: `cellOf(position)` (floor toward −∞, for any integer point) and `centerOf(cell)` = (1000i + 500, 1000j + 500).
- `Grid { width, depth, cells: CellData[][] }`, `CellData { height: Height }` with a marked extension point. `Height` is a distinct non-negative integer type [14].
- `Grid.cellAt(cell)` never throws: out of bounds it returns a shared off-map sentinel with height 1 ([ADR 0002](../babylon-rts-spec/docs/adr/0002-out-of-bounds-cell-sentinel.md)).
- A **Blocking cell** is height ≥ 1, including off-map [21].

### Level and Match config

- **Level JSON** [14], [46]: Grid in the same shape as above, strict-validated (throws on any malformation; width/depth 1–4096). It also holds `playerFactions` N; a unit list `{ typeId, factionId, position: { x, z } in sub-units, heading? }`, where entry k gets UnitId k; and an optional per-faction `startingState` (Tech state, Doctrine, Neutral included), applied before units are placed. There are no starting Flags. Overlap of units with units or Blocking cells throws ([ADR 0009](../babylon-rts-spec/docs/adr/0009-units-never-overlap.md)). An unknown UnitTypeId throws.
- **Match config** [31]: Level, optional seed (drawn and recorded if omitted), and for each player faction 1..N exactly one Player binding (`human` or an `AiPlayerId`) with settings (e.g. `decisionInterval`, default 1). Headless also requires `maxTicks` and accepts an optional end predicate over the Observer view. Headless, a `human` binding, a missing binding or an unknown AI id is a load error.
- **Renderer-only config section:** Faction colours as sRGB `"#RRGGBB"` per player faction [24]. A missing colour is a Renderer load error; duplicates are allowed. SimCore never reads it, and headless runs may leave it out.

### UnitType, UnitTypeVisual, Unit

- **UnitType** (SimCore) [17], [18], [19], [25], [42]: `{ id, collisionRadius, weight, maxSpeed(unit, faction), sightRange(unit, faction), behavior, maxHealth(faction), initialState(), traitRanges }`, with a marked extension point. It is code-defined and immutable, and a Unit never overrides its constants.
  - `collisionRadius` is in sub-units, 1–450 [34].
  - `sightRange` returns a whole number of cells ≥ 0; anything else throws.
  - `weight` derives turnRate, accel, decel and stopTurnAngle via `K / weight` ([ADR 0007](../babylon-rts-spec/docs/adr/0007-inertial-steering.md)).
  - An optional `crown: true` makes the type a Crown [59] (see "The Crown").
- **Load-time asserts** over the registry: `MAX_STEP + 1 < 2·min(collisionRadius)`, `PROBE_STEP ≤ MAX_STEP` ([ADR 0008](../babylon-rts-spec/docs/adr/0008-endpoint-collision-global-step-cap.md), [21]), and `accel · ALIGN_SAFETY ≤ 500 − collisionRadius` [34]. Together these make tunnelling and diagonal seam-jumping impossible by construction.
- **UnitTypeVisual** (Renderer) [29], [39], [59]: `{ id, createMesh(scene), motion: Hop | Roll | Float }`. It is one mesh, all of which fills, built synchronously from geometric shapes, with no asset files.
  - The mesh's X/Z footprint lies inside a radius-1 circle, its origin is at the footprint centre, its base at Y = 0 and its front toward +X.
  - The Renderer scales it by `collisionRadius / 1000` and rotates it by Heading.
  - Renderer startup checks every visual eagerly and throws on any vertex outside the circle.
- **Unit** is plain serialisable data [18]:
  - common fields: `id`, `typeId`, `factionId`, `position`, `health`, `heading`, `traits`, `flagAssignment`;
  - movement fields: `moveIntent`, `moveOutcome`, `speed`, `blockedTicks`, `path`, `repathPending`;
  - plus a per-type `state` (a discriminated union on `typeId`).
  - `typeId` changes only by Morph; `factionId` only by Conversion.
- **Health** ([ADR 0005](../babylon-rts-spec/docs/adr/0005-health-replaces-energy.md)) is absolute and stored, clamped to `maxHealth(faction)` at change events (Tech change, faction change). A unit dies at 0 and is removed at the end of the Tick. Until then it still moves and blocks. There is no energy concept.
- **Traits** ([ADR 0016](../babylon-rts-spec/docs/adr/0016-traits-common-unit-field.md), [42]) are courage, sociability, loyalty and charisma, each an integer 0–1000.
  - They are rolled at every Spawn (level load included) from `traitRanges` as a 3-draw bell curve, or handed over by a Spawn Effect.
  - They are fixed for life, kept raw through Morph and Conversion, and are not Observable fields.
  - Each trait and each Doctrine parameter has a monotonic direction contract; there is no shared formula.
- **Observable fields** (what other factions see): UnitId, UnitTypeId, faction, Position, Heading, speed, Health, MaxHealth [29].

### Behaviour interface and views

- `update(unit, view) → BehaviourResult` with no `dt` [22]. A result may contain:
  - a new `state`;
  - a `moveIntent` (`{ target: Cell, style: PathStyle, fitRadius? }` or null);
  - `leaveFlag`;
  - `effects`;
  - `morph?: UnitTypeId` [35];
  - Conversion to Neutral [23];
  - Flag completion by an assigned unit [44].
- Behaviours mutate nothing. The engine commits all results after every Behaviour has run.
- `considerFlag` decides whether a unit accepts Recruitment.
- **Behaviour view = Faction view rules**, built from start-of-Tick state by the engine's single view-construction function. It contains:
  - own units with every field, and other factions' units with Observable fields only, where their Cell is in the Visible set;
  - Terrain memory through `cellAt(cell): CellData | null` (null = unexplored) and `isVisible(cell)` [26];
  - public map bounds;
  - own Flags with kind, volume and live assigned count (no Quota);
  - own Doctrine and Tech state;
  - a `deaths` list (units killed this Tick that are in the end-of-Tick Visible set) [30].
- No view ever shows a unit at health 0.
- **Observer view:** unfiltered, owned by no Player, takes no inputs. It cannot be bound to a Player [37].

### Factions, Neutral, Tech state, Doctrine, Flags

- `Faction { id, isNeutral, tech, doctrine, flags, terrainMemory }` [23], [26]. `FactionId` is an int: 0 = Neutral, players 1..N. The list is append-only and ids are never reused. `FlagId` is monotonic, global and never reused.
- **Neutral** has no Player, no Flags, default Doctrine and baseline Tech. Its Terrain memory is seeded with the full Grid, then goes stale like any faction's. It sees units through fog. Damage Effects from Neutral emitters are dropped.
- All player factions are mutually hostile, with no alliances. Friendly fire and attacking Neutrals are up to Behaviours.
- **Tech state** is contract-only: plain data. Any change, including a revert, clamps units at once. Its contents are deferred [53].
- **Doctrine:** standing parameters per faction × UnitType, whose shape is declared by the type. Parameter sets are deferred [54].
- **Flags** [22], [44]:
  - Kinds are Attack, Guard, Persuade and Explore. Each has a kind and a volume, and is anchored to a Cell (only a known cell). A Guard Flag may instead be anchored to an own unit, and dies with it.
  - A faction holds at most one Flag per anchor; placing another replaces it.
  - Serving units get as close to the anchor as possible, then roam within `FLAG_ROAM_RANGE` = 4 cells. Explore completes on arrival or Unreachable.
  - Flag completion is decided only by an assigned unit, never by the engine.
- **Recruitment:** while under its Quota, each Flag asks its faction's units nearest-unassigned-first through `considerFlag`, adding at most one unit per Tick and never sending units away. Units leave only voluntarily, or when the Flag dies. Conversion clears `flagAssignment`.
- **Conversion to Neutral** is a self field applied at commit. Neutral → faction Conversion is deferred [52].

### The Crown: the one exception to indirect control [59]

- **One unit, one command.** The only unit any Player commands is its own faction's living Crown. The only command is `moveCrown { target: Cell }`: an on-map Cell the faction has explored. It sets the Crown's `moveIntent` to that Cell, on the plain shortest path (`CROWN_PATH_STYLE`), at full speed. Arrival, Unreachable and Pathing work as for any unit.
- **Nothing beyond that.** Nothing else commands a unit: no stop, attack, follow, guard, patrol, formation or queued orders, no other unit type, and no other faction's unit. Allowing any of them needs a new decision amending [ADR 0010](../babylon-rts-spec/docs/adr/0010-indirect-control-doctrine-flags.md).
- **The type.** A UnitType is a crown if it has `crown: true`. With a crown type in the registry, every Level places exactly one crown unit per player faction and none for Neutral, or it fails at load. Without one, none of this section applies; the fixture registry has none.
- **Untouchable by the other mechanisms:**
  - A crown's Behaviour never sets a `moveIntent`, converts or morphs, and no Spawn Effect makes a crown type. Any of these is a malformed result.
  - Recruitment never asks a crown.
  - Its Behaviour may only strike and heal: in the starter roster it deals 1 damage per Tick at reach 1500, and heals like any player unit.
- **No rate limit.** "No superhuman micro" ([ADR 0010](../babylon-rts-spec/docs/adr/0010-indirect-control-doctrine-flags.md)) holds by design, not by a cooldown. The starter roster's Crown is slower than every unit (30 sub-units/Tick), brakes in 2 Ticks and reverses in 5, and strikes hit whatever is in reach, with nothing to dodge.
- **An ordinary unit otherwise:** fog, collision, Blocking cells and Guard Flags treat it as any unit. Its Float is only its look.
- **The fall.** When a faction's Crown dies, every Flag of that faction dies in the same Deaths phase, and every later input of that faction is invalid. Its units keep their faction and fight on. Its Doctrine and Tech state stay as they were.
- **The end.** The Match ends when at most one faction has a living Crown; if the last ones die in the same Tick, it is a draw. `run` stops there, and stops calling a fallen faction's AI after its Crown's death Tick.
- **Selection** is UI only, and only a human's own Crown can be selected. It never reaches SimCore.

### Effects

- The catalogue is **damage, heal, Spawn, terrain** [49], resolved in (emitter id, index) order. Morph and Conversion are self fields, not Effects.
- **Damage and heal** `{ target, amount }`: `amount` is an integer ≥ 1, and the target must be an id that was ever assigned. A stale target (died in fog) is dropped silently. Range, Line of sight and visibility are the Behaviour's contract. Heal clamps to MaxHealth, so a heal can save a unit that hit 0 earlier in the Tick. Only damage is hostile. There is no engine combat.
- **Spawn** `{ typeId, position, heading?, traits? }`: emitter's faction, exact Position, one fit check (units and Blocking cells). A failed check does nothing, with no search and no feedback. The spawned unit gets a fresh UnitId, full Health and `initialState()` [35].
- **Terrain** `{ cell, height }` with height 0 or 1 only. The last one wins. A raise is refused if any unit penetrates the cell. An off-map cell or another height throws [48].
- **Morph** ([ADR 0015](../babylon-rts-spec/docs/adr/0015-morph-keeps-unitid.md), [35], [42]) is resolved in the Effects phase at the unit's own id slot, interleaved with Spawn Effects. It runs the fit check first:
  - A wall-block makes the unit steer with `fitRadius` to its cell centre.
  - A unit-block is refused for that Tick, with no engine state.
  - On success it keeps UnitId, Position, Heading, faction, Flag assignment, MoveIntent and Traits.
  - `state` becomes the new `initialState()` with same-named top-level fields copied over.
  - Health is clamped to the new max (never raised) and speed is clamped. `repathPending` re-plans with the new radius in the same Tick.
- A Tech-forced Morph goes through the Behaviour, which re-requests until it succeeds.

### Movement and collision

- **Inertial steering** ([ADR 0007](../babylon-rts-spec/docs/adr/0007-inertial-steering.md), [19]):
  - Units move along Heading while turning by at most `turnRate`.
  - Speed approaches min(maxSpeed, braking, turnLimit, obstacle) through accel and decel.
  - `turnLimit` falls to 0 at `stopTurnAngle`, so units never orbit.
  - Probes along Heading slow units before contact.
- Movement is applied in ascending UnitId, each step checked against already-updated Positions.
- A colliding step is **rejected** and speed reset to 0. After `BLOCKED_REPATH_TICKS` the engine re-paths.
- **Unit vs unit** [20]: every unit blocks every other, faction-agnostic. The test is strict `dx² + dz² < (rA + rB)²`, so touching is legal.
- **Unit vs Blocking cell** [21]: exact circle vs square (closest point, strict <). The same check serves probes.
- **End-point test only, plus the global `MAX_STEP` speed cap** ([ADR 0008](../babylon-rts-spec/docs/adr/0008-endpoint-collision-global-step-cap.md)). The broad phase is contract-only: it must equal brute force and reflect each committed step immediately.
- **Units never overlap anything** ([ADR 0009](../babylon-rts-spec/docs/adr/0009-units-never-overlap.md)). This holds at load, at Spawn, at Morph and for terrain raises.
- **MoveOutcome** is Arrived or Unreachable. It is empty while an intent is active or after a cancel.

### Pathfinding

- Routes on the faction's **Terrain memory**, never the live Grid ([ADR 0014](../babylon-rts-spec/docs/adr/0014-pathfinder-routes-on-terrain-memory.md), [34]). Unexplored cells are passable at a cost.
- 8-connected grid A*, no corner cutting. Step cost = `floor(b · fogFactor) + dangerCost · danger + crowdCost · crowd`.
- **PathStyle** is an integer gradient `{ fogCost, dangerCost, crowdCost }` chosen by the Behaviour per intent. For now each type has its own presets, shaded by Traits.
- `dangerRadius(unit, faction)` = `sightRange` for now. Neutral units are never a danger.
- It is a **contract, not an algorithm**: minimum cost equal to a Dijkstra oracle, deterministic, at most `width × depth` expansions (asserted), no cap.
- Paths are string-pulled with a `collisionRadius` sweep. A waypoint counts as passed once the sweep to the next one clears.
- A known-Blocking target is Unreachable at once. A stuck re-path treats stationary visible units as blocking, so an overcrowded target becomes Unreachable.
- `repathPending` is set by:
  - a changed intent;
  - being stuck;
  - a nearby Terrain memory change (except unexplored → walkable);
  - Conversion;
  - Morph.

### Fog

- **Visible set** [25]:
  - Cell-based: the union of the faction's units' sight.
  - Each unit's sight is a Euclidean disc `di² + dj² ≤ R²` from the centre of the unit's Cell, independent of Heading.
  - Line of sight: a centre-to-centre ray is blocked if it touches any Blocking cell's closed square. The origin and target cells are excluded, so a wall's face is visible.
  - One height tier; units don't block sight.
  - The brute-force predicate is the spec, and any fast algorithm must equal it.
  - The set is derived every Tick from start-of-Tick state and never stored.
- **Terrain memory** [26]:
  - The last-seen CellData per Explored cell, held on the Faction as serialisable sim state. Terrain only: no unit ghosts, no `lastSeenTick`.
  - Refreshed at load and at the end of every Tick from the end-of-Tick Visible set.
  - Invariant: visible ⊆ explored, and every visible cell's entry is live.

### Headless harness and CLI

- The CLI's main is `runCli(argv, registries)`. The shipped bin passes the game registries; a test-only entry passes fixture registries [33].
- **run**: a loop over `step` [31].
  - AI Players due this Tick (per `decisionInterval`) get their Faction view. `act` may return a Promise; all are awaited.
  - Inputs are ordered by (factionId, index) and applied next Tick. No wall-clock.
  - It ends at `maxTicks` or the end predicate.
  - Each AI gets `aiSeed = hash(matchSeed, factionId)` and must not use `Math.random` or the clock (documented, not enforced).
  - AI Players come from a code registry keyed by `AiPlayerId`, which includes `Idle`.
- **Replay** (one per run) holds:
  - format version and build id (git commit);
  - seed and Match config;
  - the embedded Level content;
  - the stamped inputs;
  - a state hash of the full SimCore state every `HASH_INTERVAL` Ticks and at the final Tick;
  - the final Tick and the end reason.

  `replay` refuses a different build id and throws at the first divergent checkpoint, naming its Tick.
- **Fails loudly:** AI or SimCore errors abort with a partial Replay and a non-zero exit [31].
- **batch** [32]:
  - One Match config × N seeds; game i gets seed base + i. A config that sets `seed` is a batch load error.
  - Each game runs `run` in its own child process, at most K at once (default: the CPU count). K never affects results.
  - `--timeout` kills the game (SIGKILL) and marks it `timeout`.
  - Fail fast: the first failure stops scheduling, in-flight games finish, the rest are `skipped`, and the exit is non-zero. There is no resume.
  - Output is `<out>/batch.json`, rewritten atomically, plus `<out>/<i>/` holding the Replay and Recorder files.
- **Recorder** [32]: a registry keyed by `RecorderId` with factory `(outDir)`. It is called with `record(tick, factionId, view, inputs)` at each AI decision, plus `end`. It is read-only, runs during `run` and `replay`, and a Recorder error fails the game. Reward is not engine code.
- A headless run builds no UnitTypeVisual meshes [29].

### Renderer

- **Camera** [15], [16] ([ADR 0003](../babylon-rts-spec/docs/adr/0003-discrete-snap-camera-rotation.md)):
  - `ArcRotateCamera`, orthographic. Fixed `beta` at the true isometric tilt (~54.74°) and fixed `radius`.
  - **Facing** 0–3, with Facing 0 at `alpha = −3π/4`.
  - Q/E change `alpha` only, by ±90° the short way, as an ease-in/ease-out tween over `ROTATE_DURATION_MS`. Input is edge-triggered and rapid presses queue as chained steps. E spins the world clockwise; Q mirrors it.
  - Pan moves the orbit target's X/Z relative to the camera (Y fixed at 0), clamped to the map edge using the current ortho extent, and frozen during a rotation.
  - Zoom is in Cells visible, mouse wheel, bounded by `ZOOM_MIN` / `ZOOM_DEFAULT` / `ZOOM_MAX` regardless of level size.
- **View intake** [30]:
  - The Renderer draws one Tick behind, interpolating between the last two views (no extrapolation).
  - Per-unit Renderer state (colour blend, hop phase, Slosh, morph tween, Corpse) lives in a Renderer `Map<UnitId, …>` and is dropped when the unit vanishes from view.
  - Corpses are the exception: they keep drawing until their sink completes [40].
- **Unit fill rendering** [27], [38]; the look was chosen in the tea-light-fill prototype:
  - A hand-written ShaderMaterial and **two thin-instance groups per UnitType**, built from the same mesh. The solid group draws the filled part and the fill surface. The see-through group draws the shell blended, with no depth write and **no sorting**, which holds only while the empty part has no faction tint.
  - Per instance: the matrix plus a `vec4` (faction colour including the conversion blend, and fill).
  - The fill rises height-linearly from the base, with exact endpoints. The fill edge is smoothed in the shader, because discarded pixels get no MSAA.
  - The empty part is milky white at opacity 0.25 for every faction.
  - Flat Minimal shading: lighter on screen-left, darker on screen-right, top shaded by the light.
  - The sun follows the camera Facing (35° elevation, direction 195) and casts crisp full-silhouette shadows. The shadow map is fitted to the camera view each frame and texel-snapped [41].
  - The unit shader discards world Y < 0.
- **Motion visuals** [39]:
  - A Hop type's `hopHeight` = `clamp(HOP_K / weight, HOP_MIN, HOP_MAX)` with `HOP_MAX` = 0.2 cells. Its hop phase advances by interpolated distance / `HOP_STRIDE`. A stopping unit finishes its hop, then rests at y = 0.
  - A Roll type stays at y = 0.
  - A Float type (the Crown) hovers `FLOAT_HOVER` (0.1 cells) above its Position and never hops. It turns once per `FLOAT_TURN_MS` (30 s) of sim time, from a phase set by its UnitId, whatever its Heading. It leans up to `FLOAT_LEAN` (3°) into its motion [59].
  - Slosh tilts the fill plane by at most `min(f, 1−f)`, around the mesh centre at the fill fraction.
- **Faction colour** [24]:
  - A `FactionId → colour` table is built from config. `NEUTRAL_COLOUR` is a fixed near-white grey.
  - On Conversion the colour blends over `CONVERSION_TWEEN_MS` of wall-clock time. A second Conversion mid-blend restarts from the shown colour. A unit drawn for the first time gets no blend.
  - The fill component stays faction-agnostic.
- **Morph visual** [35]: the scale tweens over `MORPH_TWEEN_MS`, with a dithered cross-fade between the old and new meshes (no sorting). A unit drawn for the first time mid-morph gets no tween.
- **Corpse** [40]:
  - The fill drains over 500 ms, then a 1 s wait, then a 1500 ms sink (`y = −k²`) below the floor, greying out to lit floor (shadow included).
  - Timed in sim time (`(renderTick − deathTick) × TICK_MS`), so pause and game speed apply.
  - Only for units the viewer had on screen. A unit dying mid-hop sinks from its hop height.
- **Terrain** [41]:
  - Every Blocking cell is one block, height 1.0.
  - Side faces are per-cell-edge quads wherever the neighbour has no block (unexplored and off-map included). There are no internal faces.
  - Floor goes only on explored non-Blocking cells; everything else is void. The terrain shader discards Y < 0.
  - 64×64 chunk meshes, with only dirty chunks rebuilt. A change on a chunk border dirties the neighbour too.
  - Geometry comes from Terrain memory only. Renderer prose says block / block top / block face / floor, never "wall".
- **Fog shading** [41]:
  - `mix(lit, VOID, k)`, with `k` = 1 unexplored / `DIM` (0.5) explored / 0 visible.
  - Bilinear over ±0.5 cell, fading over 600 ms. A cell still fading when the next Tick arrives continues from its shown shade.
  - One 66×66 texture per chunk (with a border), uploaded only when on screen.
- **Terrain change visual** [48]: a block rises or sinks over `TERRAIN_TWEEN_MS` of sim time, only if the cell is visible in both views; otherwise it swaps instantly.
- **Flag look** [44] (signed off in the flag2 prototype):
  - A thin ground ring (Cell anchors on a known cell only), a light beam in the Faction colour, and above it a spinning hexagon coin.
  - The coin is a solid frame around a see-through pane, with a flat kind symbol on both faces: Attack = sword with a flat handle, Guard = heater shield with a rim, Persuade = speech bubble, Explore = eye.
  - The coin hovers 2.5 above the floor, on unit anchors too, where there is no ring.
  - Not drawn: assigned count, assigned-unit marks, volume.
  - It appears as a ghost at once and turns solid when confirmed. Fade in and fade out are the same animation reversed (between 40 % and full size, 350 ms), for every cause. Flags are drawn in their Faction colour with no blend.
- **Look values** (block height, `DIM`, fade timings, Corpse timings, coin geometry) come from the prototypes in the Map's `prototypes/` folder, which are the reference for anything prose leaves open.

### Named constants

Engine constants live in code, and tests read them rather than assert their values:

- SimCore: `TICK_MS`, `MAX_STEP`, `PROBE_STEP`, `ALIGN_SAFETY`, `BLOCKED_REPATH_TICKS`, `FLAG_ROAM_RANGE`, `HASH_INTERVAL`, the steering `K`.
- Renderer: `ROTATE_DURATION_MS`, `ZOOM_MIN`, `ZOOM_DEFAULT`, `ZOOM_MAX`, `CONVERSION_TWEEN_MS`, `MORPH_TWEEN_MS`, `TERRAIN_TWEEN_MS`, `NEUTRAL_COLOUR`, `DIM`, `HOP_K`, `HOP_MIN`, `HOP_MAX`, `HOP_STRIDE`.

## Testing Decisions

- **The test catalogue in [33](../babylon-rts-spec/issues/33-testing-strategy-scope.md) is authoritative.** Every `T<ticket>.<n>` entry needs a passing test whose name contains its ID. A ticket built from this spec names the catalogue IDs it satisfies. IDs are never renumbered or reused.
- **Done bar:**
  - every catalogue ID passes;
  - SimCore has 100% line and branch coverage, enforced by Vitest v8 coverage thresholds, with any exclusion an inline ignore comment with a reason;
  - the Renderer has no coverage gate.
- **What makes a good test:**
  - it tests external behaviour through the highest seam that can express it;
  - SimCore assertions use exact integers;
  - it never asserts the literal value of a tunable constant or samples of an easing curve;
  - it tests our contract, not Babylon's or Vitest's;
  - where a brute-force predicate is the spec (broad phase, Line of sight, Dijkstra), it is the oracle;
  - every random input is seeded, and a failure prints its seed.
- **Seams (confirmed):**
  1. **Match**: `createMatch(registry, level, config, seed)` → `step` → `factionView` / `observerView`, with fixture UnitTypes on tiny fixture Levels. Used by the Scenario and Property layers. This is the primary seam for everything in SimCore.
  2. **CLI process**: `runCli(argv, registries)` through the test-only entry, spawned as a real process. Used by the Harness layer for exit codes, signals, files and child processes.
  3. **Renderer fed Faction views**, wall-clock time and input events. Pure logic (camera maths, Facing, colour table, tweens, chunk dirtying, fog `k`) is tested in Node; anything needing WebGL2 runs in Chromium (SwiftShader).
  - Below the Match seam, Unit-layer tests exist only for the pure predicates and oracles the catalogue lists: Cell derivation, collision predicates, Line of sight, view construction, single `Behaviour.update`.
- **Layers and placement:** Unit, Scenario, Property, Harness, Renderer. An entry goes in the lowest layer that can express it. Spawning a process makes it Harness; stepping a Match in-process makes it Scenario.
- **Tooling:**
  - Vitest 4 in one config split into projects: `unit`, `scenario`, `property`, `harness` and `renderer-node` run in Node; `renderer-browser` runs in Browser Mode through Playwright, Chromium only.
  - fast-check through `@fast-check/vitest`, at the default 100 runs.
  - One `npm test` runs everything plus the coverage gate on every push. No tiers.
- **Fixtures:**
  - a fixture UnitType registry (inert blocker, scripted mover, configurable radius, weight and sight);
  - a world builder from grid strings (`'..#.'`, where string k is X = k and character m is Z = m), which feeds the real view-construction function;
  - a test CLI entry with fixture AIs (throw, reject, hang, out-of-order resolution, native crash) and test Recorders.
- **Cross-environment:** one test runs a fixed config for ~1000 Ticks in a Chromium Worker and in Node and compares checkpoint hashes (T33.1). Another checks that game speed and pause leave hashes unchanged (T45.1).
- **GPU checks** sample pixels at computed screen points and assert relations, not exact RGB. There are no screenshot goldens.
- **Behaviour contract suite** (T33.2) and the Trait and Doctrine direction properties (T42.7, T42.8, T42.9) run over every UnitType in the game registry, so new types are covered automatically.
- **Prior art:** none in the repo (greenfield). The Map's HTML prototypes are the visual reference for Renderer pixel checks.

## Out of Scope

- Win, lose and draw logic, and match-end rules, apart from the Crown's [59]. They are game content. Without crowns, a Match ends only by `maxTicks` or an end predicate.
- The AI Player's decision-making strategy. Only the plug-in interface is in scope.
- Level authoring or procedural generation tooling. Levels are external JSON input.
- **Deferred until the first playable prototype** (open tickets in the Map; the engine ships their contracts only):
  - Tech tree contents and the Tech decision input format [53];
  - Doctrine parameter sets, Flag volumes and the `flagQuota` formula [54];
  - Neutral → faction Conversion and direct capture, which the Persuade Flag's real effect depends on [52];
  - Tech-modified `weight` and `collisionRadius` [51], blocked by 53.
- **Human input UI**: placing and removing Flags (cursor, invalid-placement feedback), Doctrine and Tech controls, minimap, labels, selection markers and private own-unit overlays [44], [29], [24]. Camera controls are in scope, and so is the Crown's input: Selection, the right-click move and the end screen [59].
- A Doctrine change-rate limit (accepted as an AI speed edge; fallback: a per faction × UnitType cooldown) [43].
- Chunk diffs on the wire, unit ghosts in fog, and `lastSeenTick` [47], [26], [48].
- Alliances; engine-side combat (damage only through Behaviour Effects); a customisation hook on UnitTypeVisual beyond `motion`; asset files.
- Performance and throughput benchmarks.

## Further Notes

- **Contracts without content.** Recruitment needs a `flagQuota`, Flags need volumes, Doctrine needs a shape, and Tech state needs contents, all of which the Map deferred to after the first prototype. The engine implements the contracts (Doctrine shape declared per UnitType, Quota derived from volume and army size, Tech state as opaque plain data that clamps on change). Placeholder content must be marked provisional, so that [53]/[54] can replace it without engine changes.
- **The game registry has no defined roster yet.** The Behaviour contract suite and the direction properties run over "every game UnitType", and T27.2 names four shapes (ball, cube, pyramid, d20). A minimal starter roster is needed for those tests and for a watchable AI-vs-AI browser Match. Its Behaviours and numbers are provisional game content, not engine decisions.
- **Without the input UI** (out of scope), the browser build shows AI-vs-AI Matches and Replays from one Faction view or the Observer view. A human Player bound with `?play=<factionId>` can steer only its Crown [59].
- **Decision ticket index** (the Map's `issues/` folder): [13] coordinates, [14] Grid, [15]/[16] camera, [17]/[18] UnitType and Unit, [19] movement, [20]/[21] collision, [22] Behaviour, [23] factions, [24] colours, [25]/[26] fog, [27] fill rendering, [29] meshes, [30] Worker boundary, [31] harness, [32] batch, [33] tests, [34] pathfinding, [35] Morph/Spawn, [37] views, [39] hop/roll, [40] Corpse, [41] terrain rendering, [42] Traits, [43] Doctrine rate, [44] Flags, [45] tick rate, [46] starting units, [47] view size, [48] terrain change, [49] Effects, [50] make-way pattern, [59] the Crown. Superseded: [09], [10] (by 19/21), [28] (moot).
