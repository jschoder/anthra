# Unit behavior architecture

Type: grilling
Status: resolved

## Question

Should unit-type behavior be an explicit strategy/component pattern (one class per unit type implementing a shared interface, instantiated per unit) or something more data-driven (behavior trees / config rules)?

## Answer

Strategy pattern per unit type: each unit type has one behavior class implementing a shared interface (e.g. `update(unit, world, dt)`), matching the original ask for "own code that receives the individual unit." Simple, testable in isolation, easy to extend per type. See [22 - Behavior interface](22-behavior-interface.md) for the concrete interface shape.

## Amended by 22

[22](22-behavior-interface.md): the interface is `update(unit, view)`. There is no `dt`, because ticks are fixed. The Behaviour mutates nothing. It returns `{ state?, moveIntent?, leaveFlag?, effects? }`, and the engine commits it after all Behaviours have run. A second method, `considerFlag(unit, flag, view) → boolean`, answers Flag recruitment.
