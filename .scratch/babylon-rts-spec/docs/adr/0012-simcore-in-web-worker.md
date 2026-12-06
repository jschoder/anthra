# SimCore runs in a Web Worker; a full, pure-data view crosses the boundary every tick

In the browser build, SimCore runs in a Web Worker, and the Renderer runs on the main thread. Each AI Player runs in its own Worker. Every tick the sim Worker posts each client a full view: its Faction view, or the Observer view. That view is pure serialisable data. Clients post Player inputs back, and the sim applies them at the start of the next tick. This keeps uneven tick cost (Line of sight, pathfinding) from dropping frames. It also makes [ADR 0011](0011-players-receive-only-faction-view.md) physical, because with no shared memory a client *can't* read raw SimCore state ([30](../../issues/30-sim-render-module-boundary.md)).

## Considered options

- **Main thread, view handed over by reference**: SimCore ticks inside the render loop's accumulator, and the Renderer reads a view it promises not to mutate. Simpler, with no copying. Rejected because a heavy tick stalls frames, and because ADR 0011 would then rest on a convention that can drift.
- **AI Player inside the sim Worker**: called synchronously between ticks. That would make live matches reproducible from the seed alone. Rejected for the browser build because nothing would physically stop the AI from reading raw state. Headless training may still step AI Players synchronously ([31](../../issues/31-headless-cli-harness.md)).

## Consequences

- The view carries no functions. `cellAt`/`isVisible` ([26](../../issues/26-fog-state-representation.md)) are typed arrays plus helpers on the receiving side.
- The Renderer interpolates between the last two views it received, so it draws one tick behind.
- A live browser match isn't reproducible from the seed alone. Its replay is, from the inputs stamped with the tick they were applied at.
- Moving SimCore back onto the main thread would be cheap. Undoing the pure-data view contract would not be.
