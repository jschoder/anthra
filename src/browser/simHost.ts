// The sim Worker (ADR 0012): SimCore runs here, on its own Tick clock, and posts a pure-data view every Tick.
import type { Checkpoint, StampedInput } from '../harness/replay';
import { loadLevel } from '../sim/level';
import type { FactionId } from '../sim/config';
import { HASH_INTERVAL, type Match, type PlayerInput, type Tick, createMatch } from '../sim/match';
import type { UnitTypeRegistry } from '../sim/unitType';
import { type TickClock, createTickClock } from './clock';
import type { FactionView } from '../sim/view';
import type { AiPort, FromSimWorker, ToSimWorker, ViewMessage, Viewer } from './protocol';

/** Runs the sim Worker over `unitTypes`: the game's, or a test entry's fixture registry ([ADR 0013]). */
export function hostSim(unitTypes: UnitTypeRegistry): void {
  let running:
    | {
        readonly match: Match;
        readonly clock: TickClock;
        readonly viewer: Viewer;
        readonly ais: readonly AiPort[];
        readonly maxTicks?: Tick;
        tick: Tick;
        readonly inputs: StampedInput[];
        readonly checkpoints: Checkpoint[];
      }
    | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The inputs that arrived since the last Tick, per faction in arrival order. */
  let queued = new Map<FactionId, PlayerInput[]>();

  const ended = () => running!.tick === running!.maxTicks;

  /** Posts the viewer's view, and each AI Player its faction's, handing grid buffers over instead of copying them. */
  function post() {
    const { match, viewer, ais } = running!;
    if (viewer === 'observer') {
      const view = match.observerView();
      postMessage({ type: 'view', view } satisfies FromSimWorker, { transfer: [view.grid.heights.buffer] });
    } else {
      postFactionView(globalThis, viewer);
    }
    for (const { factionId, port } of ais) postFactionView(port, factionId);
  }

  /** `to` is the Worker scope (the viewer) or an AI Player's port. */
  function postFactionView(to: { postMessage(message: unknown, options: StructuredSerializeOptions): void }, factionId: FactionId) {
    const view = running!.match.factionView(factionId);
    const transfer = [view.memory.heights.buffer, view.memory.explored.buffer, view.visible.buffer];
    to.postMessage({ type: 'view', view } satisfies ViewMessage<FactionView>, { transfer });
  }

  function schedule() {
    clearTimeout(timer);
    const wait = running!.clock.wait();
    if (wait !== Infinity && !ended()) timer = setTimeout(run, wait);
  }

  /** Runs one Tick, stamping the inputs it applied, as `runMatch` does headless. */
  function step() {
    const { match, inputs, checkpoints } = running!;
    const given = queued;
    queued = new Map();
    const dropped = new Set<string>();
    const tick = match.step(given, (factionId, k) => dropped.add(`${factionId}:${k}`));
    running!.tick = tick;
    for (const factionId of [...given.keys()].sort((a, b) => a - b)) {
      for (const [k, input] of given.get(factionId)!.entries()) {
        if (!dropped.has(`${factionId}:${k}`)) inputs.push({ tick, factionId, input });
      }
    }
    if (tick % HASH_INTERVAL === 0 || ended()) checkpoints.push({ tick, hash: match.stateHash() });
  }

  function run() {
    for (let due = running!.clock.due(performance.now()); due > 0 && !ended(); due--) {
      step();
      post();
    }
    if (!ended()) return schedule();
    const { tick, inputs, checkpoints } = running!;
    postMessage({ type: 'end', record: { finalTick: tick, inputs, checkpoints } } satisfies FromSimWorker);
  }

  /** Queues inputs for the next Tick. No reschedule: the clock is unchanged, and rescheduling from now would put the next Tick off. */
  function queue(factionId: FactionId, inputs: readonly PlayerInput[]) {
    queued.set(factionId, [...(queued.get(factionId) ?? []), ...inputs]);
  }

  function receive({ data }: MessageEvent<ToSimWorker>) {
    const now = performance.now();
    if (data.type === 'start') {
      const match = createMatch(unitTypes, loadLevel(data.level), data.config, data.seed);
      const { viewer, ais, maxTicks } = data;
      const checkpoints = [{ tick: 0, hash: match.stateHash() }];
      running = { match, clock: createTickClock(now), viewer, ais, maxTicks, tick: 0, inputs: [], checkpoints };
      // An AI Player posts the human client's `inputs` message on its port, for its own faction only ([23], [30]).
      for (const { factionId, port } of ais) {
        port.onmessage = ({ data: message }: MessageEvent<Extract<ToSimWorker, { type: 'inputs' }>>) => queue(factionId, message.inputs);
      }
      post();
      return run(); // no Tick is due yet, but `maxTicks` 0 ends here
    }
    if (!running) throw new Error(`sim Worker: '${data.type}' before 'start'`);
    if (data.type === 'inputs') return queue(data.factionId, data.inputs);
    if (data.type === 'speed') running.clock.setSpeed(now, data.speed);
    else running.clock.setPaused(now, data.paused);
    schedule();
  }

  addEventListener('message', receive);
}
