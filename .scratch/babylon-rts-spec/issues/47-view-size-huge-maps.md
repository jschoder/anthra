# View size on huge maps

Type: grilling
Blocked by: 45
Status: resolved

## Question

Is posting the full Faction view every Tick still acceptable at the map sizes [41](41-terrain-rendering-prototype.md) expects (far beyond 256², e.g. 1024² = 1M cells)? [30](30-sim-render-module-boundary.md) decided "full every tick, diffs only if profiling demands", before that map size was known.

## Points to settle

- **Size estimate:** Terrain memory plus the visible mask at 1024² is roughly 1–2 MB per tick per Player, times the tick rate ([45](45-sim-tick-rate.md)). Both the Worker-side copy into fresh transferable buffers and the receiver's work count.
- **Change detection:** [41](41-terrain-rendering-prototype.md) rebuilds only dirty chunks. With full views, the Renderer must compare 1M cells every tick to find them. A diff (changed cells, or dirty chunk ids) would hand that over for free.
- **Options:** keep full views; full views plus a per-tick changed-cell or dirty-chunk list; or only diffs after a first full view. Each one's effect on [37](37-faction-view-observer-view.md)'s "the view is all a Player receives" and on AI Players, which also receive the view.
- Whether this can be decided before code exists, or stays "profile first" with a fixed fallback.
- Prefer a design with no new special cases. A limitation is acceptable if it avoids one.

## Inherited

- [30](30-sim-render-module-boundary.md): the view is pure serialisable data, posted in full every Tick, grid data as transferable typed arrays.
- [41](41-terrain-rendering-prototype.md): 64×64 chunks, dirty-chunk rebuilds, per-chunk fog textures uploaded only on screen; about 10 ms per tick at most while exploring a 1024² map in the prototype.
- [31](31-headless-cli-harness.md): headless runs pull views on demand and never post them.

## Out of Scope

- The tick rate itself ([45](45-sim-tick-rate.md)).

## Answer

Resolved 2026-12-06 (grilling with the user).

- **Design size is 1024². [30](30-sim-render-module-boundary.md) stands:** full views every tick, with no diff protocol.
- **Change detection is the receiver's job:** it compares the new Terrain memory and visible mask with the previous view's, 4 bytes at a time, to find dirty chunks ([41](41-terrain-rendering-prototype.md)) and cells that start a fog fade.
- **Measured** 2026-12-06 in Node 22 on the dev machine, with 1 byte per cell for memory and for the visible mask, each tick:

  | Side | Size per tick | Copy into fresh buffers | Transfer | Dirty-chunk scan (u32) |
  |---|---|---|---|---|
  | 1024 | 2.1 MB | 1.5 ms | 0.15 ms | 1.9 ms |
  | 4096 | 33.6 MB | 13 ms | 0.05 ms | 19 ms |

  At 1024² that's about 3.5 ms of the 100 ms tick ([45](45-sim-tick-rate.md)) on each side. A byte-by-byte scan took 8 ms.
- **Larger maps** stay loadable up to [13](13-coordinate-system.md)'s 4096 per side, but may run slowly. That's a limit, not a special case. Revisit if real levels grow past 1024², or if profiling shows the copy matters. The fallback is chunk diffs on the wire, with the view staying logically full.
- **Headless:** each AI decision builds its own copy of the view ([31](31-headless-cli-harness.md)), about 1.5 ms per AI at 1024². `decisionInterval` already limits how often. No change.
- No ADR, since 30 is unchanged. No new CONTEXT terms.

## Testing Decisions

None. This is a performance budget, and [33](33-testing-strategy-scope.md) never asserts tunable constants. No `T47.*` entries.
