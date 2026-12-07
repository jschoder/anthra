// The sim Worker (ADR 0012): SimCore runs here, on its own Tick clock, and posts a pure-data view every Tick.
import { gameRegistries } from '../game/registries';
import { loadLevel } from '../sim/level';
import { type Match, createMatch } from '../sim/match';
import { type TickClock, createTickClock } from './clock';
import type { ToSimWorker } from './protocol';

let running: { readonly match: Match; readonly clock: TickClock } | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Posts the Observer view, handing its grid buffer over instead of copying it. */
function post(match: Match) {
  const view = match.observerView();
  postMessage(view, { transfer: [view.grid.heights.buffer] });
}

function schedule() {
  clearTimeout(timer);
  const wait = running!.clock.wait();
  if (wait !== Infinity) timer = setTimeout(run, wait);
}

function run() {
  const { match, clock } = running!;
  for (let due = clock.due(performance.now()); due > 0; due--) {
    match.step();
    post(match);
  }
  schedule();
}

addEventListener('message', ({ data }: MessageEvent<ToSimWorker>) => {
  const now = performance.now();
  if (data.type === 'start') {
    const match = createMatch(gameRegistries.unitTypes, loadLevel(data.level), data.config, data.seed);
    running = { match, clock: createTickClock(now) };
    post(match);
  } else {
    if (!running) throw new Error(`sim Worker: '${data.type}' before 'start'`);
    if (data.type === 'speed') running.clock.setSpeed(now, data.speed);
    else running.clock.setPaused(now, data.paused);
  }
  schedule();
});
