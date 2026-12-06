# Faction/player color configuration

Type: grilling
Status: resolved

## Question

Define where and how each faction's color (e.g. orange as the initial default) is configured — per-match config, global defaults, or both — and how it's referenced by the fill rendering component.

## Inherited from 23

- Unblocked. Colour is Renderer-only and not part of SimCore's Faction record ([23](23-faction-ownership-model.md)).
- `FactionId` is an int: `0` = Neutral, players `1..N`, append-only. Neutral needs a colour too.

## Answer

**Term.** The canonical term is **Faction colour**, which replaces "player colour". A Player is the driver ([23](23-faction-ownership-model.md)), and the colour belongs to the Faction. [06](06-fill-rendering-approach.md), [11](11-research-fluid-fill-techniques.md) and [27](27-fill-rendering-technique.md) were reworded to match. `playerColor` in the quoted shader code of [11-research-findings.md](11-research-findings.md) is left as is.

**Absolute per faction.**
- The colour depends only on `FactionId`. Every viewer, replay and spectator sees the same mapping.
- It is never relative to the viewer ("mine = orange, enemies = red"). That would make enemies impossible to tell apart, because N player factions are all mutually hostile.

**Source.**
- **Player factions (`1..N`)** get their colour from the **per-match config only**. There is no global palette fallback. Orange is just an example value now, not a built-in default.
- **Neutral (`0`)** has one fixed engine constant, `NEUTRAL_COLOUR`, that can't be configured.
  - It is an achromatic **mid/slate grey**, not light grey. The fill ramps from milky white to the faction colour, so a light grey would leave neutral health almost unreadable.

**Validation.**
- A player faction with no colour is a load error.
- Duplicate or similar colours are allowed. Avoiding them is the config author's job.

**Headless.**
- Colours sit in a **Renderer-only section** of the match config. SimCore never reads them.
- Only the Renderer checks for missing colours, at its startup. Headless runs may leave them out.
- Cost: replaying a headless run visually needs colours added at that point.

**Format & hookup.**
- Config format: sRGB hex string `"#RRGGBB"`, no alpha.
- At match start, the Renderer builds a `FactionId → colour` table. Each frame, it looks up each Unit's current `factionId` and passes the colour **value** to the fill component.
- The fill component never sees a `FactionId` and stays faction-agnostic (mesh + fill level + colour, as in [06](06-fill-rendering-approach.md)).

**Conversion tween.** When a unit's faction changes, its colour blends from the old faction colour to the new one.
- Renderer-only and wall-clock, with one global `CONVERSION_TWEEN_MS` (like [16](16-camera-qe-rotation.md)'s `ROTATE_DURATION_MS`).
- It starts when the Renderer sees a `factionId` different from the one it last drew for that unit.
- If the unit converts again mid-tween, the new tween starts from the colour currently shown.
- A unit drawn for the first time (a spawn, or a unit coming out of fog) shows its current colour with no tween.
- The Renderer therefore keeps, per unit, the last drawn `factionId` and the tween state. Where that lives is [30](30-sim-render-module-boundary.md)'s call.

**Flags** are drawn in their faction's colour. They appear only in their own faction's Faction view and in the Observer view ([37](37-faction-view-observer-view.md)).
- They never tween: a Flag never changes faction, because it dies when its anchor unit converts ([23](23-faction-ownership-model.md)).

**New CONTEXT term:** **Faction colour**.

## Testing Decisions

Moved to [33](33-testing-strategy-scope.md#catalogue) as `T24.*`.

## Out of Scope

- Other faction-coloured UI (minimap, labels, selection markers): future UI ticket / [29](29-mesh-submesh-customization.md).
- The Flag mesh/shape: [44](44-flag-look-prototype.md).
- The exact `NEUTRAL_COLOUR` value and `CONVERSION_TWEEN_MS` value (tuning).
- Where the Renderer stores per-unit tween state: [30](30-sim-render-module-boundary.md).
- The fill shader itself: [27](27-fill-rendering-technique.md).

## Amended during 27 (2026-11-30)

**`NEUTRAL_COLOUR` is a very light, almost white grey**, not mid/slate grey. This is the user's decision.
- The original reason no longer holds. It assumed the empty part above the fill was solid milky white, so light grey would hide neutral health. In the look chosen during [27](27-fill-rendering-technique.md), the empty part is see-through (opacity 0.25 in the prototype). Over the floor it reads as dark grey, and a near-white fill stands out against it. This was checked with a render.
- **Condition:** this only works while the empty part stays clearly different from near-white. If 27 ends with a solid milky-white empty part, revisit this amendment.
- A player faction coloured near white would now be hard to tell from Neutral. Similar colours remain allowed, and avoiding them is still the config author's job.

## Amended by 30

[30](30-sim-render-module-boundary.md): the last drawn `factionId` and the tween state live in a Renderer-owned `Map<UnitId, …>` on the main thread. An entry is dropped when the unit leaves the view, so a unit that converted while in fog comes back drawn for the first time: its current colour, no tween. That matches the rule above.
