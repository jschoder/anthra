// The browser build: SimCore in a Worker, the Renderer on the main thread (ADR 0012).
import demoLevel from '../../levels/demo.json';
import { startRenderer } from '../renderer/renderer';
import type { ObserverView } from '../sim/match';
import type { ToSimWorker } from './protocol';

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const worker = new Worker(new URL('./simWorker.ts', import.meta.url), { type: 'module' });

// The first view starts the Renderer. Later views hold nothing it draws yet: units (tickets 06, 09) and fog (12) will.
worker.addEventListener('message', ({ data }: MessageEvent<ObserverView>) => startRenderer(canvas, data), { once: true });

const start: ToSimWorker = {
  type: 'start',
  level: demoLevel,
  config: { factions: [] },
  seed: crypto.getRandomValues(new Uint32Array(1))[0]!,
};
worker.postMessage(start);
