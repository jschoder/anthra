import { type ArcRotateCamera, Axis, type Mesh, MultiMaterial, type Scene, ShaderMaterial, ShadowDepthWrapper, SubMesh, Vector3, VertexBuffer } from '@babylonjs/core';
import type { UnitTypeRegistry } from '../sim/unitType';
import { type Rgb, rgbOf } from './factionColour';
import { CORPSE_ERODE_ORDER, CORPSE_NOISE_SCALE } from './corpse';
import { keyLightDirection } from './sun';
import { type DrawnUnit, INSTANCE_CORPSE_STRIDE, INSTANCE_DATA_STRIDE, INSTANCE_DITHER_STRIDE, INSTANCE_MATRIX_STRIDE, INSTANCE_TILT_STRIDE, writeInstance } from './drawnUnit';
import type { UnitTypeVisual, UnitTypeVisualRegistry } from './unitVisual';

// The unit look chosen in the tea-light-fill prototype ([27]).
/** The empty part: a see-through milky white, the same for every faction. */
const EMPTY_COLOUR = '#e6e3dc';
const EMPTY_BRIGHTNESS = 0.9;
const EMPTY_OPACITY = 0.25;
/** Side tones: faces toward screen-left are lighter, faces toward screen-right darker. */
const LEFT_TONE = 0.85;
const RIGHT_TONE = 0.6;
/** How gradually the side tone turns from left to right, in `dot(normal, screen-right)`. */
const SIDE_BLEND = 0.5;
/** Brightness of a face the key light doesn't reach. */
const UNLIT_BRIGHTNESS = 0.62;
/** Width of the smoothed fill edge, in pixels. */
const EDGE_WIDTH_PX = 1.5;
/** What a rising Corpse's shell pales toward as it erodes, half way at the end ([55]). */
const MIST_COLOUR = '#f3f2ef';
const MIST_BRIGHTNESS = 0.95;

/**
 * Float32 rounding of a vertex on the circle itself. A shape built exactly on the radius-1 circle
 * (a sphere, a cube's corners) can land a few ULPs outside it once stored.
 */
const FOOTPRINT_TOLERANCE = 1e-6;

const glsl = (x: number) => (Number.isInteger(x) ? x.toFixed(1) : String(x));
const glslRgb = (c: Rgb) => `vec3(${c.map(glsl).join(', ')})`;

// No semicolons in GLSL comments: Babylon's shader preprocessor splits on them.

/** Value noise over a hash-without-sine lattice, smoothstepped: the death prototype's ([55]). */
const NOISE_GLSL = `
float hash3(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float vnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1.0, 0.0, 0.0)), f.x), mix(hash3(i + vec3(0.0, 1.0, 0.0)), hash3(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0.0, 0.0, 1.0)), hash3(i + vec3(1.0, 0.0, 1.0)), f.x), mix(hash3(i + vec3(0.0, 1.0, 1.0)), hash3(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
}`;

const VERTEX = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec4 unitData;
attribute vec2 unitTilt;
attribute vec2 unitCorpse;
attribute vec2 unitDither;
#include<instancesDeclaration>
uniform mat4 viewProjection;
uniform float meshHeight;
varying vec3 vLocal;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec4 vUnit;
varying vec2 vTilt;
varying vec3 vSurfaceW;
varying vec2 vCorpse;
varying vec2 vDither;
void main(void) {
#include<instancesVertex>
  vec4 worldPosition = finalWorld * vec4(position, 1.0);
  vLocal = position;
  vWorld = worldPosition.xyz;
  // A Corpse is stretched in Y: normals take the inverse transpose, the turn over each axis's scale squared
  vec3 axisScale = vec3(length(finalWorld[0].xyz), length(finalWorld[1].xyz), length(finalWorld[2].xyz));
  vNormalW = normalize(mat3(finalWorld) * (normal / (axisScale * axisScale)));
  vUnit = unitData;
  vTilt = unitTilt;
  vCorpse = unitCorpse;
  vDither = unitDither;
  // The fill surface's normal: that of the plane y / meshHeight = fill + dot(tilt, xz), the Slosh
  vSurfaceW = normalize(mat3(finalWorld) * vec3(-meshHeight * unitTilt.x, 1.0, -meshHeight * unitTilt.y));
  gl_Position = viewProjection * worldPosition;
}`;

const FRAGMENT = `
#extension GL_OES_standard_derivatives : enable
precision highp float;
uniform float meshHeight;
uniform vec3 keyLightW;
uniform vec3 viewDirW;
uniform vec3 screenRightW;
varying vec3 vLocal;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec4 vUnit;
varying vec2 vTilt;
varying vec3 vSurfaceW;
varying vec2 vCorpse;
varying vec2 vDither;
#include<bayerDitherFunctions>
${NOISE_GLSL}
const vec3 EMPTY = ${glslRgb(rgbOf(EMPTY_COLOUR))} * ${glsl(EMPTY_BRIGHTNESS)};
const vec3 MIST = ${glslRgb(rgbOf(MIST_COLOUR))} * ${glsl(MIST_BRIGHTNESS)};
const float EMPTY_OPACITY = ${glsl(EMPTY_OPACITY)};
const float EDGE_WIDTH_PX = ${glsl(EDGE_WIDTH_PX)};

