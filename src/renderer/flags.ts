import {
  type AbstractMesh,
  type ArcRotateCamera,
  Axis,
  Color3,
  Constants,
  DynamicTexture,
  type Material,
  Mesh,
  MeshBuilder,
  type Scene,
  ShaderMaterial,
  StandardMaterial,
  Texture,
  TransformNode,
  VertexData,
} from '@babylonjs/core';
import { FlagKind } from '../sim/flags';
import type { Rgb } from './factionColour';
import type { DrawnFlag } from './flagIntake';
import { FLAG_SYMBOLS, type SymbolPoint } from './flagSymbols';
import type { TerrainLight } from './terrainMesh';

// The Flag look signed off in the flag2 prototype ([44]). Coin sizes are in symbol boxes: the symbol fits a box of 1.
/** World size of the symbol box: the coin's scale at full size. */
export const SYMBOL_BOX = 0.62;
/** Height of the coin's underside above the floor (a block's top, under a Flag on a block). */
const COIN_HOVER = 2.5;
/** The coin: a hexagon, pointy at the top, centred on the symbol box's middle. */
export const COIN_RADIUS = 0.92;
const COIN_CENTRE = 0.5;
const COIN_THICKNESS = 0.3;
/** The indentation on each face, and the hole through the frame: its size as a share of the coin, and its depth. */
const INDENT_SIZE = 0.85;
const INDENT_DEPTH = 0.125;
/** The symbol's size on the coin, as a share of the coin's width. */
const SYMBOL_SHARE = 0.5;
/** The symbol texture's window around the symbol box, in symbol boxes. */
const DECAL_SIZE = 1.1;
/** How far the symbol sits in front of the pane face. */
const DECAL_GAP = 0.004;
const FRAME_OPACITY = 0.6;
/** The pane and the symbol share one opacity. */
const PANE_OPACITY = 0.62;
/** Brightness of each part, × Faction colour. Lit parts glow by EMISSIVE_SHARE of it too. */
const FRAME_BRIGHTNESS = 0.8;
const PANE_BRIGHTNESS = 0.25;
const SYMBOL_BRIGHTNESS = 0.8;
const EMISSIVE_SHARE = 0.3;
/**
 * The prototype's symbol texture shaded the faces turned to the viewer `0.55 + 0.45 · (n · L)`, light
 * L ∝ (−0.4, 0.6, 0.7): about 0.86 grey, not white. SYMBOL_BRIGHTNESS was tuned on top of that.
 */
const SYMBOL_SHADE = 0.55 + (0.45 * 0.7) / Math.hypot(-0.4, 0.6, 0.7);
/** The ground ring: a line RING_HALF_WIDTH either side of RING_MIDDLE, smoothed out to about RING_RADIUS. */
const RING_RADIUS = 0.2;
const RING_HALF_WIDTH = 0.02;
export const RING_MIDDLE = 0.175;
/** How far the ring lies above the surface it marks, so that it never fights it for depth. */
const RING_LIFT = 0.005;
const RING_OPACITY = 0.4;
/** The light beam: fades out over its top BEAM_TOP_FADE, and toward its sides, with a curved base. */
const BEAM_OPACITY = 0.4;
const BEAM_HEIGHT = 2.7;
const BEAM_TOP_FADE = 2;
const BEAM_WIDTH = 0.08;
const BEAM_SIDE_FADE = 0.47;
/** The beam's light on the terrain: the prototype's 0.4, halved as its shader took it, from just above the beam foot. */
const LIGHT_STRENGTH = 0.4 / 2;
const LIGHT_HEIGHT = 0.6;
const LIGHT_RADIUS = 3;
/** Texels per side of a symbol texture. */
const SYMBOL_TEXTURE_SIZE = 256;
/** The beam draws after everything else, on the depth they left: hidden by what is solid, seen through what is not. */
const BEAM_RENDERING_GROUP = 1;

/** The height of the middle of `flag`'s coin: its underside hovers COIN_HOVER above the floor. */
export function coinMiddle(flag: DrawnFlag): number {
  return flag.floor + COIN_HOVER + COIN_RADIUS * SYMBOL_BOX * flag.size;
}

