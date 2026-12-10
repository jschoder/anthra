# 28 — Renderer: rising Corpse

**What to build:** Replace 23's sinking Corpse with the rising one from Map decision 55. A unit the Player saw die shows fill 0 at once. It waits 200 ms, then over 1600 ms it rises 1.2 cells, stretches up to 4× its height, and noise erodes its shell top first. It pales toward mist, then fades out with its shadow. Every Corpse varies a little, seeded by its UnitId. It is still timed in sim time, so pause and game speed apply.

**Blocked by:** —

**Status:** done

Reference: Map decision [55](../../babylon-rts-spec/issues/55-death-visual-ascend-prototype.md), which amends 40. The prototype is [death.html](../../babylon-rts-spec/prototypes/death.html), variant A (`#lift`), and it opens on the chosen values. It is the reference for anything below that is unclear: `kill`, `corpseTime`, `bodyAt`, `stretchAt`, `drawCorpse` case `'lift'`, and the unit shader. It supersedes [spec](../spec.md) user story 18 and § Renderer › Corpse. spec.md is not amended, as in 21–23.

- [x] No drain: from the death Tick the Corpse shows fill 0, so its Slosh is 0 too (T39.5's clamp).
- [x] Per-Corpse wait and rise, then the Corpse is dropped. Sim time, as before.
- [x] Rise, drift, sway, spin, roll and vertical stretch in the instance matrix. A unit dying mid-hop rises from its hop height.
- [x] Unit shader: erosion in the colour and shadow passes, the shell paling toward mist, the fade, and normals correct under the Y stretch.
- [x] Per-Corpse values from the UnitId: the same picture in a replay.
- [x] Grey-out to lit floor removed.
- [x] Catalogue tests pass, named by ID: **T55.1–T55.5** ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)). T55.5's "fainter" is tested at the same stretch: see decision 1 below.

## Values

`corpse.ts`. The drain, sink and grey-out constants go: `CORPSE_DRAIN_MS`, `CORPSE_SINK_MS`, `CORPSE_GREYED`.

| Constant | Value |
|---|---|
| `CORPSE_WAIT_MS` | 200 |
| `CORPSE_RISE_MS` | 1600 |
| Rise height `H₀` | 1.2 cells |
| Rise curve | `e = k²` |
| Stretch `S₀` | 3 |
| Wind | 0.25 cells, world direction `normalise(1, 0, 0.35)` |
| Erode order | 0.45 (top first) |
| Noise scale | 2.2 |

## Per-Corpse values

Drawn from the UnitId, for example with `keyedDraw` from `src/sim/rng.ts` under a key of the Renderer's own. Each is uniform:
- `durR`, `waitR`, `hR`, `stR`, `spin` and `tiltR` in [−1, 1];
- `driftA` and `swayP` in [0, 2π);
- `driftR` and `seed` in [0, 1);
- `swayF` in [1, 2.5) and `swayR` in [0.3, 1).

## Timeline

`age` is the Corpse's sim-time age, as in 23.
- `wait = max(0, 200 + 200·waitR)` ms
- `rise = 1600 · (1 + 0.2·durR)` ms
- Rise progress `k = clamp((age − wait) / rise, 0, 1)`.
- The Corpse is dropped at `age = wait + rise`.

## Body at k (instance matrix)

- **Base height:** `y = h + H·e`, with `H = 1.2·(1 + 0.25·hR)` and `h` the hop height held at death.
- **Horizontal offset:** `(dir(driftA)·0.45·driftR + wind)·e + perp·sway`, where:
  - `perp = (−sin driftA, cos driftA)`;
  - `sway = 0.08·swayR·sin(2π·swayF·k + swayP)·k`.
- **Turn:** `yaw = Heading at death + spin·(π/2)·k`, and a roll of `0.2·tiltR·k` about the mesh's local Z axis.
- **Scale:** `(r, r·sy, r)`, where:
  - `r = collisionRadius / 1000`;
  - `sy = 1 + 3·(1 + 0.25·stR)·e`, a stretch up from the base.

## Shader

