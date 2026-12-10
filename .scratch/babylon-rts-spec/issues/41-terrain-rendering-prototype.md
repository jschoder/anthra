# Terrain rendering (prototype)

Type: prototype
Status: answered (look values tuned 2026-12-05)

## Question

How is the map drawn? This ticket covers terrain only, with the unit look settled in [27](27-fill-rendering-technique.md).

The user's direction:
- matte anthracite without much structure;
- Blocking cells ([21](21-collision-unit-vs-height1-cell.md)) drawn as raised blocks over a lower, walkable floor, with vertical block faces between them;
- some lighting, and maybe shadows, to make it look good;
- no bright blocks, because colour belongs to units only ([24](24-faction-color-config.md)).

## Starting point (from the prototype used in 27)

The [prototypes/tea-light-fill.html](../prototypes/tea-light-fill.html) map was tuned alongside the unit look on 2026-11-30:
- **Colours:** floor `#3a3d42` × 0.8, block tops and faces `#43464c` × 1.2. Both are plain matte, with no grain texture (a grain normal map was tried and dropped).
- **Lights:** a hemispheric light at 0.42, plus a sun at 35° elevation, direction 195, following the camera facing. The sun casts shadows with PCF (strength 0.45), and both blocks and units cast them.
- **Side light:** a horizontal light from screen-left at intensity 0.1. It follows the camera and separates the two visible block faces the way unit faces are separated. Floor and block tops face up, so it doesn't change them.

## Known issues to solve

- **Seams on block faces:** blocks are built from one box per cell, so hairline seams show at cell boundaries on lit faces. Build blocks from their outer faces only, for example by merging runs of cells or emitting only faces that border a non-Blocking cell.
- **Stripes on block tops:** fine diagonal stripes, the shadow-map artefact known as "shadow acne". Tune the shadow bias.
- How blocks read at the 4 facings, and whether the side light should stay this subtle.
- Fog drawing on terrain (unexplored, explored, visible) is [30](30-sim-render-module-boundary.md)'s call. This ticket only needs to leave room for it.

## Inherited from 30

- Terrain geometry is built from the view's Terrain memory, never the Grid. Unexplored cells have no geometry and stay background void ([30](30-sim-render-module-boundary.md)).
- A per-cell fog texture (width × depth, one channel) is uploaded each tick from the visible mask. The terrain shader dims explored-but-not-visible cells by it. _(Amended below: per-chunk textures fed from Terrain memory and the visible mask.)_
- **Decide here:** the dim level, edge softness, and whether the fog tweens between ticks. Geometry has to be rebuilt when Terrain memory changes, so build it with that in mind.

## Answer

Grilled on 2026-12-05. The user expects maps far beyond 256 × 256, so everything below scales by chunk and by screen, never by map size. Prototype: [prototypes/terrain.html](../prototypes/terrain.html).

**Geometry**
- **One height.** Every Blocking cell (Height ≥ 1) is drawn as the same raised block. Height tiers wait for a ticket that adds them.
- **Block height is tuned in the prototype** (candidates 1.0 and 0.5). A block face of height `h` hides the floor up to `h` cells behind it, measured perpendicular to the face (camera elevation 35.26°, corner-on). At 1.0, a 1-cell corridor behind a face shows no floor from that Facing.
- **Face rule.** A block gets a side face wherever its neighbour has no block drawn. Only explored, in-bounds Blocking cells have blocks, so unexplored and off-map neighbours get faces too. The Renderer never reads the sim's off-map sentinel. Faces are per-cell-edge quads on exact integer coordinates. There are no internal faces, which removes the seams. Merging runs is only needed if seams persist.
- **Floor** is a quad on each explored non-Blocking cell. Unexplored and off-map cells draw nothing and show the background (void).
- **Nothing below ground is drawn.** The unit shader discards fragments below world Y = 0, with a tiny epsilon so the unit's own base face survives. With the floor only on explored cells, the floor alone can't hide what sinks below it near a void edge ([40](40-death-visual-sink.md)). _(Since [55](55-death-visual-ascend-prototype.md) no Corpse sinks. The clip stays.)_
- **The floor is pushed back in depth** (polygon offset). Found in the prototype: a unit standing on the floor shows its inner base face through its see-through empty part, because 27's fill surface is drawn from the inner back faces. That face lies exactly on the floor and z-fights with it. 27's prototype hid this, because its unit hops.

**Rebuild**
- The terrain is split into `TERRAIN_CHUNK` × `TERRAIN_CHUNK` chunks (64 × 64), one mesh each. A chunk is rebuilt when a cell in it changes in Terrain memory, or becomes explored.
- Faces depend on neighbours, so a change on a chunk's border also dirties the neighbouring chunk.
- Measured in the prototype on a 1024² map (headless Chromium, software GPU, 2026-12-05): about 0.9 ms per chunk rebuild, 232 ms to rebuild all 256 chunks, and about 10 ms at most per tick while exploring.

