import { describe, expect, test } from 'vitest';
import { createTickClock } from '../../src/browser/clock';
import { TICK_MS } from '../../src/sim/match';

describe('Tick clock (browser Worker)', () => {
  test('at speed 1 one Tick is due per TICK_MS of wall-clock time, and the remainder carries over', () => {
    const clock = createTickClock(1000);
    expect(clock.due(1000 + TICK_MS / 2)).toBe(0);
    expect(clock.due(1000 + TICK_MS)).toBe(1);
    expect(clock.due(1000 + 3.5 * TICK_MS)).toBe(2);
    expect(clock.due(1000 + 4 * TICK_MS)).toBe(1);
  });

  test('at speed 2 Ticks fall due twice as often', () => {
    const clock = createTickClock(0);
    clock.setSpeed(0, 2);
    expect(clock.due(2 * TICK_MS)).toBe(4);
  });

  test('a speed change applies only to wall-clock time after it', () => {
    const clock = createTickClock(0);
    clock.setSpeed(TICK_MS / 2, 3);
    // Half a Tick at speed 1, then half a Tick of wall-clock at speed 3: two Ticks.
    expect(clock.due(TICK_MS)).toBe(2);
  });

  test('paused time never counts, and resuming continues from where the pause began', () => {
    const clock = createTickClock(0);
    clock.setPaused(TICK_MS / 2, true);
    expect(clock.due(100 * TICK_MS)).toBe(0);
    clock.setPaused(100 * TICK_MS, false);
    expect(clock.due(100 * TICK_MS + TICK_MS / 2)).toBe(1);
  });

  test('wait() is the wall-clock time until the next Tick falls due, and never ends while paused', () => {
    const clock = createTickClock(0);
    clock.due(TICK_MS / 4);
    expect(clock.wait()).toBe((3 * TICK_MS) / 4);
    clock.setSpeed(TICK_MS / 4, 3);
    expect(clock.wait()).toBe(TICK_MS / 4);
    clock.setPaused(TICK_MS / 4, true);
    expect(clock.wait()).toBe(Infinity);
  });

  test('speed must be positive and finite', () => {
    const clock = createTickClock(0);
    for (const bad of [0, -1, NaN, Infinity]) expect(() => clock.setSpeed(0, bad)).toThrow(/speed/);
  });
});