`p` is the mesh-space position, and `h = p.y / meshHeight`.
- **Erosion progress:** `kE = clamp((k − 0.1) / 0.9, 0, 1)`.
- **Erosion order:**
  - `q = p·2.2 + 3·seed·(17.1, 31.7, 23.3)`;
  - `n = clamp((0.65·vnoise(q) + 0.35·vnoise(2.03·q + 7.7) − 0.2) / 0.6, 0, 1)`;
  - `e = mix(n, 1 − h, 0.45)`.
  - `vnoise` is the prototype's `NOISE_GLSL`: smoothstep value noise over a hash-without-sine lattice.
- **Discard** where `kE > 0 && e < 1.1·kE − 0.05`. This runs before the `SM_FLOAT` block, so the shadow erodes too.
- **Shell colour:** `mix(EMPTY, MIST, 0.5·kE)` with `MIST = #f3f2ef × 0.95`. Opacity is `EMPTY_OPACITY · fade`, with `fade = 1 − smoothstep(0.9, 1, k)`.
- **Shadow:** discard where `dither ≥ fade`. This replaces `1 − sink`.
- **Normals:** `normalize(mat3(finalWorld) · (normal / s²))`, with `s` the per-axis scale (the lengths of the matrix's first three columns). Living units are scaled uniformly, so they don't change.
- No rim and no faction tint: the chosen values are 0.
- The Y < 0 clip stays, as in the prototype.

## Notes

- A unit dying mid-Morph keeps its dithered cross-fade. Both meshes erode with the same values.
- The hold point is unchanged (23 decision 3): the first frame at or after the death Tick, with its hop Y and Heading.
- `litFromAbove` and `LIT_FLOOR` only served the grey-out. Drop them unless something else uses them by then.
- No sorting, as before (23 decision 11). A rising Corpse overlaps more shells, which decision 55 accepts.

## Tests

- Replace these in `viewIntake.test.ts` › Corpse:
  - "drains, waits, then sinks below the floor": becomes T55.1 and T55.3;
  - "dying mid-hop … sinks from it": becomes a rise from `h`.
- Keep pause and game speed, and first seen at death.
- Replace both sink tests in `units.test.ts` ([L457](../../../test/renderer-browser/units.test.ts#L457), [L469](../../../test/renderer-browser/units.test.ts#L469)) with T55.4 and T55.5.
- T55.2 is a node test over the per-Corpse values.

## Implementation notes

- **Decisions made here (open to the user's review):**
  1. **T55.5's "fainter" is read at the same stretch, as T55.4 is.** At k = 0.5 the stretched body casts a longer shadow, so its total darkening is above its k = 0 value for every shape (Ball +37 %, Pyramid +90 %). Against the same pose and stretch with no erosion it is 6–27 % fainter. Read literally against k = 0, it only holds from k ≈ 0.7 (0.8 for the Pyramid). Suggestion: amend T55.5 in the catalogue to "fainter than at the same stretch, uneroded". The catalogue is not changed here.
  2. **The roll about the mesh's local Z is the DrawnUnit field `lean`**, because Roll is a Motion in CONTEXT. Its per-Corpse value keeps the ticket's name, `tiltR`.
  3. **DrawnUnit's `sink` becomes four flat fields:** `rise` (k), `seed`, `lean` and `stretch`. A living unit has 0, 0, 0 and 1, so every unit goes through one draw path with no branch. The shader gets k and the seed as one `unitCorpse` vec2, and computes erosion progress and fade itself.
  4. **Variation:** `corpseVariation(id)` takes draws 0–11 of `keyedRng(55, id)`, each `draw / 2³²` scaled to its range. 55 is the Renderer's own key, after this decision. These draws never reach the sim, so they need no `RngPhase`.
  5. **Spin and lean follow the engine's conventions,** not the prototype's: spin turns the binary-angle Heading (`spin · HEADING_STEPS/4 · k`, unwrapped, since only cos/sin read it), and lean is Babylon's `RotationZ`. Both ranges are symmetric, so this looks the same.
  6. **In its last Tick alive a Corpse already goes through `corpseAt` at k = 0.** That is the same as a living unit, except its seed is set, which shows nothing before erosion starts.
- **Structure:**
  - `corpse.ts`: the constants (`CORPSE_WAIT_MS`, `CORPSE_RISE_MS`, `CORPSE_RISE_HEIGHT`, `CORPSE_STRETCH`, `CORPSE_ERODE_ORDER`, `CORPSE_NOISE_SCALE`, wind private), `corpseVariation`, `riseAt` (k, or null once dropped) and `corpseAt` (the body at k). The spin, sway, drift and roll factors stay inline, as in the formulas above.
  - `drawnUnit.ts`: the new fields, `INSTANCE_CORPSE_STRIDE`, and the matrix: scale `(r, r·sy, r)`, then lean, then Heading, then the move.
  - `units.ts`: `NOISE_GLSL` (the prototype's, verbatim), `erodeOrder`, the discard before `SM_FLOAT`, mist, fade, the shadow's `dither ≥ fade`, and normals over the per-axis scale squared.
  - `viewIntake.ts`: the Corpse holds its variation, and shows fill 0 from its death Tick, so the T39.5 clamp makes its Slosh 0.
  - Removed: `CORPSE_DRAIN_MS`, `CORPSE_SINK_MS`, `CORPSE_GREYED`, `CORPSE_MS`, the old `corpseAt(age)`, `litFromAbove` and `LIT_FLOOR`. `FLOOR_COLOUR` is no longer exported. The `HOP_MAX` comment lost its sink reason.
- **Tests:**
  - **T55.2** (`test/renderer-node/corpse.test.ts`): 500 UnitIds, asked twice in either order. Each value is in its range and reaches both ends of it.
  - **T55.1** and **T55.3** (`viewIntake.test.ts` › Corpse) scan 8 UnitIds every 0.25 ms, black box. T55.1 checks: last fill in the last Tick alive; fill 0 and Slosh 0 from the death Tick; held as it died until its own wait; wait ≤ 400 ms; rise in 1280–1920 ms; dropped after; waits and rises differ. T55.3 checks: `y / k²` and `(stretch − 1) / k²` are one constant over k (to within 1 %), within H's and S's ranges.
  - Mid-hop: waits at h, then `y − h` equals the same UnitId's rise from the floor. Pause and game speed, and first seen at death, are kept.
  - `drawnUnit.test.ts`: properties for stretch (taller from the base, no wider) and lean (the top tips along the front, the side stays), and the `unitCorpse` data.
  - **T55.4** and **T55.5** (`units.test.ts`, every shape, `corpseVariation(1)`) replace both sink tests and the grey-out test. T55.5 compares the same frame with and without shadows. Its centre lies 2–3× farther from the death position at k = 0.5.
  - **Normals:** a Pyramid at stretch 2 shades within 2 levels of a Pyramid built twice as tall, at Facings 0 and 1.
  - Mutation checks, run by hand; each was caught:
    - normals transformed without the scale: the normals test;
    - erosion skipped in the shadow pass: T55.5.
  - Looked at in Chromium: four shapes at k = 0 to 0.85 erode top first, stretch, and cast holed shadows that move off as they rise.
  - Full suite: 63 files, 822 passed, 1 expected fail ([27](27-unit-wedge-liveness.md)'s). It ran before the review's naming and comment fixes. After them, renderer-node and `units.test.ts` were run again and pass.
- **Limitations and follow-ups:**
  - Drift, wind, sway and spin have no test of their own beyond T55.5's "farther", and erosion mid-Morph is untested. `writeInstance` gives both meshes the same values.
  - The fades of the shell and shadow (over the last tenth) are mostly hidden by erosion, which has removed almost everything by k = 0.9. No test isolates them.
  - T55.4's margin is small for the Pyramid: 2 % fewer pixels at k = 0.5. A see-through pixel stays covered while any layer of the shell is left.
  - The fill-surface normal (`vSurfaceW`) still ignores the Y stretch. A Corpse has fill 0 and never shows it.
  - **Review leftovers:**
    - `DrawnUnit.seed` shares a word with the Match seed;
    - `tiltR` drives `lean`, though "tilt" is the Slosh's word;
    - every instance attribute appears at six sites in `units.ts` (as before).