**Fog**
- **Dim toward void.** The terrain colour is `mix(lit, VOID, k)`, with a fog amount `k` per cell: unexplored `1` (exactly void), explored `DIM`, visible `0`. `DIM` is tuned in the prototype. `k` comes from Terrain memory and the visible mask, not the visible mask alone.
- **Edge softness: bilinear.** `k` is sampled with linear filtering at the fragment's world X/Z, so each boundary ramps over ±0.5 cell. Block faces sample just inside their own cell. The explored→void edge softens with it, which hides the floor geometry's hard edge.
- **Tween: by the view interpolation.** `k` is lerped between the last two views with the same `t` that units use ([30](30-sim-render-module-boundary.md)). A newly explored cell fades in from void, because its previous `k` was 1. Geometry follows the newest Terrain memory, so a remembered block that turns out to be gone disappears at once. This is accepted. _(Amended below: the fog fade time is 600 ms, longer than a tick, so fog no longer uses `t`.)_
- **Per-chunk fog textures.** Each chunk has a 66 × 66 two-channel texture (previous and newest `k`), with a 1-texel border copied from the neighbouring chunks, so bilinear sampling is seamless across chunk edges. Only on-screen chunks are uploaded each tick, plus a chunk once when it comes into view. The Renderer keeps the full `k` arrays on the CPU. This avoids GPU texture size limits, and the upload cost follows the screen, not the map.

**Shadows**
- One sun shadow map (2048), whose orthographic extents are fitted every frame to the camera's visible ground area plus a margin for off-screen casters (about 1.5 × block height), snapped to whole shadow texels so the shadows don't shimmer while panning. Zoom is capped ([15](15-camera-projection-framing.md)), so shadow sharpness doesn't depend on map size.

**Words.** In Renderer prose a Blocking cell is drawn as a *block* with a *block top* and *block faces*, and an explored non-Blocking cell as *floor*. "Wall" and "upper layer" are not used ([CONTEXT.md](../CONTEXT.md): Blocking cell). Never-seen cells are *unexplored*, not "hidden".

**Tuned values** (the user, in the prototype, 2026-12-05):

| Value | Chosen |
|---|---|
| Block height | 1.0 |
| Floor colour | `#3a3d42` × 0.8 |
| Block colour | `#43464c` × 1.2 |
| Side light | 0.1 |
| `DIM` | 0.5 |
| Fog fade time | 600 ms |
| Shadow strength | 0.45 |
| Shadow bias | 0.00005 |
| Shadow normal bias | 0 |

The user reported no seams or shadow acne at these values.

**Fog fade time** (user input, 2026-12-05: cells shown or hidden should visibly fade). A one-tick lerp (200 ms at 5 ticks per second) reads as a jump. The prototype therefore has a fade time that can outlast a tick: each tick, a cell still fading restarts from the `k` it shows now. At a fade time of one tick or less, this is exactly the tween by `t` above. The chosen 600 ms is three ticks at 5 ticks per second, so this amends the tween. _(Amended by [45](45-sim-tick-rate.md): the rate is 10 ticks/s, so 600 ms is 6 ticks. The rule is unchanged.)_ The Renderer keeps a list of fading cells, and fog uses its own fade progress (time since the last tick ÷ fade time) instead of `t`.

**Amends:** [30](30-sim-render-module-boundary.md) (fog texture source and layout), [26](26-fog-state-representation.md) ("hidden" → "unexplored"). [40](40-death-visual-sink.md) inherits the Y < 0 clip. CONTEXT: **Explored cell** gets "hidden" on its Avoid list.

## Testing Decisions

Moved to [33](33-testing-strategy-scope.md#catalogue) as `T41.*`.

## Out of Scope

- Height tiers (Height ≥ 2 drawn differently).
- How runtime terrain change looks (map.md: runtime terrain change). _(Resolved by [48](48-runtime-terrain-change.md): a rise or sink tween. See "Amended by 48".)_
- The size of the full view posted every tick on huge maps: [30](30-sim-render-module-boundary.md), noted in map.md. _(Resolved by [47](47-view-size-huge-maps.md): full views stay, sized for 1024².)_

## Amended by 48

[48](48-runtime-terrain-change.md): a terrain change the viewer saw (the cell is visible in both views) tweens the block top over `TERRAIN_TWEEN_MS` of sim time. Every other change swaps instantly. The terrain shader also discards world Y < 0.
