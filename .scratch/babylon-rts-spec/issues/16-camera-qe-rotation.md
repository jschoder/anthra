# Camera Q/E rotation behavior

Type: grilling
Blocked by: 15
Status: resolved

## Question

Define exactly how Q and E rotate the camera around the vertical axis: rotation axis, increment vs. continuous rotation, speed, and whether rotation is bounded or free (360°/wraps).

## Answer (summary)

Q/E rotate the isometric camera by mutating `alpha` only (orbit around the vertical Y axis), with `beta`/`radius` frozen exactly as [15](15-camera-projection-framing.md) fixed them. Rotation is **discrete snap** in **90° increments → 4 corner-on facings**, indexed `0–3` and **free/wrapping** (index mod 4; each step animates `alpha` by ±90° the short way). Each step is an **eased (ease-in/ease-out) tween** over a named-constant duration. Input is **edge-triggered** (one step per key-down, no auto-repeat); rapid presses **queue/accumulate** as **chained per-step eases**. **Pan is frozen during a rotation tween**, so [15](15-camera-projection-framing.md)'s pan-bound clamp only ever evaluates at a discrete facing. **E** spins the world clockwise (camera orbits counterclockwise-from-above); **Q** mirrors it. All tunables are named constants grouped with [15](15-camera-projection-framing.md)'s camera constants. Full spec below.

## Problem Statement

[15](15-camera-projection-framing.md) deliberately unblocked this ticket by fixing `beta` (the true isometric tilt) and `radius`, leaving `alpha` as the sole lever rotation may touch. What it left open — and what this ticket must pin down — is the *behavior* of that lever: how far each Q/E press turns the camera, whether it snaps or spins freely, how fast, whether it wraps, and how rotation coexists with the camera-relative panning [15](15-camera-projection-framing.md) already owns.

Two already-resolved documents disagreed on the most foundational point. The [map](../map.md)'s summary of the camera research ([12](12-research-findings.md)) described Q/E as driving `alpha` *"continuous, no naive wrap."* But [15](15-camera-projection-framing.md)'s pan-bound clamp was written explicitly *"for the small, fixed set of rotation facings [16] defines,"* using *"the current facing's effective on-screen width/depth."* A continuous rotation has no "small, fixed set of facings," and would force [15](15-camera-projection-framing.md)'s clamp to recompute against an arbitrary angle every frame — the exact complexity a fixed facing set avoids. [15](15-camera-projection-framing.md)'s own "Out of Scope" also refers to *"the eventual finer-than-90°-facing behavior,"* which presumes discrete facings in v1. This ticket resolves the contradiction in favour of **discrete snap** and corrects the stale [map](../map.md) note (recorded in [ADR 0003](../docs/adr/0003-discrete-snap-camera-rotation.md)).

## Solution

Rotation is a small state machine over an integer **Facing** index `0–3` (see [CONTEXT.md](../CONTEXT.md)), where index `0` is [15](15-camera-projection-framing.md)'s initial `alpha = −3π/4`. A Q/E key-down changes the target index by ±1 (mod 4) and starts an eased `alpha` animation of exactly ±90° toward it, always taking the short way so a `3→0` wrap animates like any other step rather than rewinding 270°. `beta` and `radius` are never touched. Because the orbit target is [15](15-camera-projection-framing.md)'s live pan cursor, the world visibly swings around the current screen-center point, which stays put. Presses that arrive mid-animation increment the target and chain another eased 90° step behind the current one. Panning input is suspended for the duration of a rotation, so the pan-bound clamp is only ever asked to evaluate at a settled facing — exactly the discrete case [15](15-camera-projection-framing.md) designed for. The whole feature is Renderer-only and purely visual: no part of it enters SimCore state or headless runs.

## User Stories

1. As a player, I want Q/E to rotate the view in clean 90° steps that always land on the same corner-on framing, so that I can quickly re-orient around a building or chokepoint without ever losing the isometric look.
2. As a player, I want each rotation to ease in and out rather than snap instantly, so that I stay visually oriented and can see which way the world turned.
3. As a player, I want to tap Q/E twice quickly to spin 180° in one smooth motion, so that rapid re-orientation feels responsive and never eats my second press.
4. As a player, I want rotation to wrap around endlessly in both directions, so that I never hit an arbitrary stop and have to reverse to reach the facing I want.
5. As the pan system from [15](15-camera-projection-framing.md), I want rotation to never leave the camera at an in-between angle while I'm clamping pan, so that my "effective on-screen width/depth" clamp only ever runs at one of the four known facings.
6. As the Renderer setup from [15](15-camera-projection-framing.md), I want rotation to touch `alpha` and nothing else, so that the isometric tilt and orthographic framing I fixed can never be disturbed by the rotation feature.
7. As the SimCore / headless harness, I want camera rotation to be entirely absent from simulation state, so that a rotated view and an un-rotated view produce byte-identical replays.
8. As a future engineer tuning game feel, I want the rotation duration, easing curve, step size, and Q/E direction all expressed as named constants grouped with the other camera constants, so that retuning rotation never means touching the facing/animation logic itself.

