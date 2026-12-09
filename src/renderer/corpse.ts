// The Corpse ([40]): a unit the Player saw die drains, waits, then sinks below the floor. Times are ms of
// sim time, from the prototype.

/** Its fill drains to empty over this, from its death. */
export const CORPSE_DRAIN_MS = 500;
/** Then it waits this long, so that the drain and the sink read apart. */
export const CORPSE_WAIT_MS = 1000;
/** Then it sinks one cell over this, `y = −k²`, greying out to the lit floor. */
export const CORPSE_SINK_MS = 1500;
/** How far through its sink its shell has fully greyed out to the lit floor (the prototype's). */
export const CORPSE_GREYED = 0.5;
/** How long a Corpse is drawn after its death. */
export const CORPSE_MS = CORPSE_DRAIN_MS + CORPSE_WAIT_MS + CORPSE_SINK_MS;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** A Corpse `age` ms after its death (negative before it): the share of its fill left, and how far through its sink it is, `k`. */
export function corpseAt(age: number): { fillLeft: number; sink: number } {
  return { fillLeft: 1 - clamp01(age / CORPSE_DRAIN_MS), sink: clamp01((age - CORPSE_DRAIN_MS - CORPSE_WAIT_MS) / CORPSE_SINK_MS) };
}
