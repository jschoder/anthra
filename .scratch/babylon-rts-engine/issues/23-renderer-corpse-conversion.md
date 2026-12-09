# 23 — Renderer: Corpse & Conversion blend

**What to build:** A unit the Player saw die leaves a Corpse: its fill drains over 500 ms, it waits 1 s, then sinks below the floor over 1500 ms while greying out, timed in sim time so pause and game speed apply. A converting unit blends from its old to its new Faction colour.

**Blocked by:** 09, 12, 15

**Status:** done

Reference: [spec](../spec.md) § Renderer (Corpse, Faction colour). Map decisions 24, 40; prototype `terrain.html`.

- [x] Corpse only for units the viewer had on screen, triggered by the view's `deaths` list; it keeps drawing if its cell goes into fog; blocks nothing
- [x] Sink `y = −k²` to below the floor, greying to lit floor (shadow included); a unit dying mid-hop sinks from its hop height once 22 exists
- [x] Conversion blend over `CONVERSION_TWEEN_MS`; a second Conversion mid-blend restarts from the shown colour; a unit drawn for the first time gets no blend
- [x] Renderer-node tests for the Corpse timeline: drain, wait and sink endpoints in sim time
- [x] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T24.6, T24.7, T24.8

## Implementation notes

- **Decisions made here (open to the user's review):**
  1. **`CONVERSION_TWEEN_MS` = 500**, a tuning value ([24] leaves it open). It has not been seen on screen. The blend is linear in the sRGB components, in wall-clock time.
  2. **Sim time is counted in views.** Each view is one Tick, because the Worker posts exactly one per Tick.
     - The drawn Tick is `newest − 1 + t`, with 09's `t`. A Corpse's age is `(drawnTick − deathTick) × TICK_MS`.
     - `RendererView` gains no `tick`. If views are ever coalesced, this breaks silently.
  3. **The hold point is the first frame at or after the death Tick.** That frame's hop Y and Slosh are held, at the deaths entry's Position. The Heading is the entry's.
  4. **The held Slosh drains with the fill**: its tilt is scaled by the same share, so it stays within `min(f, 1−f)`. [40] freezes only the hop and Heading, so this rule is new.
  5. **The look is the prototype's `greyFloor`:**
     - the drain is linear;
     - `grey = min(1, k / CORPSE_GREYED)`, with `CORPSE_GREYED` = 0.5, so the grey is complete half way through the sink;
     - the shell is `max(shade(mix(EMPTY, LIT_FLOOR, grey)), LIT_FLOOR · grey)` at opacity `0.25 · (1 − k)`;
     - the shadow is dithered by `1 − k`, as Babylon's soft transparent shadows are.
  6. **Shadow through a `ShadowDepthWrapper` on the solid material.**
     - Living units' shadows now go through the unit shader too. They are still the full silhouette (T27.7).
     - `#ifdef SM_FLOAT` marks the depth pass. Babylon defines it only there.
  7. **`LIT_FLOOR` = `litFromAbove(FLOOR_COLOUR)`**, built from the scene's light constants (sky + sun · sin elevation), as in the prototype. A change to the light model outside those constants would drift. The greying test would catch it.
  8. **A Corpse is dropped once its age reaches `CORPSE_MS`.** The k = 1 frame is never drawn, and is invisible anyway.
  9. **"Blocks nothing" needs no code.** The sim has already removed the unit. A Corpse is in the frame's unit list, so `unitAt` can find it. A dying Flag keeps its last place, so that changes nothing.
  10. **`ViewIntake.receive(view, now)` takes `Pick<RendererView, 'units' | 'deaths'>`**, as the terrain and Flag intakes take the view.
  11. **No sorting, accepted.** A fading Corpse's shell differs from the others in colour and opacity, so where shells overlap, draw order shows slightly. The comment in `units.ts` says so.
  12. **Named constants:** `CONVERSION_TWEEN_MS` is in `factionColour.ts`; `CORPSE_DRAIN_MS`, `CORPSE_WAIT_MS`, `CORPSE_SINK_MS`, `CORPSE_GREYED` and `CORPSE_MS` are in `corpse.ts`. spec.md's list was not amended, as in 21 and 22.
- **Structure:**
  - `src/renderer/corpse.ts` (pure): the constants, and `corpseAt(age)` → `{ fillLeft, sink }`.
  - `RendererView.deaths`, passed through from the Faction and Observer views.
  - `viewIntake.ts`:
    - per-unit state gains `blend` (from colour, factionId, since) and `corpse` (deathTick, fill, held);
    - `receive` turns a known unit in `deaths` into a Corpse, which survives later views until its sink ends;
    - a first-drawn unit's blend starts at −∞, so it shows its colour exactly.
  - `DrawnUnit.sink`, written to a fourth thin-instance buffer, `unitSink` (`INSTANCE_SINK_STRIDE` = 1).
  - `scene.ts` `litFromAbove`; `terrainMesh.ts` exports `FLOOR_COLOUR`.
- **Tests:**
  - Renderer-node, `viewIntake.test.ts`:
    - › "Conversion blend": **T24.6**, **T24.7**, **T24.8**;
    - › "Corpse":
      - drain, wait and sink endpoints in sim time, whatever later views show;
      - pause and game speed: drawn at each view's arrival, a Corpse is the same at 1×, 2× and ⅓×, and holds with no new view;
      - first seen at death: no Corpse;
      - dying mid-hop: held at the hop height it had at death, the Slosh within `min(f, 1−f)`, sinking from `h`.
    - The sink is sampled at `y = −k²` for k = 0.25, 0.5 and 0.75. [40] fixes that formula, so it is not a tuning curve (as 22's arc).
  - Chromium, `units.test.ts`:
    - `CORPSE_GREYED` into its sink, the shell is invisible over a lit, unshadowed floor;
    - half way, the shadow darkens 20–80 % as much as at sink 0;
    - at sink 1 nothing is drawn, over lit floor and over remembered floor.
  - `rendererView.test.ts`: `deaths` passes through. `drawnUnit.test.ts`: the sink buffer joins the untouched-slot check.
  - Mutation checks run by hand, each caught:
    - shader: no `max` (shell darker than the floor), no alpha fade, no shadow dither, no wrapper;
    - intake:
      - wall-clock age;
      - hold recomputed every frame;
      - hold taken at the last frame alive;
      - tilt not drained;
      - fill from the deaths entry;
      - blend restarting from the old faction's colour;
      - a Corpse's `from` not shifted;
      - deaths making Corpses for units never seen;
      - a first-drawn unit blending.
  - Full suite passes. The web build bundles.
- **Limitations and follow-ups:**
  - **Game speed** (09's note): at 2× the drawn Tick jumps half a Tick at each view, so Corpses step as units do. The fix is the same: pass the Tick's wall-clock length.
  - The grey at intermediate k has no pixel test, only at `CORPSE_GREYED` and at 1.
  - The demo has no units (26), so none of this has been seen on screen.
  - **Review leftovers:**
    - `colourAt` is a third inline `mix` (`flagIntake.ts`, `fog.ts`);
    - `writeInstance` now takes four buffers (22's data clump, grown);
    - `litFromAbove` repeats the light model that `createScene` builds;
    - `Blend` and `colourAt` live in the intake, while the Corpse has its own module.