/** The light `flag`'s beam casts on the terrain around its foot. */
export function flagLight(flag: DrawnFlag): TerrainLight {
  return {
    position: { x: flag.x, y: flag.beamFoot + LIGHT_HEIGHT, z: flag.z },
    colour: flag.colour,
    strength: LIGHT_STRENGTH * flag.opacity,
    radius: LIGHT_RADIUS,
  };
}

export interface FlagLayer {
  /** Draws exactly `flags` from now on. */
  draw(flags: readonly DrawnFlag[]): void;
  /** Every material made so far. */
  readonly materials: readonly Material[];
}

/** One colour's materials. */
interface Paint {
  readonly frame: StandardMaterial;
  readonly pane: StandardMaterial;
  readonly symbols: Readonly<Record<FlagKind, StandardMaterial>>;
  readonly beam: ShaderMaterial;
  readonly ring: ShaderMaterial;
}

/** One drawn Flag's nodes. Its meshes share the templates' geometry. */
interface FlagNodes {
  readonly root: TransformNode;
  readonly spin: TransformNode;
  /** The coin's parts, under `spin`. */
  readonly coin: readonly Mesh[];
  readonly beam: Mesh;
  readonly ring: Mesh;
}

// No semicolons in GLSL comments: Babylon's shader preprocessor splits on them.
const glsl = (x: number) => (Number.isInteger(x) ? x.toFixed(1) : String(x));

