# Mesh & sub-mesh customization model

Type: grilling
Status: resolved
Blocked by: 17

## Question

Beyond the fill visual, define how a unit type's mesh/sub-meshes can change appearance based on other unit attributes (per the original "colors or sub-meshes can change based on attributes" ask) — what's parameterized and how it's structured per unit type.

## Answer

**Appearance reads Observable fields only.** The Renderer draws from a Faction view ([ADR 0011](../docs/adr/0011-players-receive-only-faction-view.md)). A unit's appearance may depend only on the fields a visible other-faction unit exposes, and this holds for own units too. So a unit looks the same to every viewer, the way Faction colour does ([24](24-faction-color-config.md)), and the Renderer has one code path with no "enemy is missing `state`" branch. Private own-unit cues (hunger, frustration…) belong in a UI overlay, not the mesh.

**`maxHealth` becomes an Observable field** (amends [22](22-behavior-interface.md), [37](37-faction-view-observer-view.md)). Fill is `health / maxHealth(faction)` ([18](18-unit-individual-value-schema.md)), and `maxHealth` reads the owner's Tech state. A Faction view holds only its own Tech state, so fill for visible enemies couldn't be computed. The engine now computes `maxHealth` when it builds the view. Nothing new leaks: `health` was already observable, and the drawn fill shows the ratio.

**No customization hook for now.** With observable-only inputs, what's left is `typeId` (fixed per type), `factionId` (Faction colour, 24), `position`/`heading` (the transform) and `health`/`maxHealth` (the fill). No concrete case beyond fill exists yet. A hook is added when one appears, as an additive change.

**`UnitTypeVisual` = `{ id, createMesh(scene) => Mesh }`** (amends [17](17-unittype-config-schema.md)):
- **One mesh per type, and all of it fills.** There are no static parts, because each extra part would be another thin-instance group per type to keep in sync ([11](11-research-fluid-fill-techniques.md)). A compound shape is merged into one mesh.
- **Code-only geometry.** `createMesh` is synchronous and builds the mesh from geometric shapes in code. The game uses no asset files (glTF etc.), ever.
- **Normalised to the collision circle.** The mesh's X/Z footprint lies inside a radius-1 circle, and Y is free. The Renderer scales it uniformly by `collisionRadius / 1000`, so the visual footprint never leaves the collision footprint and follows any radius change.
- **Fit check at Renderer startup.** The Renderer checks every `UnitTypeVisual` in the registry eagerly, before the first frame, including types reached only by a morph. Any vertex with `X² + Z² > 1` throws. Headless runs have no Renderer and skip the check.
- **Authoring convention.** Origin at the footprint centre, base at `Y = 0`, front facing +X (Heading `0`, [18](18-unit-individual-value-schema.md)). The mesh rotates about Y by Heading.

**Collision stays circle-only.** Box collision shapes were considered so that cubes could fill their footprint:
- A box that turns with Heading makes every turn a collidable move. That reopens [19](19-movement-model.md), [21](21-collision-unit-vs-height1-cell.md), [34](34-pathfinding.md) and ADRs 0007–0009.
- A box that never turns is cheap, but a mesh that rotates would leave it.

Both were rejected. The cost is that a cube inscribed in its circle (side `r·√2`) shows a gap even when it touches another unit.

## Testing Decisions

Moved to [33](33-testing-strategy-scope.md#catalogue) as `T29.*`.

## Out of Scope

- The fill shader technique: [27](27-fill-rendering-technique.md).
- Frame interpolation, per-unit render state, and how the Faction view reaches the Renderer: [30](30-sim-render-module-boundary.md).
- UI overlays for private own-unit state.
- A future per-type customization hook, until a concrete case exists.

## Amended by 39

[39](39-unit-motion-visual-hop-roll.md): `UnitTypeVisual` becomes `{ id, createMesh(scene), motion: Hop | Roll }`.
- `motion` is required and has no default.
- The Renderer also reads the `UnitType`'s `weight`, to get the hop height.
- `motion` is a plain field, not the deferred customization hook. That hook is still deferred.
