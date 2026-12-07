import { Color3, type Material, MaterialPluginBase, Mesh, type Scene, StandardMaterial, VertexData } from '@babylonjs/core';
import { VOID_COLOUR } from './scene';
import { type QuadGeometry, TERRAIN_CHUNK, type TerrainAccessor, chunkGeometry, voidFrameGeometry } from './terrain';

// Terrain look from the terrain prototype ([41]): plain matte, colour belongs to units only.
const FLOOR_COLOUR = Color3.FromHexString('#3a3d42').scale(0.8);
const BLOCK_COLOUR = Color3.FromHexString('#43464c').scale(1.2);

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

function terrainMaterial(name: string, scene: Scene, setUp: (m: StandardMaterial) => void): StandardMaterial {
  const material = new StandardMaterial(name, scene);
  material.specularColor = Color3.Black();
  setUp(material);
  new BelowGroundDiscard(material);
  return material;
}

export interface Terrain {
  readonly materials: readonly Material[];
  readonly meshes: readonly Mesh[];
  /** The block meshes: they cast the sun's shadow ([41]). */
  readonly casters: readonly Mesh[];
}

/**
 * Draws terrain from `cellAt` as TERRAIN_CHUNK × TERRAIN_CHUNK chunk meshes (floor and blocks), plus
 * the void plane around the map. Built once: rebuilding dirty chunks arrives with fog (ticket 12).
 */
export function createTerrain(scene: Scene, width: number, depth: number, cellAt: TerrainAccessor): Terrain {
  const floor = terrainMaterial('floor', scene, (m) => {
    m.diffuseColor = FLOOR_COLOUR;
    // A unit's inner base face (part of its fill surface, seen through the empty part) lies on the
    // floor at Y = 0. Pushed back in depth, the floor loses to it instead of z-fighting ([41]).
    m.zOffset = 1;
    m.zOffsetUnits = 4;
  });
  const block = terrainMaterial('block', scene, (m) => (m.diffuseColor = BLOCK_COLOUR));
  const voidPlane = terrainMaterial('void', scene, (m) => {
    m.disableLighting = true;
    m.diffuseColor = Color3.Black();
    m.emissiveColor = Color3.FromHexString(VOID_COLOUR);
  });
  const meshes: Mesh[] = [];
  const add = (name: string, geometry: QuadGeometry, material: Material): Mesh | undefined => {
    if (geometry.indices.length === 0) return undefined;
    const mesh = new Mesh(name, scene);
    const data = new VertexData();
    data.positions = geometry.positions;
    data.normals = geometry.normals;
    data.indices = geometry.indices;
    data.applyToMesh(mesh);
    mesh.material = material;
    mesh.isPickable = false;
    mesh.receiveShadows = material !== voidPlane;
    meshes.push(mesh);
    return mesh;
  };
  const casters: Mesh[] = [];
  for (let cx = 0; cx * TERRAIN_CHUNK < width; cx++) {
    for (let cz = 0; cz * TERRAIN_CHUNK < depth; cz++) {
      const chunk = chunkGeometry(cellAt, width, depth, cx, cz);
      add(`floor ${cx},${cz}`, chunk.floor, floor);
      const blocks = add(`block ${cx},${cz}`, chunk.block, block);
      if (blocks) casters.push(blocks);
    }
  }
  add('void', voidFrameGeometry(width, depth), voidPlane);
  return { materials: [floor, block, voidPlane], meshes, casters };
}
