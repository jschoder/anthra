import { expect, test } from 'vitest';
import type { ToSimWorker } from '../../src/browser/protocol';
import { cell } from '../../src/sim/coords';
import { packedCellAt } from '../../src/sim/grid';
import { type ObserverView, TICK_MS } from '../../src/sim/match';
import { levelJson } from '../fixtures/world';

test('the sim Worker runs the Match on its own Tick clock and posts a pure-data view every Tick', async () => {
  const worker = new Worker(new URL('../../src/browser/simWorker.ts', import.meta.url), { type: 'module' });
  const views: ObserverView[] = [];
  const errors: string[] = [];
  worker.onerror = (e) => errors.push(e.message);
  const viewCount = (n: number) =>
    new Promise<void>((resolve) => {
      worker.onmessage = (e: MessageEvent<ObserverView>) => {
        views.push(e.data);
        if (views.length === n) resolve();
      };
    });
  const send = (message: ToSimWorker) => worker.postMessage(message);
  try {
    const firstTwo = viewCount(2);
    send({ type: 'start', level: levelJson(['.#', '..']), config: { factions: [] }, seed: 1 });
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
