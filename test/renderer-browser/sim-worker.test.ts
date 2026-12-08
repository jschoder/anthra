import { expect, test } from 'vitest';
import type { FromSimWorker, ToSimWorker } from '../../src/browser/protocol';
import { cell } from '../../src/sim/coords';
import { packedCellAt } from '../../src/sim/grid';
import { type ObserverView, TICK_MS } from '../../src/sim/match';
import type { FactionView } from '../../src/sim/view';
import { human, levelJson } from '../fixtures/world';

/** A sim Worker, and what it has posted. `viewCount(n)` resolves once it has posted `n` views. */
function simWorker<View extends FromSimWorker>() {
  const worker = new Worker(new URL('../../src/browser/simWorker.ts', import.meta.url), { type: 'module' });
  const views: View[] = [];
  const errors: string[] = [];
  worker.onerror = (e) => errors.push(e.message);
  const viewCount = (n: number) =>
    new Promise<void>((resolve) => {
      worker.onmessage = (e: MessageEvent<View>) => {
        views.push(e.data);
        if (views.length === n) resolve();
      };
    });
  const send = (message: ToSimWorker) => worker.postMessage(message);
  return { worker, views, errors, viewCount, send };
}

test('the sim Worker runs the Match on its own Tick clock and posts a pure-data view every Tick', async () => {
  const { worker, views, errors, viewCount, send } = simWorker<ObserverView>();
  try {
    const firstTwo = viewCount(2);
    send({ type: 'start', level: levelJson(['.#', '..']), config: { factions: [] }, seed: 1, viewer: 'observer' });
    await firstTwo;
    expect(views.map((v) => v.tick)).toEqual([0, 1]);
    const { grid } = views[1]!;
    expect(grid.heights).toBeInstanceOf(Uint8Array);
    expect([cell(0, 0), cell(0, 1), cell(1, 0), cell(1, 1)].map((c) => packedCellAt(grid, c).height)).toEqual([0, 1, 0, 0]);

    send({ type: 'pause', paused: true });
    const posted = views.length;
    await new Promise((resolve) => setTimeout(resolve, 3 * TICK_MS));
    expect(views.length - posted).toBeLessThanOrEqual(1); // at most one already in flight
    const resumed = viewCount(views.length + 1);
    send({ type: 'pause', paused: false });
    await resumed;
    expect(views.at(-1)!.tick).toBe(views.at(-2)!.tick + 1);
    expect(errors).toEqual([]);
  } finally {
    worker.terminate();
  }
});

test("bound to a faction, the sim Worker posts that faction's view, its grid data as typed arrays", async () => {
  const { worker, views, errors, viewCount, send } = simWorker<FactionView>();
  try {
    const first = viewCount(2);
    // Neutral, whose Terrain memory starts as the full Grid: no player faction has units to explore with.
    send({ type: 'start', level: levelJson(['.#', '..'], 1), config: human(1), seed: 1, viewer: 0 });
    await first;
    const view = views[1]!;
    expect(view.factionId).toBe(0);
    expect(view.bounds).toEqual({ width: 2, depth: 2 });
    for (const data of [view.memory.heights, view.memory.explored, view.visible]) expect(data).toBeInstanceOf(Uint8Array);
    expect([...view.memory.heights]).toEqual([0, 1, 0, 0]);
    expect([...view.memory.explored]).toEqual([1, 1, 1, 1]);
    expect([...view.visible]).toEqual([0, 0, 0, 0]);
    expect('grid' in view).toBe(false);
    expect(errors).toEqual([]);
  } finally {
    worker.terminate();
  }
});
