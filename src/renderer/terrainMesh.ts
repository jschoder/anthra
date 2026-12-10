import {
  type AbstractMesh,
  Color3,
  Constants,
  type Material,
  MaterialPluginBase,
  Mesh,
  RawTexture,
  type Scene,
  StandardMaterial,
  Texture,
  type UniformBuffer,
  VertexData,
} from '@babylonjs/core';
import type { Rgb } from './factionColour';
import { FOG_TEXTURE_SIZE, createFog } from './fog';
import { type RendererView, nothingSeen } from './rendererView';
import { VOID_COLOUR } from './scene';
import type { GroundRect } from './sun';
import {
  BLOCK_HEIGHT,
  type ChunkIndex,
  type QuadGeometry,
  TERRAIN_CHUNK,
  type TerrainAccessor,
  chunkGeometry,
  chunksAround,
  chunksOver,
  dirtyChunks,
  movingBlockGeometry,
  terrainAccessor,
  voidFrameGeometry,
} from './terrain';
import { createTerrainTweens } from './terrainTween';

// Terrain look from the terrain prototype ([41]): plain matte, colour belongs to units only.
export const FLOOR_COLOUR = Color3.FromHexString('#3a3d42').scale(0.8);
const BLOCK_COLOUR = Color3.FromHexString('#43464c').scale(1.2);
const VOID = Color3.FromHexString(VOID_COLOUR);

/** Nothing below ground is drawn ([41], [48]): the terrain shader discards world Y < 0. */
class BelowGroundDiscard extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, 'BelowGroundDiscard', 200);
    this._enable(true);
  }

  override getClassName(): string {
    return 'BelowGroundDiscard';
  }

  override getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType !== 'fragment') return null;
    // The tolerance keeps faces lying exactly on Y = 0. No semicolons in GLSL comments: Babylon splits on them.
    return { CUSTOM_FRAGMENT_MAIN_BEGIN: 'if (vPositionW.y < -0.001) discard;' };
  }
}

/** A point light on the terrain, such as a Flag's beam casts ([44]). */
export interface TerrainLight {
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
  readonly colour: Rgb;
  readonly strength: number;
  /** How far its light reaches, in world units: it falls off to nothing there. */
  readonly radius: number;
}

/** The most lights the terrain draws at once: the length of the shader's loop. */
export const MAX_TERRAIN_LIGHTS = 32;

/**
 * The lights every chunk's shader reads: MAX_TERRAIN_LIGHTS × 2 texels, texel (k, 0) = light k's
 * position and strength, texel (k, 1) = its colour and radius. Only the first `count` are lit.
 */
interface TerrainLights {
  count: number;
  readonly data: Float32Array;
  readonly texture: RawTexture;
}

/** What a chunk's fog shader reads: where the chunk starts, and its fog texture. */
interface FogSource {
  readonly cx: number;
  readonly cz: number;
  readonly texture: RawTexture;
}

/**
 * Fog shading ([41]): the lit colour goes toward void by the fog amount `k`, `mix(lit, VOID, k)`. `k`
 * is the chunk's texture sampled bilinearly at the fragment's world X/Z (so a boundary ramps over
 * ±0.5 cell), mixed from its start to its target by the shared fade progress. Then the terrain lights
 * add their colour, falling off with distance, on faces turned toward them, and less the more fogged
 * the cell is ([44]).
 */
class TerrainFog extends MaterialPluginBase {
  constructor(
    material: Material,
    private readonly source: FogSource,
    private readonly fade: { progress: number },
    private readonly lights: TerrainLights,
  ) {
    super(material, 'TerrainFog', 210);
    this._enable(true);
  }

  override getClassName(): string {
    return 'TerrainFog';
  }

  override getSamplers(samplers: string[]): void {
    samplers.push('fogTexture', 'terrainLights');
  }

  override getUniforms() {
    return {
      ubo: [
        { name: 'fogOrigin', size: 2, type: 'vec2' },
        { name: 'fogProgress', size: 1, type: 'float' },
        { name: 'fogVoid', size: 3, type: 'vec3' },
        { name: 'terrainLightCount', size: 1, type: 'float' },
      ],
      fragment: 'uniform vec2 fogOrigin;\nuniform float fogProgress;\nuniform vec3 fogVoid;\nuniform float terrainLightCount;',
    };
  }

