# 22 — Renderer: Hop, Roll & Slosh

**What to build:** Moving units read physically. Hop types hop with a height set by their weight and a fixed stride, Roll types slide upright, and every unit's fill line tilts (Slosh) as it speeds up, brakes, turns or lands.

**Blocked by:** 09

**Status:** ready-for-agent

Reference: [spec](../spec.md) § Renderer (Motion visuals). Map decision 39.

- [ ] `hopHeight = clamp(HOP_K / weight, HOP_MIN, HOP_MAX)`; the phase advances by interpolated distance / `HOP_STRIDE`; a stopping unit finishes its hop and rests at y = 0
- [ ] Slosh tilt never exceeds `min(f, 1−f)`; Roll types get no landing kick
- [ ] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T39.1–T39.8
