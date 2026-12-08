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
import { FOG_TEXTURE_SIZE, createFog } from './fog';
import { type RendererView, nothingSeen } from './rendererView';
import { VOID_COLOUR } from './scene';
import type { GroundRect } from './sun';
import { type ChunkIndex, type QuadGeometry, TERRAIN_CHUNK, chunkGeometry, chunksOver, dirtyChunks, terrainAccessor, voidFrameGeometry } from './terrain';

// Terrain look from the terrain prototype ([41]): plain matte, colour belongs to units only.
const FLOOR_COLOUR = Color3.FromHexString('#3a3d42').scale(0.8);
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

/** What a chunk's fog shader reads: where the chunk starts, and its fog texture. */
interface FogSource {
  readonly cx: number;
  readonly cz: number;
  readonly texture: RawTexture;
}

/**
 * Fog shading ([41]): the lit colour goes toward void by the fog amount `k`, `mix(lit, VOID, k)`. `k`
 * is the chunk's texture sampled bilinearly at the fragment's world X/Z (so a boundary ramps over
 * ±0.5 cell), mixed from its start to its target by the shared fade progress.
 */
class TerrainFog extends MaterialPluginBase {
  constructor(
    material: Material,
    private readonly source: FogSource,
    private readonly fade: { progress: number },
  ) {
    super(material, 'TerrainFog', 210);
    this._enable(true);
  }

  override getClassName(): string {
    return 'TerrainFog';
  }

  override getSamplers(samplers: string[]): void {
    samplers.push('fogTexture');
  }

  override getUniforms() {
    return {
      ubo: [
        { name: 'fogOrigin', size: 2, type: 'vec2' },
        { name: 'fogProgress', size: 1, type: 'float' },
        { name: 'fogVoid', size: 3, type: 'vec3' },
      ],
      fragment: 'uniform vec2 fogOrigin;\nuniform float fogProgress;\nuniform vec3 fogVoid;',
    };
  }

  override bindForSubMesh(uniformBuffer: UniformBuffer): void {
    uniformBuffer.updateFloat2('fogOrigin', this.source.cx * TERRAIN_CHUNK, this.source.cz * TERRAIN_CHUNK);
    uniformBuffer.updateFloat('fogProgress', this.fade.progress);
    uniformBuffer.updateColor3('fogVoid', VOID);
    uniformBuffer.setTexture('fogTexture', this.source.texture);
  }

  override getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType !== 'fragment') return null;
    // Texel t holds the cell at origin + t - 1, centred at origin + t - 0.5. A block face lies on a
    // cell boundary, so it samples a hair inside its own block. No semicolons in GLSL comments.
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'uniform sampler2D fogTexture;',
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `
        vec2 fogAt = vPositionW.xz - normalW.xz * 0.01;
        vec2 fogK = texture2D(fogTexture, (fogAt - fogOrigin + 1.0) / ${FOG_TEXTURE_SIZE.toFixed(1)}).rg;
        color.rgb = mix(color.rgb, fogVoid, mix(fogK.r, fogK.g, fogProgress));`,
    };
  }
}

/** A chunk as drawn: its meshes, made when they first have something to draw, and its fog texture. */
interface Chunk extends FogSource, ChunkIndex {
  floor?: Mesh;
  block?: Mesh;
  readonly texels: Uint8Array;
  /** How many views had arrived when its texture was last uploaded. */
  uploaded: number;
}

export interface Terrain {
  /**
   * Takes the newest view, which arrived at wall-clock `now` (ms): rebuilds the chunks whose Terrain
   * memory changed, and starts the fog fades.
   */
  receive(view: RendererView, now: number): void;
  /** Before each frame at `now`: sets the fog fade, and uploads the out-of-date fog textures of chunks over `onScreen`. */
  draw(now: number, onScreen: GroundRect): void;
  readonly materials: readonly Material[];
  readonly meshes: readonly Mesh[];
}

/**
 * Draws a `width` × `depth` map's terrain from the views it receives ([41]): TERRAIN_CHUNK ×
 * TERRAIN_CHUNK chunk meshes (floor and blocks), each with its own fog texture, plus the void plane
 * around the map. Only chunks something was explored in are built. New block meshes join `casters`.
 */
export function createTerrain(scene: Scene, width: number, depth: number, casters: AbstractMesh[]): Terrain {
  const fog = createFog(width, depth);
  const fade = { progress: 1 };
  const materials: Material[] = [];
  const meshes: Mesh[] = [];
  const material = (name: string, setUp: (m: StandardMaterial) => void, fogSource?: FogSource): StandardMaterial => {
    const m = new StandardMaterial(name, scene);
    m.specularColor = Color3.Black();
    setUp(m);
    new BelowGroundDiscard(m);
    if (fogSource) new TerrainFog(m, fogSource, fade);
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

  /** Sets a chunk mesh to `geometry`, making it and its material on first use, and hiding it while empty. */
  const place = (chunk: Chunk, kind: 'floor' | 'block', geometry: QuadGeometry) => {
    let built = chunk[kind];
    if (geometry.indices.length === 0) {
      built?.setEnabled(false);
      return;
    }
    if (!built) {
      const name = `${kind} ${chunk.cx},${chunk.cz}`;
      built = chunk[kind] = newMesh(name, material(name, kind === 'floor' ? floorLook : blockLook, chunk));
      built.receiveShadows = true;
      if (kind === 'block') casters.push(built);
    }
    applyGeometry(built, geometry);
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

  return {
    receive(view, now) {
      const cellAt = terrainAccessor(view);
      for (const index of dirtyChunks(prev, view)) {
        const chunk = chunkAt(index);
        const { floor, block } = chunkGeometry(cellAt, width, depth, index.cx, index.cz);
        place(chunk, 'floor', floor);
        place(chunk, 'block', block);
      }
      fog.receive(view, now);
      prev = view;
      received++;
    },
    draw(now, onScreen) {
      fade.progress = fog.progress(now);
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

function applyGeometry(mesh: Mesh, geometry: QuadGeometry): void {
  const data = new VertexData();
  data.positions = geometry.positions;
  data.normals = geometry.normals;
  data.indices = geometry.indices;
  data.applyToMesh(mesh);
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