  override bindForSubMesh(uniformBuffer: UniformBuffer): void {
    uniformBuffer.updateFloat2('fogOrigin', this.source.cx * TERRAIN_CHUNK, this.source.cz * TERRAIN_CHUNK);
    uniformBuffer.updateFloat('fogProgress', this.fade.progress);
    uniformBuffer.updateColor3('fogVoid', VOID);
    uniformBuffer.setTexture('fogTexture', this.source.texture);
    uniformBuffer.updateFloat('terrainLightCount', this.lights.count);
    uniformBuffer.setTexture('terrainLights', this.lights.texture);
  }

  override getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType !== 'fragment') return null;
    // Texel t holds the cell at origin + t - 1, centred at origin + t - 0.5. A block face lies on a
    // cell boundary, so it samples a hair inside its own block. No semicolons in GLSL comments.
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'uniform sampler2D fogTexture;\nuniform sampler2D terrainLights;',
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `
        vec2 fogAt = vPositionW.xz - normalW.xz * 0.01;
        vec2 fogK = texture2D(fogTexture, (fogAt - fogOrigin + 1.0) / ${FOG_TEXTURE_SIZE.toFixed(1)}).rg;
        float fogShown = mix(fogK.r, fogK.g, fogProgress);
        color.rgb = mix(color.rgb, fogVoid, fogShown);
        for (int i = 0; i < ${MAX_TERRAIN_LIGHTS}; i++) {
          if (float(i) >= terrainLightCount) break;
          vec4 lightAt = texture2D(terrainLights, vec2((float(i) + 0.5) / ${MAX_TERRAIN_LIGHTS.toFixed(1)}, 0.25));
          vec4 lightHue = texture2D(terrainLights, vec2((float(i) + 0.5) / ${MAX_TERRAIN_LIGHTS.toFixed(1)}, 0.75));
          vec3 toLight = lightAt.xyz - vPositionW;
          float lightDistance = length(toLight);
          float falloff = max(1.0 - lightDistance / lightHue.a, 0.0);
          float facing = max(dot(normalW, toLight / max(lightDistance, 0.001)), 0.0);
          color.rgb += lightHue.rgb * lightAt.w * falloff * falloff * facing * (1.0 - fogShown);
        }`,
    };
  }
}

/** A chunk as drawn: its meshes, made when they first have something to draw, and its fog texture. */
interface Chunk extends FogSource, ChunkIndex {
  floor?: Mesh;
  block?: Mesh;
  /** Its blocks rising or sinking ([48]). */
  moving?: Mesh;
  readonly texels: Uint8Array;
  /** How many views had arrived when its texture was last uploaded. */
  uploaded: number;
}

export interface Terrain {
  /**
   * Takes the newest view, which arrived at wall-clock `now` (ms): rebuilds the chunks whose Terrain
   * memory changed, and starts the fog fades and the rise or sink of blocks seen changing.
   */
  receive(view: RendererView, now: number): void;
  /**
   * Before each frame at `now`: sets the fog fade, moves the rising and sinking blocks, uploads the out-of-date
   * fog textures of chunks over `onScreen`, and lights the terrain with the first MAX_TERRAIN_LIGHTS of `lights`
   * that reach it.
   */
  draw(now: number, onScreen: GroundRect, lights?: readonly TerrainLight[]): void;
  readonly materials: readonly Material[];
  readonly meshes: readonly Mesh[];
}

/**
 * Draws a `width` × `depth` map's terrain from the views it receives ([41]): TERRAIN_CHUNK ×
 * TERRAIN_CHUNK chunk meshes (floor and blocks), each with its own fog texture, plus the void plane
 * around the map. Only chunks something was explored in are built. A block seen raised or lowered rises
 * or sinks on its own until its tween ends, while its chunk draws the rest as the newest view has it ([48]).
 * New block meshes join `casters`.
 */