## Implementation Decisions

- **Rotation axis / lever**: `alpha` only — orbit around the vertical (Y) axis. `beta` (`ISOMETRIC_TILT_BETA`) and `radius` from [15](15-camera-projection-framing.md) are read-only to this feature and never mutated. (The original ticket wording "around the x/y axis" was imprecise; the correct statement is "around the vertical Y axis, via `alpha`.")
- **Snap vs. continuous**: **discrete snap**, not continuous. This reconciles with [15](15-camera-projection-framing.md)'s fixed-facing clamp math and overrides the [map](../map.md)'s stale "continuous" note (see [ADR 0003](../docs/adr/0003-discrete-snap-camera-rotation.md)).
- **Increment / facings**: **90° per step → 4 facings**, all corner-on. Facing is an integer index `0–3`; index `0` = [15](15-camera-projection-framing.md)'s initial `alpha = −3π/4`. Finer (45°/8) facings are explicitly deferred.
- **Wrap**: **free / wrapping**. Facing index is mod 4; Q/E cycle endlessly both directions. Each step animates `alpha` by ±90° relative to its current value (the short way), so no visible 360°→0° rewind.
- **Direction**: **E** rotates so the world appears to spin clockwise (camera orbits counterclockwise as seen from above); **Q** is the mirror. Implemented as the sign of the ±90° step (a named direction constant), trivially flippable if it feels wrong in-hand.
- **Speed / animation**: **animated eased tween** with an ease-in/ease-out curve (e.g. Babylon `CubicEase` in `EASEINOUT` mode) over a named-constant duration `ROTATE_DURATION_MS`, frame-rate independent. Not an instant jump.
- **Input semantics**: **edge-triggered** — exactly one 90° step per distinct key-down. Holding Q/E does **not** auto-repeat.
- **Rapid presses / queueing**: presses arriving mid-animation **queue/accumulate** — the target facing advances by one step each, and the animation plays as **chained per-step eases** (each 90° is its own self-contained ease-in/ease-out tween; the queue starts the next when the previous ends, giving a gentle settle at each intermediate facing). One animation primitive; no re-planning of an in-flight tween.
- **Pivot**: rotation orbits the **live pan target** from [15](15-camera-projection-framing.md) (`target.x`/`target.z`, `target.y = 0`), unchanged during rotation — the world swings around the current screen-center point.
- **Pan interaction**: **pan input is frozen while a rotation tween is in flight** and resumes when the facing settles. Consequently [15](15-camera-projection-framing.md)'s pan-bound clamp is only ever evaluated at a discrete facing — no between-facing clamp math is required.
- **Renderer-only / determinism**: rotation is purely visual. It is never part of SimCore state, never present in headless runs, and its key-binding lives in the Renderer's DOM-attached input handling (`attachControl`), not SimCore.
- **Constant grouping**: `ROTATE_DURATION_MS`, the easing-curve choice, `ROTATE_STEP` (90°), and the Q/E direction sign are named constants grouped with [15](15-camera-projection-framing.md)'s camera constants (`ISOMETRIC_TILT_BETA`, `CAMERA_INITIAL_ALPHA`, `PAN_SPEED`, `ZOOM_*`), not inlined.

## Testing Decisions

Moved to [33](33-testing-strategy-scope.md#catalogue) as `T16.*`.

## Out of Scope

- **Finer-than-90° facings** (45° / 8 facings, alternating corner-on and edge-on) — deferred exactly as [15](15-camera-projection-framing.md) flagged; a likely future ticket once the 4-facing version is in hand.
- **Continuous / free-spin rotation** — considered and rejected here in favour of snap (see [ADR 0003](../docs/adr/0003-discrete-snap-camera-rotation.md)); revisiting it would mean reopening [15](15-camera-projection-framing.md)'s clamp design.
- **The camera projection/tilt/zoom/pan parameters themselves** — owned by [15](15-camera-projection-framing.md); this ticket only consumes them and adds `alpha`-stepping on top.
- **Babylon `Animation`/easing internals and exact tuning values** — implementation/game-feel details, not spec contract.
- **Non-Q/E rotation input** (middle-mouse drag-rotate, touch twist, etc.) — not designed here; not precluded.

## Further Notes

- Corrects the [map](../map.md): the [12] research bullet's "continuous, no naive wrap" is superseded — rotation is discrete 90° snap; only the "no naive wrap / short-way `alpha`" part survives. A resolved [16] entry has been added to the map's "Decisions so far".
- New vocabulary from this ticket — **Facing** (the discrete `0–3` camera orientation index) — has been added to [CONTEXT.md](../CONTEXT.md).
- The snap-over-continuous decision is recorded as [ADR 0003](../docs/adr/0003-discrete-snap-camera-rotation.md), since it is hard to reverse (couples to [15](15-camera-projection-framing.md)'s clamp), surprising (both [12](12-research-findings.md) and the map had assumed continuous), and a genuine trade-off.
