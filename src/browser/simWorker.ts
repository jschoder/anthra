// The sim Worker (ADR 0012): SimCore runs here, on its own Tick clock, and posts a pure-data view every Tick.
import { gameRegistries } from '../game/registries';
import { loadLevel } from '../sim/level';
import type { FactionId } from '../sim/config';
import { type Match, type PlayerInput, createMatch } from '../sim/match';
import { type TickClock, createTickClock } from './clock';
import type { FromSimWorker, ToSimWorker, Viewer } from './protocol';

let running: { readonly match: Match; readonly clock: TickClock; readonly viewer: Viewer } | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
/** The inputs that arrived since the last Tick, per faction in arrival order. */
let queued = new Map<FactionId, PlayerInput[]>();

/** Posts the viewer's view, handing its grid buffers over instead of copying them. */
function post() {
  const { match, viewer } = running!;
  if (viewer === 'observer') {
    const view: FromSimWorker = match.observerView();
    postMessage(view, { transfer: [view.grid.heights.buffer] });
  } else {
    const view: FromSimWorker = match.factionView(viewer);
    postMessage(view, { transfer: [view.memory.heights.buffer, view.memory.explored.buffer, view.visible.buffer] });
  }
}

function schedule() {
  clearTimeout(timer);
  const wait = running!.clock.wait();
  if (wait !== Infinity) timer = setTimeout(run, wait);
}

function run() {
  const { match, clock } = running!;
  for (let due = clock.due(performance.now()); due > 0; due--) {
    match.step(queued, 'drop');
    queued = new Map();
    post();
  }
  schedule();
}

addEventListener('message', ({ data }: MessageEvent<ToSimWorker>) => {
  const now = performance.now();
  if (data.type === 'start') {
    const match = createMatch(gameRegistries.unitTypes, loadLevel(data.level), data.config, data.seed);
    running = { match, clock: createTickClock(now), viewer: data.viewer };
    post();
  } else {
    if (!running) throw new Error(`sim Worker: '${data.type}' before 'start'`);
    if (data.type === 'inputs') {
      // No reschedule: the clock is unchanged, and rescheduling from now would put the next Tick off.
      queued.set(data.factionId, [...(queued.get(data.factionId) ?? []), ...data.inputs]);
      return;
    }
    if (data.type === 'speed') running.clock.setSpeed(now, data.speed);
    else running.clock.setPaused(now, data.paused);
  }
  schedule();
});
