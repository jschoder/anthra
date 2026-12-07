// The browser build: SimCore in a Worker, the Renderer on the main thread (ADR 0012).
import demoLevel from '../../levels/demo.json';
import { gameRegistries } from '../game/registries';
import { gameVisuals } from '../game/visuals';
import { startRenderer } from '../renderer/renderer';
import type { MatchConfig } from '../sim/config';
import type { ObserverView } from '../sim/match';
import type { ToSimWorker } from './protocol';

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const worker = new Worker(new URL('./simWorker.ts', import.meta.url), { type: 'module' });
const config: MatchConfig = { factions: [] };

// The first view starts the Renderer, and every later one updates what it draws. A failed start isn't retried.
worker.addEventListener(
  'message',
  ({ data }: MessageEvent<ObserverView>) => {
    const show = startRenderer(canvas, data, { config, unitTypes: gameRegistries.unitTypes, visuals: gameVisuals });
    worker.addEventListener('message', ({ data: later }: MessageEvent<ObserverView>) => show(later));
  },
  { once: true },
);

const start: ToSimWorker = {
  type: 'start',
  level: demoLevel,
  config,
  seed: crypto.getRandomValues(new Uint32Array(1))[0]!,
};
worker.postMessage(start);
