import { HEADING_STEPS } from '../sim/unit';
import type { DrawnUnit } from './drawnUnit';
import { Motion } from './unitVisual';

// Motion visuals ([39]): Renderer-only floats, outside determinism. Values are tuning.

/** A Hop type hops `clamp(HOP_K / weight, HOP_MIN, HOP_MAX)` cells high. */
export const HOP_K = 3;
/** Every Hop type visibly hops, however heavy. */
export const HOP_MIN = 0.05;
/** At most 0.2: a Corpse sinking from the top of a hop must still end below the Y < 0 clip ([40]). */
export const HOP_MAX = 0.2;
/** The distance one hop covers, in cells: a faster unit hops more often. */
export const HOP_STRIDE = 0.6;
/** How fast a unit that stopped mid-hop finishes it, in hops per second. */
export const HOP_FINISH_RATE = 2;

/** The Slosh spring, global to every type. Stiffness in 1/s², damping in 1/s. */
const SLOSH_STIFFNESS = 80;
const SLOSH_DAMPING = 4;
/** Tilt rate (per s) given by a change of the unit's velocity (cells/s), against it. */
const SLOSH_GAIN = 4;
/** Tilt rate (per s) given forward by a hop landing, per cell of hop height. */
const SLOSH_KICK = 4;
/** The longest spring step, in seconds: a longer frame runs the spring slower rather than unstable. */
const SLOSH_MAX_STEP_S = 0.05;

/** How high a type hops, in cells: a Roll type stays on the ground. */
export function hopHeight(weight: number, motion: Motion): number {
  return motion === Motion.Roll ? 0 : Math.min(HOP_MAX, Math.max(HOP_MIN, HOP_K / weight));
}

/**
 * A unit's motion state in the Renderer ([30]): where, when and how fast it was last drawn, how far into
 * its hop it is, and its Slosh spring, in the unit's own frame (x forward, z to its +Z side).
 */
export interface MotionState {
  x: number;
  z: number;
  /** Wall-clock ms. */
  at: number;
  /** Cells per second. */
  vx: number;
  vz: number;
  /** The part of the current hop done, in [0, 1): 0 on the ground. */
  phase: number;
  /** The current hop's height. */
  height: number;
  tiltX: number;
  tiltZ: number;
  /** Per second. */
  rateX: number;
  rateZ: number;
}

/** A unit drawn for the first time, at (x, z) at wall-clock `now`: still, on the ground at phase 0, its Slosh at rest. */
export function restingAt(x: number, z: number, now: number): MotionState {
  return { x, z, at: now, vx: 0, vz: 0, phase: 0, height: 0, tiltX: 0, tiltZ: 0, rateX: 0, rateZ: 0 };
}

/**
 * Moves `state` to `unit` as drawn this frame, at wall-clock `now`, and returns its hop Y and Slosh.
 * - Hop: the phase advances by the distance moved / HOP_STRIDE, and a unit that didn't move finishes its
 *   hop at HOP_FINISH_RATE. Each hop takes the height `height` of the type at its start.
 * - Slosh: the spring takes each change of velocity against it, and each landing as a kick forward. Its
 *   tilt is drawn clamped to `min(fill, 1 − fill)`.
 */
export function stepMotion(
  state: MotionState,
  unit: Pick<DrawnUnit, 'x' | 'z' | 'heading' | 'fill'>,
  now: number,
  height: number,
): Pick<DrawnUnit, 'y' | 'tiltX' | 'tiltZ'> {
  const [dx, dz] = [unit.x - state.x, unit.z - state.z];
  const distance = Math.hypot(dx, dz);
  const seconds = Math.max(0, now - state.at) / 1000;
  Object.assign(state, { x: unit.x, z: unit.z, at: now });

  if (state.phase === 0) state.height = height;
  if (distance > 0) state.phase += distance / HOP_STRIDE;
  else if (state.phase > 0) state.phase = Math.min(1, state.phase + HOP_FINISH_RATE * seconds);
  if (state.phase >= 1) {
    state.rateX += SLOSH_KICK * state.height;
    state.phase %= 1;
    state.height = height;
  }
  // A hop of no height (a Roll type's) isn't one: such a unit stays at phase 0, so a morph to a Hop type hops at once.
  if (state.height === 0) state.phase = 0;

  if (seconds > 0) {
    const [vx, vz] = [dx / seconds, dz / seconds];
    const [dvx, dvz] = [vx - state.vx, vz - state.vz];
    Object.assign(state, { vx, vz });
    const angle = (unit.heading * 2 * Math.PI) / HEADING_STEPS;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    state.rateX -= SLOSH_GAIN * (dvx * c + dvz * s);
    state.rateZ -= SLOSH_GAIN * (dvz * c - dvx * s);
    const dt = Math.min(seconds, SLOSH_MAX_STEP_S);
    state.rateX -= (SLOSH_STIFFNESS * state.tiltX + SLOSH_DAMPING * state.rateX) * dt;
    state.rateZ -= (SLOSH_STIFFNESS * state.tiltZ + SLOSH_DAMPING * state.rateZ) * dt;
    state.tiltX += state.rateX * dt;
    state.tiltZ += state.rateZ * dt;
  }

  const cap = Math.min(unit.fill, 1 - unit.fill);
  const tilt = Math.hypot(state.tiltX, state.tiltZ);
  const shrink = tilt > cap ? cap / tilt : 1;
  return { y: state.height * 4 * state.phase * (1 - state.phase), tiltX: shrink * state.tiltX, tiltZ: shrink * state.tiltZ };
}
