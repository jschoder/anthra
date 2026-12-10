// The browser build: SimCore in a Worker, the Renderer on the main thread, each AI Player in its own Worker (ADR 0012).
import demoLevel from '../../levels/demo.json';
import demoMatch from '../../levels/demo.match.json';
import { gameRegistries } from '../game/registries';
import { gameVisuals } from '../game/visuals';
import { startRenderer } from '../renderer/renderer';
import type { MatchConfig } from '../sim/config';
import { startBrowserMatch } from './browserMatch';
import type { ViewMessage } from './protocol';

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
// The demo Match config's factions: the same file `run` plays. The browser runs on past its `maxTicks`.
const config: MatchConfig = { factions: demoMatch.factions };

const { sim } = await startBrowserMatch({
  level: demoLevel,
  config,
  seed: crypto.getRandomValues(new Uint32Array(1))[0]!,
  // The human Player's faction view; with no human bound, the Observer view for spectating.
  viewer: config.factions.find((f) => f.player === 'human')?.id ?? 'observer',
  simWorker: () => new Worker(new URL('./simWorker.ts', import.meta.url), { type: 'module' }),
  aiWorker: () => new Worker(new URL('./aiWorker.ts', import.meta.url), { type: 'module' }),
});

// The first view starts the Renderer, and every later one updates what it draws. A failed start isn't retried. With no
// `maxTicks`, the sim posts only views.
sim.addEventListener(
  'message',
  ({ data }: MessageEvent<ViewMessage>) => {
    const renderer = startRenderer(canvas, data.view, { config, unitTypes: gameRegistries.unitTypes, visuals: gameVisuals });
    sim.addEventListener('message', ({ data: later }: MessageEvent<ViewMessage>) => renderer.show(later.view));
  },
  { once: true },
);
