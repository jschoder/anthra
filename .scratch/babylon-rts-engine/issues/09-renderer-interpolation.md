# 09 — Renderer interpolation

**What to build:** Moving units glide smoothly at 10 Ticks per second. The Renderer draws one Tick behind, interpolating Position and Heading between the last two views. Per-unit Renderer state lives in a `Map<UnitId, …>` that drops a unit's entry when the unit vanishes from view.

**Blocked by:** 06, 08

**Status:** ready-for-agent

Reference: [spec](../spec.md) § Renderer (View intake). Map decision 30.

- [ ] Interpolation factor from wall-clock time within the current Tick; no extrapolation
- [ ] Heading interpolates the short way around the 4096-step circle
- [ ] A unit appearing in a view is drawn at its current state; a vanished unit's Renderer state is dropped
- [ ] Renderer-node tests: drawn Position and Heading equal the earlier view at the start of a Tick and the later view at its end, and never leave the segment between them
