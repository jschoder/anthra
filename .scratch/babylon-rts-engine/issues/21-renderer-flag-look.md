# 21 — Renderer: Flag look

**What to build:** The Player sees their Flags as signed off in the flag2 prototype: a thin ground ring, a beam in the Faction colour, and a spinning hexagon coin with the kind symbol hovering above. A placed Flag shows at once as a ghost and turns solid when the sim confirms it.

**Blocked by:** 06, 17

**Status:** ready-for-agent

Reference: [spec](../spec.md) § Renderer (Flag look). Map decision 44; prototypes `flag2.html` and `flags.html`.

- [ ] Ring only for Cell anchors on a known cell; the coin hovers 2.5 above the floor, also over unit anchors (no ring there)
- [ ] Coin: solid frame, see-through pane, flat kind symbol on both faces (sword, heater shield, speech bubble, eye)
- [ ] Assigned count, assigned-unit marks and volume are not drawn
- [ ] Fade in is the fade-out reversed (40 % ↔ full size, 350 ms), for every cause; drawn in the Faction colour with no blend
- [ ] Catalogue tests pass, named by ID ([test catalogue](../../babylon-rts-spec/issues/33-testing-strategy-scope.md)): T24.9
