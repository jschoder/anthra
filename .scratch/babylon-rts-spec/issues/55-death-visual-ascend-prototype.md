# Death visual: rising into fog (prototype)

Type: prototype
Status: answered (variant A picked and tuned 2026-12-10)

## Question

User, 2026-12-10: the Corpse sinks into the floor ([40](40-death-visual-sink.md)). Try the opposite: the unit dissolves into the sky, almost like a soul dissolving into fog. The animation must not be identical from unit to unit, only slightly varied. It is only a visual effect, so it need not be exactly reproducible.

## Inherited

- [40](40-death-visual-sink.md): a Corpse is Renderer-only and is drawn only for a unit the viewer saw alive. Its fill drains over 500 ms, then it waits 1 s, then comes the effect (until now a 1500 ms sink with grey out to lit floor). Timing is in sim time. A Corpse keeps drawing in fog until it ends. A unit dying mid-hop freezes at its hop height.
- [41](41-terrain-rendering-prototype.md): the unit shader discards world Y < 0, which hid the sink. A rising Corpse doesn't need that clip.
- Unit look ([27](27-fill-rendering-technique.md)): faction-coloured fill under a see-through milky shell. Edges of lines get only a 1-pixel gradient ([40](40-death-visual-sink.md)). After the drain, only the shell is left: a pale ghost.

## Research (2026-12-10)

- **Noise-threshold dissolve:** discard fragments whose noise is below a progress value, and colour a thin band just above it as an emissive edge ([Codrops](https://tympanus.net/codrops/2025/02/17/implementing-a-dissolve-effect-with-shaders-and-particles-in-three-js/), [Game Developer](https://gamedeveloper.com/programming/the-great-disappearing-act-creating-dissolve-vfx-with-unity-surface-shaders)). 3D noise instead of a texture keeps it seamless across shapes ([SphereDissolve](https://www.github.com/AdultLink/SphereDissolve)).
- **Directional dissolve:** add a geometric term such as `dot(vertex − point, direction)` to the noise, so the dissolve sweeps in one direction ([Game Developer](https://gamedeveloper.com/programming/the-great-disappearing-act-creating-dissolve-vfx-with-unity-surface-shaders)).
- **Disintegration particles:** particles appear only in the dissolve edge band and drift up with per-particle random speed, sway and spin ([Codrops](https://tympanus.net/codrops/2025/02/17/implementing-a-dissolve-effect-with-shaders-and-particles-in-three-js/)).
- **Rising soul as a game convention:** Pikmin's spirits rise slowly and fade out. From Pikmin 2 on they take the dead Pikmin's colour (fan wiki, [Pikmin Wiki: Soul](https://pikminwiki.com/Soul)). That is the prototype's soul tint control.
- **Fog sprites:** soft particles fix the hard edge where a sprite cuts into geometry, worst for large fog sprites ([NVIDIA, Soft Particles](https://developer.download.nvidia.com/whitepapers/2007/SDK10/SoftParticles_hi.pdf)). The prototype's puffs start above the floor, so it does without a depth fade.

## Prototype

[prototypes/death.html](../prototypes/death.html). It opens on the chosen look, and the other variants stay in it. It uses the unit shader from `src/renderer/units.ts` (same Babylon version, 9.38.1), with the drain and wait from [40](40-death-visual-sink.md) kept. Switch with the bottom bar, the ← → keys or the hash `#lift`, `#wisp`, `#motes`, `#fog` or `#slices`.

| Variant | What carries the dissolve | Engine cost |
|---|---|---|
| A Lift and erode | the shell: it rises, and noise erodes it top first, with a 1 px rim | shader only |
| B Smoke wisp | the mesh shape: it stretches, pinches and sways upward, fading bottom up | vertex shader, needs subdivided meshes |
| C Mote drift | particles: each eroded spot releases a tiny cube that floats up | shader plus a particle batch |
| D Fog puffs | soft sprites: the shell swells and fades into rising fog puffs | billboard batch, breaks the 1 px edge rule |
| E Contour slices | cut copies of the mesh: horizontal rings rise apart, top fastest | band clip, N instances per Corpse |

**Stretch** (user, 2026-12-10): in every variant the body stretches vertically from its base as it dissolves. It follows the rise curve. B's own taper stretch adds to it.

**Variation:** each Corpse rolls duration (±20 %), wait (±200 ms), rise height (±25 %), stretch (±25 %), drift, sway, spin, roll, noise seed and its particle streams. The Variation slider scales all of them, and 0 makes every death identical.

In every variant the shadow detaches from the unit and slides along the sun direction as it rises. In the orthographic view this is the main cue that it is rising, not sliding up the screen.

## Points to settle

- Which variant, or which mix of them. _(A, see the Answer.)_
- Rise duration, height and curve. _(See the Answer.)_
- **Source of the variation:** `Math.random` at death (the prototype's), or a hash of the UnitId. The UnitId hash costs the same and gives the same picture in a replay. The user doesn't require that, so it's only a tie-breaker. _(UnitId, see the Answer.)_
- Sorting: shells are drawn unsorted (engine ticket [23](../../babylon-rts-engine/issues/23-renderer-corpse-conversion.md), decision 11). A rising, fading Corpse overlaps living units' shells more than a sinking one did, so the order may show more. _(Accepted as it is, as in the prototype.)_

## Answer (user, 2026-12-10)

**Variant A, Lift and erode**, built exactly as in the prototype, with these values:

| Value | Chosen |
|---|---|
| Fill drain | none: the fill shows 0 from the death on |
| Wait | 200 ms |
| Rise and dissolve | 1600 ms |
| Rise height | 1.2 cells |
| Rise curve | `y = H·k²` |
| Variation | 1 (the prototype's full ranges) |
| Vertical stretch | 3: the body is 4× its height at the end, on the same curve |
| Shared wind drift | 0.25 cells |
| Soul tint | 0 |
| Rim width | 0 |
| Erode order, noise scale | prototype defaults, 0.45 (top first) and 2.2 |

- **No drain.** The user: the drain was only there to see the fill visually. A unit is already at or near 0 when it dies, so the fill is set to 0 at once.
- **The variation comes from the UnitId**, not `Math.random`, so a replay shows the same Corpse.
- **Kept as seen in the prototype:**
  - the shell pales toward mist as it erodes;
  - the shell and its shadow fade over the last 10 % of the rise;
  - a unit dying mid-hop rises from its hop height;
  - the Y < 0 clip stays, though no Corpse goes below the floor any more.
- The rim and soul tint code is left out, since both are 0.
- Engine work: engine ticket [28](../../babylon-rts-engine/issues/28-renderer-rising-corpse.md).

**Amends:** [40](40-death-visual-sink.md) (look, timing and mid-hop), [39](39-unit-motion-visual-hop-roll.md) (the mid-hop Corpse and `HOP_MAX`), [41](41-terrain-rendering-prototype.md) (the clip's reason). CONTEXT: **Corpse** updated. Tests T55.1–5 in [33](33-testing-strategy-scope.md).
