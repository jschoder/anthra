# Sim/render architecture split

Type: grilling
Status: resolved

## Question

Should the core game simulation (units, collision, movement, fog of war) be a Babylon.js-independent module that a renderer merely visualizes, or is Babylon.js baked into the simulation itself?

## Answer

Separate a Babylon.js-independent SimCore (positions, collision, behavior, fog — plain data/logic) from a Renderer layer that reads SimCore state and draws it with Babylon.js. This split is what makes headless CLI runs of thousands/millions of games possible — no GPU or window needed. This is a hard-to-reverse architectural choice; consider recording it as an ADR once implementation begins. See [30 - Sim/render module boundary](30-sim-render-module-boundary.md) for the concrete interface.

## Amended by 30

[30](30-sim-render-module-boundary.md): the ADR asked for above now exists as [ADR 0012](../docs/adr/0012-simcore-in-web-worker.md). In the browser build SimCore runs in a Web Worker. The Renderer doesn't read SimCore state; it draws from a pure-data view posted every tick (see also [37](37-faction-view-observer-view.md)).
