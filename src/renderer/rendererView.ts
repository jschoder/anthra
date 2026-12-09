import type { TerrainMemory } from '../sim/faction';
import type { Flag } from '../sim/flags';
import type { ObserverView } from '../sim/match';
import type { FactionView, ObservableUnit } from '../sim/view';

/**
 * What the Renderer draws from ([37]): a Faction view's terrain, units, deaths and Flags, pure data. Grid data is
 * typed arrays with Cell (i, j) at index `i * depth + j`, as in the view.
 */
export interface RendererView {
  readonly bounds: { readonly width: number; readonly depth: number };
  /** Terrain memory: drawn terrain comes from it alone ([41]). */
  readonly memory: TerrainMemory;
  /** 1 for each cell in the Visible set. */
  readonly visible: Uint8Array;
  /** Every unit the view shows, with what any faction seeing it may know. */
  readonly units: readonly ObservableUnit[];
  /** The units the last Tick's Deaths removed in sight ([30]): those drawn until now become Corpses ([40]). */
  readonly deaths: readonly ObservableUnit[];
  /** The Flags the view shows: a faction's own, or every faction's in the Observer view ([37]). */
  readonly flags: readonly Flag[];
}

/**
 * What the Renderer draws of `view`. A Faction view gives its Terrain memory, its Visible set, its
 * own units and the others it sees. The Observer view, for spectating, draws as one that has explored
 * and sees every cell, so it shows the whole map lit: once faded in, it never fades.
 */
export function rendererView(view: FactionView | ObserverView): RendererView {
  if ('memory' in view) return { bounds: view.bounds, memory: view.memory, visible: view.visible, units: [...view.ownUnits, ...view.visibleOthers], deaths: view.deaths, flags: view.flags };
  const { width, depth, heights } = view.grid;
  const all = new Uint8Array(width * depth).fill(1);
  return { bounds: { width, depth }, memory: { heights, explored: all }, visible: all, units: view.units, deaths: view.deaths, flags: view.flags };
}

/** The view of a `width` × `depth` map that has explored and sees nothing, and holds no death or Flag: what the Renderer knows before the first view. */
export function nothingSeen(width: number, depth: number): RendererView {
  const none = new Uint8Array(width * depth);
  return { bounds: { width, depth }, memory: { heights: none, explored: none }, visible: none, units: [], deaths: [], flags: [] };
}