export function createTerrain(scene: Scene, width: number, depth: number, casters: AbstractMesh[]): Terrain {
  const fog = createFog(width, depth);
  const fade = { progress: 1 };
  const lightTexels = new Float32Array(MAX_TERRAIN_LIGHTS * 2 * 4);
  const lightTexture = RawTexture.CreateRGBATexture(lightTexels, MAX_TERRAIN_LIGHTS, 2, scene, false, false, Texture.NEAREST_SAMPLINGMODE, Constants.TEXTURETYPE_FLOAT);
  lightTexture.name = 'terrain lights';
  const terrainLights: TerrainLights = { count: 0, data: lightTexels, texture: lightTexture };
  const materials: Material[] = [];
  const meshes: Mesh[] = [];
  const material = (name: string, setUp: (m: StandardMaterial) => void, fogSource?: FogSource): StandardMaterial => {
    const m = new StandardMaterial(name, scene);
    m.specularColor = Color3.Black();
    setUp(m);
    new BelowGroundDiscard(m);
    if (fogSource) new TerrainFog(m, fogSource, fade, terrainLights);
    materials.push(m);
    return m;
  };
  const newMesh = (name: string, m: Material): Mesh => {
    const built = new Mesh(name, scene);
    built.material = m;
    built.isPickable = false;
    meshes.push(built);
    return built;
  };

  const voidPlane = material('void', (m) => {
    m.disableLighting = true;
    m.diffuseColor = Color3.Black();
    m.emissiveColor = VOID;
  });
  applyGeometry(newMesh('void', voidPlane), voidFrameGeometry(width, depth));

  const chunks = new Map<number, Chunk>();
  const idOf = ({ cx, cz }: ChunkIndex) => cx * Math.ceil(depth / TERRAIN_CHUNK) + cz;
  let prev = nothingSeen(width, depth);
  /** How many views have arrived. */
  let received = 0;
  const tweens = createTerrainTweens(width, depth);
  /** The newest view's Terrain memory, as terrain. */
  let remembered = terrainAccessor(prev);
  /** Terrain as the chunks draw it: a tweening cell is left to its moving block, as if unexplored, so that its neighbours face it. */
  const cellAt: TerrainAccessor = (c) => {
    const here = remembered(c);
    return here && !tweens.has(c.i * depth + c.j) ? here : null;
  };
  /** The chunks drawing moving blocks, by id. */
  let withMoving = new Set<number>();

  /** Sets a chunk mesh to `geometry`, making it and its material on first use, and hiding it while empty. */
  const place = (chunk: Chunk, kind: 'floor' | 'block' | 'moving', geometry: QuadGeometry, colours?: Float32Array) => {
    let built = chunk[kind];
    if (geometry.indices.length === 0) {
      built?.setEnabled(false);
      return;
    }
    if (!built) {
      const name = `${kind} ${chunk.cx},${chunk.cz}`;
      built = chunk[kind] = newMesh(name, material(name, LOOKS[kind], chunk));
      built.receiveShadows = true;
      if (kind !== 'floor') casters.push(built);
    }
    applyGeometry(built, geometry, colours);
    built.setEnabled(true);
  };

  const chunkAt = (index: ChunkIndex): Chunk => {
    const { cx, cz } = index;
    let chunk = chunks.get(idOf(index));
    if (!chunk) {
      const texture = new RawTexture(
        null,
        FOG_TEXTURE_SIZE,
        FOG_TEXTURE_SIZE,
        Constants.TEXTUREFORMAT_RG,
        scene,
        false,
        false,
        Texture.BILINEAR_SAMPLINGMODE,
        Constants.TEXTURETYPE_UNSIGNED_BYTE,
      );
      texture.name = `fog ${cx},${cz}`;
      texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
      chunk = { cx, cz, texture, texels: new Uint8Array(FOG_TEXTURE_SIZE * FOG_TEXTURE_SIZE * 2), uploaded: -1 };
      chunks.set(idOf(index), chunk);
    }
    return chunk;
  };

  const rebuild = (index: ChunkIndex) => {
    const chunk = chunkAt(index);
    const { floor, block } = chunkGeometry(cellAt, width, depth, index.cx, index.cz);
    place(chunk, 'floor', floor);
    place(chunk, 'block', block);
  };

  /** Draws the blocks rising or sinking at `now`, and hands those whose tween ended back to their chunks. */
  const moveBlocks = (now: number) => {
    const { moving, ended } = tweens.drawnAt(now);
    for (const index of chunksAround(ended, width, depth)) rebuild(index);
    const byChunk = new Map<number, { index: ChunkIndex; blocks: { i: number; j: number; top: number }[] }>();
    for (const [k, top] of moving) {
      const i = Math.floor(k / depth);
      const j = k - i * depth;
      const index = { cx: Math.floor(i / TERRAIN_CHUNK), cz: Math.floor(j / TERRAIN_CHUNK) };
      let entry = byChunk.get(idOf(index));
      if (!entry) byChunk.set(idOf(index), (entry = { index, blocks: [] }));
      entry.blocks.push({ i, j, top });
    }
    for (const id of withMoving) if (!byChunk.has(id)) place(chunks.get(id)!, 'moving', movingBlockGeometry([]));
    for (const { index, blocks } of byChunk.values()) {
      const geometry = movingBlockGeometry(blocks);
      place(chunkAt(index), 'moving', geometry, movingColours(geometry));
    }
    withMoving = new Set(byChunk.keys());
  };

  return {
    receive(view, now) {
      tweens.receive(view, now);
      remembered = terrainAccessor(view);
      for (const index of dirtyChunks(prev, view)) rebuild(index);
      fog.receive(view, now);
      prev = view;
      received++;
    },
    draw(now, onScreen, lights = []) {
      fade.progress = fog.progress(now);
      moveBlocks(now);
      const shown = lights.filter((l) => reaches(l, onScreen)).slice(0, MAX_TERRAIN_LIGHTS);
      // Nothing to upload while there is no light, before and after.
      if (shown.length > 0 || terrainLights.count > 0) {
        shown.forEach(({ position: p, colour, strength, radius }, k) => {
          lightTexels.set([p.x, p.y, p.z, strength], k * 4);
          lightTexels.set([...colour, radius], (MAX_TERRAIN_LIGHTS + k) * 4);
        });
        terrainLights.count = shown.length;
        lightTexture.update(lightTexels);
      }
      for (const index of chunksOver(onScreen, width, depth)) {
        const chunk = chunks.get(idOf(index));
        if (!chunk || chunk.uploaded === received) continue;
        chunk.texture.update(fog.texels(chunk.cx, chunk.cz, chunk.texels));
        chunk.uploaded = received;
      }
    },
    materials,
    meshes,
  };
}