// Flat Minimal shading: lighter toward screen-left, darker toward screen-right, the top shaded by the key light
vec3 shade(vec3 n, vec3 base) {
  float t = smoothstep(-${glsl(SIDE_BLEND)}, ${glsl(SIDE_BLEND)}, dot(n, screenRightW));
  float side = sqrt(max(1.0 - n.y * n.y, 0.0));
  float lit = max(dot(n, keyLightW), 0.0);
  return base * mix(1.0, mix(${glsl(LEFT_TONE)}, ${glsl(RIGHT_TONE)}, t), side) * mix(${glsl(UNLIT_BRIGHTNESS)}, 1.0, lit);
}

// When a Corpse's shell erodes at mesh-space point p, at relative height h: low first. Noise, ordered top first
float erodeOrder(vec3 p, float h, float seed) {
  vec3 q = p * ${glsl(CORPSE_NOISE_SCALE)} + 3.0 * seed * vec3(17.1, 31.7, 23.3);
  float n = clamp((0.65 * vnoise(q) + 0.35 * vnoise(2.03 * q + 7.7) - 0.2) / 0.6, 0.0, 1.0);
  return mix(n, 1.0 - h, ${glsl(CORPSE_ERODE_ORDER)});
}

void main(void) {
  // Mid-Morph the old and the new mesh keep complementary parts of one dither pattern ([35]), so that each
  // pixel shows one of them and both stay in the unsorted groups. The shadow cross-fades the same way
  float dither = bayerDither8(floor(mod(gl_FragCoord.xy, 8.0))) / 64.0;
  if (dither < vDither.x || dither >= vDither.y) discard;
  // A rising Corpse ([55]): from a tenth of its rise its shell erodes, its shadow too. Over the last tenth both fade out
  float rise = vCorpse.x;
  float eroded = clamp((rise - 0.1) / 0.9, 0.0, 1.0);
  float fade = 1.0 - smoothstep(0.9, 1.0, rise);
  if (eroded > 0.0 && erodeOrder(vLocal, vLocal.y / meshHeight, vCorpse.y) < 1.1 * eroded - 0.05) discard;
#ifdef SM_FLOAT
  // The sun's shadow map, through the ShadowDepthWrapper: the full silhouette at every fill. A Corpse's fades
  // out with its shell, dithered as Babylon's soft transparent shadows are
  if (dither >= fade) discard;
#define SHADOWDEPTH_FRAGMENT
#endif
  // Height measured from the tilted fill plane (the Slosh), so that the fill line is where h = fill
  float h = vLocal.y / meshHeight - dot(vTilt, vLocal.xz);
  vec3 surface = normalize(vSurfaceW);
  vec3 colour = vUnit.rgb;
  float fill = vUnit.a;
  // Top of the smoothed fill edge
  float edgeTop = fill + EDGE_WIDTH_PX * fwidth(h);
  // Nothing below ground is drawn. The tolerance keeps the base face, which lies on the floor, and a
  // face's edge pixels, which MSAA shades at the pixel centre up to a pixel past the face (else the
  // floor shows through as dots along the inner bottom edges)
  if (vWorld.y < -0.001 - fwidth(vWorld.y)) discard;
  vec3 n = normalize(vNormalW);
  bool back = dot(n, viewDirW) < 0.0;
  // Height-linear fill with exact endpoints: fill 1 has no empty part, fill 0 no colour (the Slosh is 0 at both)
  bool filled = fill >= 1.0 || (fill > 0.0 && h <= fill);
#ifdef SEE_THROUGH
  // The empty part only, blended. Just above the fill line its inner faces fade from the
  // fill-surface colour into the shell (the smoothed back edge)
  if (filled) discard;
  // A Corpse's shell pales toward mist as it erodes, and fades out
  vec3 c = shade(back ? -n : n, mix(EMPTY, MIST, 0.5 * eroded));
  float alpha = EMPTY_OPACITY * fade;
  float shell = back && fill > 0.0 ? smoothstep(fill, edgeTop, h) : 1.0;
  // Only inside the fade, so that the faction colour never reaches the rest of the shell, not even by rounding
  if (shell < 1.0) {
    alpha = mix(1.0, EMPTY_OPACITY, shell);
    c = mix(shade(surface, colour), c * EMPTY_OPACITY, shell) / alpha;
  }
  gl_FragColor = vec4(c, alpha);
#else
  // The filled part. Its inner faces, seen through the empty part, are the fill surface, shaded with its normal.
  // Front faces run EDGE_WIDTH_PX past the fill line and fade into the fill-surface colour (the smoothed front edge)
  float edge = 0.0;
  if (!filled) {
    if (back || fill <= 0.0 || h > edgeTop) discard;
    edge = smoothstep(fill, edgeTop, h);
  }
  gl_FragColor = vec4(mix(shade(back ? surface : n, colour), shade(surface, colour), edge), 1.0);
#endif
}`;

/** One UnitType's mesh. Its two submeshes, over the same triangles and thin instances, are the solid and see-through groups. */
export interface UnitGroup {
  readonly mesh: Mesh;
  /** Top of the mesh, in mesh units: the height the fill is measured against. */
  readonly height: number;
  readonly solid: ShaderMaterial;
  readonly seeThrough: ShaderMaterial;
}

export interface UnitLayer {
  /** Draws exactly `units` from now on. */
  draw(units: readonly DrawnUnit[]): void;
  readonly groups: ReadonlyMap<string, UnitGroup>;
  /** The meshes that cast the sun's shadow: every group's, its solid part only. */
  readonly casters: readonly Mesh[];
}

/**
 * The units' meshes, one per UnitTypeVisual, filled with their Faction colour ([27], [29]). Checks
 * every visual first, including types no unit uses yet, and throws if a UnitType has no visual or a
 * mesh leaves the radius-1 footprint. Lighting follows `camera`.
 */
export function createUnitLayer(scene: Scene, camera: ArcRotateCamera, unitTypes: UnitTypeRegistry, visuals: UnitTypeVisualRegistry): UnitLayer {
  for (const id of Object.keys(unitTypes)) {
    if (!Object.hasOwn(visuals, id)) throw new Error(missingVisual(id));
  }
  const groups = new Map(Object.keys(visuals).map((id) => [id, createGroup(scene, id, visuals[id]!)] as const));
  const materials = [...groups.values()].flatMap((g) => [g.solid, g.seeThrough]);
  scene.onBeforeRenderObservable.add(() => {
    const view = camera.position.subtract(camera.target).normalize();
    const right = camera.getDirection(Axis.X);
    const { x, y, z } = keyLightDirection(camera.alpha);
    const key = new Vector3(x, y, z);
    for (const m of materials) {
      m.setVector3('viewDirW', view);
      m.setVector3('screenRightW', right);
      m.setVector3('keyLightW', key);
    }
  });
  const buffers = new Map(
    [...groups.keys()].map((id) => [id, { capacity: 0, matrices: new Float32Array(0), data: new Float32Array(0), tilts: new Float32Array(0), corpses: new Float32Array(0), dithers: new Float32Array(0) }]),
  );
  return {
    groups,
    casters: [...groups.values()].map((g) => g.mesh),
    draw(units) {
      // Mid-Morph a unit is drawn twice: in its new type's groups, and fading out in its old type's.
      const byType = new Map<string, { unit: DrawnUnit; fadingOut: boolean }[]>([...groups.keys()].map((id) => [id, []]));
      const add = (typeId: string, unit: DrawnUnit, fadingOut: boolean) => {
        const list = byType.get(typeId);
        if (!list) throw new Error(missingVisual(typeId));
        list.push({ unit, fadingOut });
      };
      for (const unit of units) {
        add(unit.typeId, unit, false);
        if (unit.morph) add(unit.morph.fromTypeId, unit, true);
      }
      for (const [id, list] of byType) {
        const { mesh } = groups.get(id)!;
        const b = buffers.get(id)!;
        // With no thin instance left, Babylon would draw the bare mesh at the origin.
        mesh.setEnabled(list.length > 0);
        if (list.length === 0) continue;
        if (list.length > b.capacity) {
          b.capacity = Math.max(list.length, 2 * b.capacity);
          b.matrices = new Float32Array(b.capacity * INSTANCE_MATRIX_STRIDE);
          b.data = new Float32Array(b.capacity * INSTANCE_DATA_STRIDE);
          b.tilts = new Float32Array(b.capacity * INSTANCE_TILT_STRIDE);
          b.corpses = new Float32Array(b.capacity * INSTANCE_CORPSE_STRIDE);
          b.dithers = new Float32Array(b.capacity * INSTANCE_DITHER_STRIDE);
          mesh.thinInstanceSetBuffer('matrix', b.matrices, INSTANCE_MATRIX_STRIDE, false);
          mesh.thinInstanceSetBuffer('unitData', b.data, INSTANCE_DATA_STRIDE, false);
          mesh.thinInstanceSetBuffer('unitTilt', b.tilts, INSTANCE_TILT_STRIDE, false);
          mesh.thinInstanceSetBuffer('unitCorpse', b.corpses, INSTANCE_CORPSE_STRIDE, false);
          mesh.thinInstanceSetBuffer('unitDither', b.dithers, INSTANCE_DITHER_STRIDE, false);
        }
        list.forEach(({ unit, fadingOut }, k) => writeInstance(unit, fadingOut, b.matrices, b.data, b.tilts, b.corpses, b.dithers, k));
        mesh.thinInstanceCount = list.length;
        mesh.thinInstanceBufferUpdated('matrix');
        mesh.thinInstanceBufferUpdated('unitData');
        mesh.thinInstanceBufferUpdated('unitTilt');
        mesh.thinInstanceBufferUpdated('unitCorpse');
        mesh.thinInstanceBufferUpdated('unitDither');
      }
    },
  };
}

const missingVisual = (id: string) => `visuals.${id}: expected a UnitTypeVisual for UnitType ${JSON.stringify(id)}`;

function createGroup(scene: Scene, id: string, visual: UnitTypeVisual): UnitGroup {
  if (visual.id !== id) throw new Error(`visuals.${id}.id: expected ${JSON.stringify(id)}, got ${JSON.stringify(visual.id)}`);
  const mesh = visual.createMesh(scene);
  mesh.bakeCurrentTransformIntoVertices();
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind) ?? [];
  let height = 0;
  for (let k = 0; k < positions.length; k += 3) {
    const [x, y, z] = [positions[k]!, positions[k + 1]!, positions[k + 2]!];
    if (x * x + z * z > 1 + FOOTPRINT_TOLERANCE) {
      throw new Error(`visuals.${id}: vertex (${x}, ${y}, ${z}) lies outside the radius-1 footprint`);
    }
    height = Math.max(height, y);
  }
  const solid = unitMaterial(scene, `${id} solid`, height, false);
  const seeThrough = unitMaterial(scene, `${id} see-through`, height, true);
  const material = new MultiMaterial(`${id} unit`, scene);
  material.subMaterials.push(solid, seeThrough);
  mesh.material = material;
  // Two groups over the same triangles and the same thin-instance buffers: one draw each (the
  // see-through one draws back faces, then front faces). Only the opaque solid group casts a shadow.
  mesh.releaseSubMeshes();
  new SubMesh(0, 0, mesh.getTotalVertices(), 0, mesh.getTotalIndices(), mesh);
  new SubMesh(1, 0, mesh.getTotalVertices(), 0, mesh.getTotalIndices(), mesh);
  mesh.isPickable = false;
  // Units spread over the map: never cull the batch on its stale bounding box.
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.doNotSyncBoundingInfo = true;
  mesh.setEnabled(false);
  return { mesh, height, solid, seeThrough };
}

function unitMaterial(scene: Scene, name: string, meshHeight: number, seeThrough: boolean): ShaderMaterial {
  const material = new ShaderMaterial(
    name,
    scene,
    { vertexSource: VERTEX, fragmentSource: FRAGMENT },
    {
      attributes: ['position', 'normal', 'unitData', 'unitTilt', 'unitCorpse', 'unitDither'],
      uniforms: ['world', 'viewProjection', 'meshHeight', 'keyLightW', 'viewDirW', 'screenRightW'],
      defines: seeThrough ? ['SEE_THROUGH'] : [],
      needAlphaBlending: seeThrough,
    },
  );
  material.setFloat('meshHeight', meshHeight);
  // The solid group's inner faces are the fill surface, and the see-through shell shows both sides.
  material.backFaceCulling = false;
  // The solid group casts the shadow with this material's own shader, so that a Corpse's can fade.
  if (!seeThrough) material.shadowDepthWrapper = new ShadowDepthWrapper(material, scene, { remappedVariables: ['worldPos', 'worldPosition'] });
  if (seeThrough) {
    // No depth write and no sorting: every living unit's shell has the same colour and opacity, so order
    // doesn't matter. A fading Corpse's differs: where it overlaps another shell, the order shows a little.
    material.disableDepthWrite = true;
    material.separateCullingPass = true;
  }
  return material;
}
