import type { Cell } from '../sim/coords';
import { type RendererView, nothingSeen } from './rendererView';
import { TERRAIN_CHUNK, forEachChange } from './terrain';

/** Fog amount of an explored cell outside the Visible set: half way from lit to void ([41]). */
export const DIM = 0.5;
/** How long a cell's fog takes to fade to a new view's amount, in wall-clock ms ([41]). Longer than a Tick. */
export const FOG_FADE_MS = 600;
/** Side of a chunk's fog texture, in texels: one per cell of the chunk, plus a 1-texel border from its neighbours. */
export const FOG_TEXTURE_SIZE = TERRAIN_CHUNK + 2;

/** The fog amount `k` a cell is drawn with ([41]): terrain colour is `mix(lit, VOID, k)`. */
export function fogAmount(explored: boolean, visible: boolean): number {
  if (visible) return 0;
  return explored ? DIM : 1;
}

/** `k` as a texel byte: the GPU draws fog in steps of 1/255. */
const byte = (k: number) => Math.round(k * 255);
/** A fade this close to its target is done: closer than the GPU's drawn steps can show. */
const HALF_STEP = 0.5 / 255;

/** `from` to `to` at `s` (GLSL's `mix`): exact at both ends, and exactly `to` when they are equal. */
const mix = (from: number, to: number, s: number) => (from === to ? to : from * (1 - s) + to * s);

export interface Fog {
  /** Takes the newest view, which arrived at wall-clock `now` (ms). */
  receive(view: RendererView, now: number): void;
  /** How far, 0 to 1, every fading cell is from its start toward its target at `now`. */
  progress(now: number): number;
  /** The `k` Cell `c` is drawn with at `now`. */
  shownAt(c: Cell, now: number): number;
  /**
   * Writes chunk (cx, cz)'s fog texture into `out` and returns it: FOG_TEXTURE_SIZE² texels of two
   * bytes, the `k` a cell showed when the newest view arrived and the newest view's `k`, which the
   * shader mixes by `progress`. Texel (tx, tz), at `(tz · FOG_TEXTURE_SIZE + tx) · 2`, holds the cell
   * at (cx · TERRAIN_CHUNK + tx − 1, cz · TERRAIN_CHUNK + tz − 1). The border copies the neighbouring
   * chunks' edge cells, so bilinear sampling is seamless across chunks; beyond the map edge it is void.
   */
  texels(cx: number, cz: number, out: Uint8Array): Uint8Array;
}

/**
 * The Renderer's fog over a `width` × `depth` map ([41]). Each cell fades to the newest view's `k`
 * over FOG_FADE_MS. A cell still fading when the next view arrives starts again from the `k` it shows
 * then, so its shade never jumps. Only cells whose explored or visible bit changed start to fade.
 * Before the first view nothing is explored, so the first view fades in from void.
 */
export function createFog(width: number, depth: number): Fog {
  // Per cell, at index `i * depth + j` ([41]: the full k arrays stay on the CPU).
  /** The newest view's `k`. */
  const target = new Float32Array(width * depth).fill(1);
  /** The `k` shown when the newest view arrived: the start of the cell's fade, or its target if it isn't fading. */
  const start = new Float64Array(width * depth).fill(1);
  /** The cells whose start and target differ, and a flag per cell that it is in the list. */
  const fading: number[] = [];
  const isFading = new Uint8Array(width * depth);
  let prev = nothingSeen(width, depth);
  let arrived = -Infinity;
  const progress = (now: number) => Math.min(1, (now - arrived) / FOG_FADE_MS);
  return {
    receive(view, now) {
      const s = progress(now);
      for (const index of fading) start[index] = mix(start[index]!, target[index]!, s);
      const retarget = (index: number) => {
        const next = fogAmount(view.memory.explored[index] === 1, view.visible[index] === 1);
        if (next === target[index]) return;
        target[index] = next;
        if (!isFading[index]) {
          isFading[index] = 1;
          fading.push(index);
        }
      };
      forEachChange(prev.memory.explored, view.memory.explored, retarget);
      forEachChange(prev.visible, view.visible, retarget);
      // Restarting from the shown k never quite arrives while views keep coming, so a fade ends within half a drawn step.
      let kept = 0;
      for (const index of fading) {
        if (Math.abs(start[index]! - target[index]!) > HALF_STEP) fading[kept++] = index;
        else {
          start[index] = target[index]!;
          isFading[index] = 0;
        }
      }
      fading.length = kept;
      prev = view;
      arrived = now;
    },
    progress,
    shownAt(c, now) {
      const index = c.i * depth + c.j;
      return mix(start[index]!, target[index]!, progress(now));
    },
    texels(cx, cz, out) {
      const [x0, z0] = [cx * TERRAIN_CHUNK - 1, cz * TERRAIN_CHUNK - 1];
      for (let tz = 0; tz < FOG_TEXTURE_SIZE; tz++) {
        const z = z0 + tz;
        for (let tx = 0; tx < FOG_TEXTURE_SIZE; tx++) {
          const x = x0 + tx;
          const o = (tz * FOG_TEXTURE_SIZE + tx) * 2;
          if (x < 0 || z < 0 || x >= width || z >= depth) {
            out[o] = out[o + 1] = 255;
            continue;
          }
          out[o] = byte(start[x * depth + z]!);
          out[o + 1] = byte(target[x * depth + z]!);
        }
      }
      return out;
    },
  };
}
