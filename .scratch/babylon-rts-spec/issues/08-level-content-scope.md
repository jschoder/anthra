# Level content scope

Type: grilling
Status: resolved

## Question

Is level/map authoring or generation in scope for this spec, or should the spec just define the data structure for a level and treat level content as an external input?

## Answer

Data structure only; content is an input. The spec defines the grid/level data format (dimensions, per-cell height, starting units) but not how levels are designed or procedurally generated. See [14 - Grid/Cell data structure](14-grid-cell-data-structure.md). Level authoring/generation tooling itself is out of scope for this map (see map.md "Out of scope").
