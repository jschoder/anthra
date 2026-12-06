# Fluid-fill rendering approach

Type: grilling
Status: resolved

## Question

Should the fluid-fill visual (mesh filling with faction colour based on unit attributes) be a generic reusable "fill mesh" rendering component usable by any unit type's mesh, or fully bespoke rendering code per unit type?

## Answer

A generic reusable fill component: one rendering utility takes a mesh + fill percentage + faction colour and handles the visual fill, reused by sphere, cube, and future unit types. Each unit type only supplies its own fill-percentage calculation function. See [27 - Fill rendering technique](27-fill-rendering-technique.md) for the concrete implementation technique and [28 - Fill-percentage function contract](28-fill-percentage-function-contract.md) for the function signature.