const BEAM_VERTEX = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 worldViewProjection;
varying vec2 vUV;
void main(void) {
  vUV = uv;
  gl_Position = worldViewProjection * vec4(position, 1.0);
}`;

const BEAM_FRAGMENT = `
precision highp float;
uniform vec3 colour;
uniform float opacity;
varying vec2 vUV;
void main(void) {
  float across = vUV.x * 2.0 - 1.0;
  // The base curves up toward the sides, so the beam reads as a column
  float base = ${glsl(Math.SQRT1_2 * (BEAM_WIDTH / 2))} * (1.0 - sqrt(max(1.0 - across * across, 0.0)));
  if (vUV.y * ${glsl(BEAM_HEIGHT)} < base) discard;
  float top = smoothstep(0.0, 1.0, (1.0 - vUV.y) * ${glsl(BEAM_HEIGHT / BEAM_TOP_FADE)});
  float sides = smoothstep(0.0, 1.0, (1.0 - abs(across)) / ${glsl(BEAM_SIDE_FADE)});
  float a = opacity * top * sides;
  if (a <= 0.002) discard;
  gl_FragColor = vec4(colour, a);
}`;

const RING_VERTEX = `
precision highp float;
attribute vec3 position;
uniform mat4 worldViewProjection;
varying vec2 vLocal;
void main(void) {
  vLocal = position.xz;
  gl_Position = worldViewProjection * vec4(position, 1.0);
}`;

const RING_FRAGMENT = `
#extension GL_OES_standard_derivatives : enable
precision highp float;
uniform vec3 colour;
uniform float opacity;
varying vec2 vLocal;
void main(void) {
  float d = length(vLocal);
  float rim = 1.0 - smoothstep(${glsl(RING_HALF_WIDTH)}, ${glsl(RING_HALF_WIDTH)} + fwidth(d) * 1.5, abs(d - ${glsl(RING_MIDDLE)}));
  float a = opacity * rim;
  if (a <= 0.004) discard;
  gl_FragColor = vec4(colour, a);
}`;

type Vec3 = readonly [number, number, number];

/** Triangles as vertex data, each with its flat normal along `hint`'s side. Faces are [a, b, c, d?, hint]. */
function solidOf(faces: readonly (readonly [Vec3, Vec3, Vec3, Vec3 | null, Vec3])[]): VertexData {
  const positions: number[] = [];
  const normals: number[] = [];
  const triangle = (a: Vec3, b: Vec3, c: Vec3, hint: Vec3) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
    const w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const along = n[0]! * hint[0] + n[1]! * hint[1] + n[2]! * hint[2];
    const f = (along < 0 ? -1 : 1) / Math.hypot(n[0]!, n[1]!, n[2]!);
    // Babylon's front faces wind so that (b − a) × (c − a) points against the normal.
    for (const q of along < 0 ? [a, b, c] : [a, c, b]) {
      positions.push(...q);
      normals.push(n[0]! * f, n[1]! * f, n[2]! * f);
    }
  };
  for (const [a, b, c, d, hint] of faces) {
    triangle(a, b, c, hint);
    if (d) triangle(a, c, d, hint);
  }
  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.indices = Array.from({ length: positions.length / 3 }, (_, k) => k);
  return data;
}

/** The hexagon's corners at `radius`, at depth `z`. */
const hexagon = (radius: number, z: number): Vec3[] =>
  Array.from({ length: 6 }, (_, k) => {
    const a = Math.PI / 2 + (k * Math.PI) / 3;
    return [radius * Math.cos(a), COIN_CENTRE + radius * Math.sin(a), z] as const;
  });

const HALF_THICKNESS = COIN_THICKNESS / 2;
const INNER_RADIUS = COIN_RADIUS * INDENT_SIZE;
/** How far each pane face lies from the coin's middle plane. */
const PANE_FACE = HALF_THICKNESS - INDENT_DEPTH;

/** The coin's solid frame: both rims, the outside edge, and the wall of the hole running through it. */
function frameGeometry(): VertexData {
  const faces: [Vec3, Vec3, Vec3, Vec3 | null, Vec3][] = [];
  const [front, back] = [hexagon(COIN_RADIUS, HALF_THICKNESS), hexagon(COIN_RADIUS, -HALF_THICKNESS)];
  const [holeFront, holeBack] = [hexagon(INNER_RADIUS, HALF_THICKNESS), hexagon(INNER_RADIUS, -HALF_THICKNESS)];
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    const out = (p: readonly Vec3[]): Vec3 => [(p[i]![0] + p[j]![0]) / 2, (p[i]![1] + p[j]![1]) / 2 - COIN_CENTRE, 0];
    faces.push([front[i]!, front[j]!, holeFront[j]!, holeFront[i]!, [0, 0, 1]]);
    faces.push([back[i]!, back[j]!, holeBack[j]!, holeBack[i]!, [0, 0, -1]]);
    faces.push([front[i]!, front[j]!, back[j]!, back[i]!, out(front)]);
    const inward = out(holeFront);
    faces.push([holeFront[i]!, holeFront[j]!, holeBack[j]!, holeBack[i]!, [-inward[0], -inward[1], 0]]);
  }
  return solidOf(faces);
}

/** The see-through pane closing the hole: one hexagon face on each side. */
function paneGeometry(): VertexData {
  const faces: [Vec3, Vec3, Vec3, Vec3 | null, Vec3][] = [];
  for (const side of [1, -1]) {
    const rim = hexagon(INNER_RADIUS, side * PANE_FACE);
    for (let i = 0; i < 6; i++) faces.push([[0, COIN_CENTRE, side * PANE_FACE], rim[i]!, rim[(i + 1) % 6]!, null, [0, 0, side]]);
  }
  return solidOf(faces);
}

/** `kind`'s symbol as a white mask on transparent, DECAL_SIZE symbol boxes on a side, centred on the box. */
function symbolTexture(scene: Scene, kind: FlagKind): DynamicTexture {
  const size = SYMBOL_TEXTURE_SIZE;
  const texture = new DynamicTexture(`flag symbol ${kind}`, size, scene, true);
  // Babylon's canvas type leaves out the fill rule, which the holes need.
  const context = texture.getContext() as unknown as CanvasRenderingContext2D;
  const texel = ([x, y]: SymbolPoint) => [((x + DECAL_SIZE / 2) / DECAL_SIZE) * size, ((COIN_CENTRE + DECAL_SIZE / 2 - y) / DECAL_SIZE) * size] as const;
  context.clearRect(0, 0, size, size);
  context.fillStyle = '#ffffff';
  for (const { outline, holes } of FLAG_SYMBOLS[kind]) {
    context.beginPath();
    for (const ring of [outline, ...holes]) {
      ring.forEach((p, k) => (k === 0 ? context.moveTo(...texel(p)) : context.lineTo(...texel(p))));
      context.closePath();
    }
    context.fill('evenodd');
  }
  texture.hasAlpha = true;
  texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  texture.update();
  return texture;
}

/**
 * The Flags' meshes ([44]): for each Flag a thin ring on the ground, a light beam in its Faction
 * colour, and above them a hexagon coin that spins, a solid frame around a see-through pane carrying
 * the flat kind symbol on both faces. A Flag's opacity scales every part. The beam turns to face
 * `camera`. Nothing here casts a shadow or is fogged.
 */
export function createFlagLayer(scene: Scene, camera: ArcRotateCamera): FlagLayer {
  const templates = new TransformNode('flag templates', scene);
  const template = (mesh: Mesh): Mesh => {
    mesh.parent = templates;
    mesh.isPickable = false;
    mesh.setEnabled(false);
    return mesh;
  };
  const built = (name: string, data: VertexData) => {
    const mesh = new Mesh(name, scene);
    data.applyToMesh(mesh);
    return mesh;
  };
  const frame = template(built('flag frame', frameGeometry()));
  const pane = template(built('flag pane', paneGeometry()));
  const decal = template(MeshBuilder.CreatePlane('flag symbol', { size: DECAL_SIZE }, scene));
  const beam = template(MeshBuilder.CreatePlane('flag beam', { size: 1 }, scene));
  // Room for the ring's smoothed edge around RING_RADIUS.
  const ring = template(MeshBuilder.CreateGround('flag ring', { width: 3 * RING_RADIUS, height: 3 * RING_RADIUS }, scene));
  const textures = Object.fromEntries(Object.values(FlagKind).map((kind) => [kind, symbolTexture(scene, kind)])) as Record<FlagKind, DynamicTexture>;
  scene.setRenderingAutoClearDepthStencil(BEAM_RENDERING_GROUP, false);

  const materials: Material[] = [];
  const paints = new Map<string, Paint>();
  const paintOf = (colour: Rgb): Paint => {
    const key = colour.join();
    let paint = paints.get(key);
    if (paint) return paint;
    const c = new Color3(...colour);
    const lit = (name: string, brightness: number, alpha: number) => {
      const m = new StandardMaterial(`${name} ${key}`, scene);
      m.diffuseColor = c.scale(brightness);
      m.emissiveColor = c.scale(brightness * EMISSIVE_SHARE);
      m.specularColor = Color3.Black();
      m.alpha = alpha;
      return m;
    };
    const symbol = (kind: FlagKind) => {
      // Unlit: the colour is the emissive one, times the mask.
      const m = new StandardMaterial(`flag symbol ${kind} ${key}`, scene);
      m.disableLighting = true;
      m.emissiveColor = c.scale(SYMBOL_BRIGHTNESS * SYMBOL_SHADE);
      m.specularColor = Color3.Black();
      m.diffuseTexture = textures[kind];
      m.useAlphaFromDiffuseTexture = true;
      m.alpha = PANE_OPACITY;
      return m;
    };
    const shader = (name: string, vertexSource: string, fragmentSource: string, opacity: number, attributes: string[]) => {
      const m = new ShaderMaterial(`${name} ${key}`, scene, { vertexSource, fragmentSource }, {
        attributes,
        uniforms: ['worldViewProjection', 'colour', 'opacity'],
        needAlphaBlending: true,
      });
      m.setColor3('colour', c);
      // A Flag's opacity is its meshes' visibility.
      m.onBindObservable.add((mesh) => m.getEffect()?.setFloat('opacity', opacity * mesh.visibility));
      m.disableDepthWrite = true;
      m.backFaceCulling = false;
      return m;
    };
    const beamMaterial = shader('flag beam', BEAM_VERTEX, BEAM_FRAGMENT, BEAM_OPACITY, ['position', 'uv']);
    beamMaterial.alphaMode = Constants.ALPHA_ADD;
    paint = {
      frame: lit('flag frame', FRAME_BRIGHTNESS, FRAME_OPACITY),
      pane: lit('flag pane', PANE_BRIGHTNESS, PANE_OPACITY),
      symbols: Object.fromEntries(Object.values(FlagKind).map((kind) => [kind, symbol(kind)])) as Record<FlagKind, StandardMaterial>,
      beam: beamMaterial,
      ring: shader('flag ring', RING_VERTEX, RING_FRAGMENT, RING_OPACITY, ['position']),
    };
    materials.push(paint.frame, paint.pane, ...Object.values(paint.symbols), paint.beam, paint.ring);
    paints.set(key, paint);
    return paint;
  };

  const nodes = new Map<number, FlagNodes>();
  const nodesOf = (flag: DrawnFlag): FlagNodes => {
    let made = nodes.get(flag.key);
    if (made) return made;
    const paint = paintOf(flag.colour);
    const root = new TransformNode(`flag ${flag.key}`, scene);
    const spin = new TransformNode(`flag ${flag.key} spin`, scene);
    spin.parent = root;
    const clone = (source: Mesh, material: Material, parent: TransformNode | null) => {
      const mesh = source.clone(`${source.name} ${flag.key}`, parent);
      mesh.material = material;
      mesh.setEnabled(true);
      return mesh;
    };
    const front = clone(decal, paint.symbols[flag.kind], spin);
    front.position.set(0, COIN_CENTRE, PANE_FACE + DECAL_GAP);
    // A plane faces −Z: the front one is turned to face +Z, so each reads from its own side, never mirrored.
    front.rotation.y = Math.PI;
    const back = clone(decal, paint.symbols[flag.kind], spin);
    back.position.set(0, COIN_CENTRE, -(PANE_FACE + DECAL_GAP));
    for (const symbol of [front, back]) symbol.scaling.setAll(SYMBOL_SHARE * COIN_RADIUS * Math.sqrt(3));
    const beamMesh = clone(beam, paint.beam, root);
    beamMesh.billboardMode = Mesh.BILLBOARDMODE_Y;
    beamMesh.renderingGroupId = BEAM_RENDERING_GROUP;
    made = { root, spin, coin: [clone(frame, paint.frame, spin), clone(pane, paint.pane, spin), front, back], beam: beamMesh, ring: clone(ring, paint.ring, root) };
    nodes.set(flag.key, made);
    return made;
  };

  return {
    draw(flags) {
      const forward = camera.getDirection(Axis.Z);
      const across = Math.hypot(forward.x, forward.z) || 1;
      const drawn = new Set<number>();
      for (const flag of flags) {
        drawn.add(flag.key);
        const { root, spin, coin, beam: beamMesh, ring: ringMesh } = nodesOf(flag);
        root.position.set(flag.x, 0, flag.z);
        const scale = SYMBOL_BOX * flag.size;
        spin.scaling.setAll(scale);
        spin.position.y = coinMiddle(flag) - COIN_CENTRE * scale;
        spin.rotation.y = flag.spin;
        // Half its width toward the camera, so its curved base sits in front of the anchor.
        beamMesh.position.set((-forward.x / across) * (BEAM_WIDTH / 2), flag.beamFoot + BEAM_HEIGHT / 2, (-forward.z / across) * (BEAM_WIDTH / 2));
        beamMesh.scaling.set(BEAM_WIDTH, BEAM_HEIGHT, 1);
        ringMesh.position.y = flag.floor + RING_LIFT;
        ringMesh.setEnabled(flag.ring);
        for (const mesh of [...coin, beamMesh, ringMesh] as AbstractMesh[]) mesh.visibility = flag.opacity;
      }
      for (const [key, { root }] of nodes) {
        if (drawn.has(key)) continue;
        root.dispose();
        nodes.delete(key);
      }
    },
    materials,
  };
}
