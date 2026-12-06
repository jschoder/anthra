# 04 — Camera Q/E rotation

**What to build:** The Player rotates the view in 90° snaps with Q and E between the four Facings. Each step eases in and out, rapid presses queue as chained steps, and panning is frozen until the Facing settles.

**Blocked by:** 03

**Status:** ready-for-agent

Reference: [spec](../spec.md) § Renderer (Camera). Map decision 16; ADR 0003.

- [ ] Facing index 0–3 wraps freely; each step changes `alpha` only, ±90° the short way, over `ROTATE_DURATION_MS`
- [ ] Edge-triggered input (one step per key-down, no auto-repeat); E spins the world clockwise, Q mirrors it
- [ ] The pan clamp (T15.1) holds at all four Facings
- [ ] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T16.1–T16.3
