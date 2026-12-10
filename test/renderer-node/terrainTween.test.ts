import { describe, expect, test } from 'vitest';
import { BLOCK_HEIGHT } from '../../src/renderer/terrain';
import { TERRAIN_TWEEN_MS, type TerrainTweens, createTerrainTweens } from '../../src/renderer/terrainTween';
import { TICK_MS } from '../../src/sim/match';
import { rendererViewOf } from '../fixtures/rendererView';

/** The tweening cells' drawn block tops at `now`, by cell index, and the cells whose tween ended. */
const frame = (tweens: TerrainTweens, now: number) => {
  const { moving, ended } = tweens.drawnAt(now);
  return { moving: Object.fromEntries(moving), ended };
};

/**
 * Feeds the views of Ticks 0, 1, … (see `rendererViewOf`, one string per cell along X) as wall-clock time passes,
 * view k arriving at `arrival(k)`: `before` until Tick CHANGE, `after` from then on. Returns the frame at `now`.
 */
const CHANGE = 1;
const timeline = (before: string[], after: string[], arrival = (k: number) => k * TICK_MS) => {
  const tweens = createTerrainTweens(before.length, 1);
  let next = 0;
  const at = (now: number) => {
    for (; arrival(next) <= now; next++) tweens.receive(rendererViewOf(next < CHANGE ? before : after), arrival(next));
    return frame(tweens, now);
  };
  return { tweens, at };
};

/** Views arrive on time, so the Tick drawn at wall-clock `now` is now / TICK_MS − 1: a change's tween is `age` ms in at this time. */
const tweenAt = (age: number) => (CHANGE + 1) * TICK_MS + age;

describe('terrain change', () => {
  test('T48.6 a cell whose memory changed tweens only if it is visible in both the previous and the current view; otherwise it swaps at once', () => {
    // Per cell: seen sinking, seen rising, only now in sight, only before, in neither, newly explored, unchanged.
    const before = ['#', '.', '=', '#', '=', '?', '#'];
    const after = ['.', '#', '.', ':', ':', '#', '#'];
    const { tweens, at } = timeline(before, after);
    for (const age of [-TICK_MS, 0, TERRAIN_TWEEN_MS / 2, TERRAIN_TWEEN_MS - 1]) {
      expect(Object.keys(at(tweenAt(age)).moving), `at ${age}`).toEqual(['0', '1']);
      expect(before.map((_, k) => tweens.has(k)), `at ${age}`).toEqual([true, true, false, false, false, false, false]);
    }
    expect(at(tweenAt(TERRAIN_TWEEN_MS))).toEqual({ moving: {}, ended: [0, 1] });
    expect(before.map((_, k) => tweens.has(k))).toEqual(before.map(() => false));
  });

  test('T48.6 a tweening cell whose memory changes out of sight swaps at once', () => {
    const tweens = createTerrainTweens(2, 1);
    tweens.receive(rendererViewOf(['#', '.']), 0);
    tweens.receive(rendererViewOf(['.', '.']), TICK_MS);
    expect(tweens.has(0)).toBe(true);
    // Out of sight, then back changed again: it wasn't visible in the view before.
    tweens.receive(rendererViewOf([':', '.']), 2 * TICK_MS);
    expect(tweens.has(0), 'out of sight, unchanged').toBe(true);
    tweens.receive(rendererViewOf(['#', '.']), 3 * TICK_MS);
    expect(tweens.has(0)).toBe(false);
    expect(frame(tweens, 3 * TICK_MS)).toEqual({ moving: {}, ended: [] });
  });

  test('T48.7 the tweened block top is exactly at its old height until the tween starts, moves steadily, and ends exactly at the new one', () => {
    for (const [before, after, from, to] of [
      ['#', '.', BLOCK_HEIGHT, 0],
      ['.', '#', 0, BLOCK_HEIGHT],
    ] as const) {
      const { tweens, at } = timeline([before], [after]);
      for (const age of [-TICK_MS, -TICK_MS / 2, 0]) expect(at(tweenAt(age)), `${before} → ${after} at ${age}`).toEqual({ moving: { 0: from }, ended: [] });
      let last: number = from;
      for (let age = 10; age < TERRAIN_TWEEN_MS; age += 10) {
        const top = at(tweenAt(age)).moving[0]!;
        expect(Math.abs(top - to), `${before} → ${after} at ${age}`).toBeLessThan(Math.abs(last - to));
        last = top;
      }
      // At its end the cell is drawn as its chunk has it: at its new height.
      expect(at(tweenAt(TERRAIN_TWEEN_MS)), `${before} → ${after} at its end`).toEqual({ moving: {}, ended: [0] });
      expect(tweens.has(0)).toBe(false);
      expect(at(tweenAt(2 * TERRAIN_TWEEN_MS)), `${before} → ${after} after`).toEqual({ moving: {}, ended: [] });
    }
  });

  test('a second change seen mid-tween restarts the tween from the top shown, toward the new height', () => {
    const tweens = createTerrainTweens(1, 1);
    tweens.receive(rendererViewOf(['#']), 0);
    tweens.receive(rendererViewOf(['.']), TICK_MS);
    let now = TICK_MS;
    for (let k = 2; k * TICK_MS <= 2 * TICK_MS + TERRAIN_TWEEN_MS / 2; k++) tweens.receive(rendererViewOf(['.']), (now = k * TICK_MS));
    const shown = frame(tweens, now + TICK_MS).moving[0]!;
    expect(shown).toBeGreaterThan(0);
    expect(shown).toBeLessThan(BLOCK_HEIGHT);
    // Filled again: from the top shown, it rises.
    tweens.receive(rendererViewOf(['#']), (now += TICK_MS));
    expect(frame(tweens, now).moving[0], 'no jump').toBe(shown);
    let last = shown;
    for (let k = 1; ; k++) {
      tweens.receive(rendererViewOf(['#']), now + k * TICK_MS);
      const { moving, ended } = frame(tweens, now + k * TICK_MS);
      if (ended.length > 0) break;
      expect(moving[0]!, `Tick ${k}`).toBeGreaterThanOrEqual(last);
      expect(moving[0]!, `Tick ${k}`).toBeLessThan(BLOCK_HEIGHT);
      last = moving[0]!;
    }
    expect(last).toBeGreaterThan(shown);
  });

  test('pause holds a tween and game speed scales it: drawn as each view arrives, it is the same whatever the wall-clock time between views', () => {
    const atArrivals = (gap: number) => {
      const { at } = timeline(['#'], ['.'], (k) => k * gap);
      return Array.from({ length: TERRAIN_TWEEN_MS / TICK_MS + CHANGE + 3 }, (_, k) => at(k * gap));
    };
    const onTime = atArrivals(TICK_MS);
    expect(onTime.some(({ moving }) => moving[0]! > 0 && moving[0]! < BLOCK_HEIGHT), 'moving').toBe(true);
    expect(onTime.at(-1), 'over').toEqual({ moving: {}, ended: [] });
    expect(atArrivals(TICK_MS / 2), '2×').toEqual(onTime);
    expect(atArrivals(3 * TICK_MS), '⅓×').toEqual(onTime);
    // Paused: no view comes, and once its Tick is drawn the tween holds.
    const { at } = timeline(['#'], ['.'], (k) => (k <= CHANGE + 2 ? k * TICK_MS : Infinity));
    const held = at((CHANGE + 3) * TICK_MS);
    expect(held.moving[0]).toBeGreaterThan(0);
    for (const later of [10_000, 3_600_000]) expect(at((CHANGE + 3) * TICK_MS + later), `${later} ms later`).toEqual(held);
  });
});