/** Whether `light` reaches over `rect`. */
function reaches({ position: p, radius }: TerrainLight, rect: GroundRect): boolean {
  return p.x + radius >= rect.x0 && p.x - radius <= rect.x1 && p.z + radius >= rect.z0 && p.z - radius <= rect.z1;
}

function applyGeometry(mesh: Mesh, geometry: QuadGeometry, colours?: Float32Array): void {
  const data = new VertexData();
  data.positions = geometry.positions;
  data.normals = geometry.normals;
  data.indices = geometry.indices;
  if (colours) data.colors = colours;
  data.applyToMesh(mesh);
}

/**
 * RGBA per vertex of moving blocks ([48]): block faces in the block colour, and a block top going from the floor
 * colour at floor level to the block colour at full height, so that it meets the floor as floor.
 */
function movingColours({ positions, normals }: QuadGeometry): Float32Array {
  const colours = new Float32Array((positions.length / 3) * 4);
  const [floor, block] = [FLOOR_COLOUR.asArray(), BLOCK_COLOUR.asArray()];
  for (let v = 0; v < positions.length / 3; v++) {
    const s = normals[v * 3 + 1] === 1 ? positions[v * 3 + 1]! / BLOCK_HEIGHT : 1;
    colours.set([...floor.map((c, k) => c * (1 - s) + block[k]! * s), 1], v * 4);
  }
  return colours;
}

function floorLook(m: StandardMaterial): void {
  m.diffuseColor = FLOOR_COLOUR;
  // A unit's inner base face (part of its fill surface, seen through the empty part) lies on the
  // floor at Y = 0. Pushed back in depth, the floor loses to it instead of z-fighting ([41]).
  m.zOffset = 1;
  m.zOffsetUnits = 4;
}

function blockLook(m: StandardMaterial): void {
  m.diffuseColor = BLOCK_COLOUR;
}

/** A moving block's colours are its vertices' ([48]): see `movingColours`. */
function movingLook(m: StandardMaterial): void {
  m.diffuseColor = Color3.White();
}

const LOOKS = { floor: floorLook, block: blockLook, moving: movingLook };
