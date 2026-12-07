import { TICK_MS } from '../sim/match';

/** The browser Worker's Tick clock. Game speed and pause scale wall-clock time between Ticks, and nothing else. */
export interface TickClock {
  /** How many Ticks have fallen due by wall-clock time `now` (ms). Those Ticks are consumed. */
  due(now: number): number;
  /** Wall-clock ms from the last `due` or setting until the next Tick falls due; Infinity while paused. */
  wait(): number;
  setSpeed(now: number, speed: number): void;
  setPaused(now: number, paused: boolean): void;
}

export function createTickClock(start: number): TickClock {
  let last = start;
  /** Game time (ms) not yet turned into Ticks. */
  let banked = 0;
  let speed = 1;
  let paused = false;
  const advance = (now: number) => {
    if (!paused) banked += (now - last) * speed;
    last = now;
  };
  return {
    due(now) {
      advance(now);
      const ticks = Math.floor(banked / TICK_MS);
      banked -= ticks * TICK_MS;
      return ticks;
    },
    wait: () => (paused ? Infinity : (TICK_MS - banked) / speed),
    setSpeed(now, value) {
      if (!(value > 0 && Number.isFinite(value))) throw new Error(`speed must be positive and finite, got ${value}`);
      advance(now);
      speed = value;
    },
    setPaused(now, value) {
      advance(now);
      paused = value;
    },
  };
}
