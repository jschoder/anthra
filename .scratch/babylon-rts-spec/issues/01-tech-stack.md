# Tech stack

Type: grilling
Status: resolved

## Question

What language/tooling should the spec assume? This affects testability, headless-mode feasibility, and how "fully unit tested" is interpreted.

## Answer

TypeScript + Babylon.js. TypeScript gives type safety across UnitType config, individual unit values, and behavior classes. The specific test runner/framework is a separate decision (see [33 - Testing strategy & scope](33-testing-strategy-scope.md)).
