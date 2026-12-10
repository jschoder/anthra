import { TICK_MS } from '../sim/match';
import { type RendererView, nothingSeen } from './rendererView';
import { BLOCK_HEIGHT, forEachChange } from './terrain';

/** A block seen raised or lowered rises or sinks over this, in ms of sim time ([48]). Placeholder, tuned later. */
export const TERRAIN_TWEEN_MS = 500;

/** A cell's tween: its block top goes from `from` to `to`, starting when the drawn Tick reaches `tick`. */
interface Tween {
  readonly from: number;
  readonly to: number;
  readonly tick: number;
}

export interface TerrainTweens {
  /**
   * Takes the newest view, which arrived at wall-clock `now` (ms). Each view is one Tick. A cell whose Terrain
   * memory changed tweens if it is visible in this view and the one before, from the top it shows; any other
   * change swaps at once, ending a tween the cell had.
   */
  receive(view: Pick<RendererView, 'memory' | 'visible'>, now: number): void;
  /** Whether cell index `k` (`i * depth + j`) is tweening: drawn by its moving block alone. */
  has(k: number): boolean;
  /**
   * At wall-clock `now`, one Tick behind as units are: the tweening cells' block tops, by cell index, and the
   * cells whose tween is over, which are dropped (reported once).
   */
  drawnAt(now: number): { moving: ReadonlyMap<number, number>; ended: number[] };
}

const top = (heights: Uint8Array, k: number) => (heights[k]! >= 1 ? BLOCK_HEIGHT : 0);
/** Ease-in/ease-out, exactly 0 at 0 and 1 at 1. */
const ease = (s: number) => s * s * (3 - 2 * s);

/**
 * Terrain change as drawn ([48]): a block the viewer sees raised or lowered rises or sinks over
 * TERRAIN_TWEEN_MS of sim time, so pause and game speed apply, as for the Corpse ([40]). Like the Corpse it
 * counts sim time in views, and starts when the drawn Tick reaches the change's.
 */
export function createTerrainTweens(width: number, depth: number): TerrainTweens {
  const tweens = new Map<number, Tween>();
  let prev: Pick<RendererView, 'memory' | 'visible'> = nothingSeen(width, depth);
  /** When the newest view arrived. */
  let arrived = 0;
  /** The newest view's Tick, counted in views from the first, 0. */
  let tick = -1;
  /** The Tick drawn at wall-clock `now`: one behind the newest view, never past it. */
  const drawnTick = (now: number) => tick - 1 + Math.min(1, (now - arrived) / TICK_MS);
  /** How far `tween` is at drawn Tick `drawn`, 0 to 1. */
  const progress = ({ tick: start }: Tween, drawn: number) => Math.min(1, Math.max(0, ((drawn - start) * TICK_MS) / TERRAIN_TWEEN_MS));
  /** `tween`'s block top at progress `s`: exactly `from` at 0, `to` at 1. */
  const topAt = ({ from, to }: Tween, s: number) => from * (1 - ease(s)) + to * ease(s);
  return {
    receive(view, now) {
      const shownTick = drawnTick(now);
      tick++;
      forEachChange(prev.memory.heights, view.memory.heights, (k) => {
        if (prev.visible[k] !== 1 || view.visible[k] !== 1) {
          tweens.delete(k);
          return;
        }
        const tween = tweens.get(k);
        const from = tween ? topAt(tween, progress(tween, shownTick)) : top(prev.memory.heights, k);
        tweens.set(k, { from, to: top(view.memory.heights, k), tick });
      });
      prev = view;
      arrived = now;
    },
    has: (k) => tweens.has(k),
    drawnAt(now) {
      const drawn = drawnTick(now);
      const moving = new Map<number, number>();
      const ended: number[] = [];
      for (const [k, tween] of tweens) {
        const s = progress(tween, drawn);
        if (s >= 1) {
          tweens.delete(k);
          ended.push(k);
        } else moving.set(k, topAt(tween, s));
      }
      return { moving, ended };
    },
  };
}
