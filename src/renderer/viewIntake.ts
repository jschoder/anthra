import { turnDelta } from '../sim/angle';
import { SUB_UNITS } from '../sim/coords';
import { TICK_MS } from '../sim/match';
import { HEADING_STEPS, type UnitId } from '../sim/unit';
import type { UnitTypeRegistry } from '../sim/unitType';
import type { ObservableUnit } from '../sim/view';
import { type DrawnUnit, drawnUnit } from './drawnUnit';
import type { FactionColours } from './factionColour';
import { type MotionState, hopHeight, restingAt, stepMotion } from './motion';
import type { UnitTypeVisualRegistry } from './unitVisual';

export interface ViewIntake {
  /** Takes the newest view's units, which arrived at wall-clock `now` (ms). */
  receive(units: readonly ObservableUnit[], now: number): void;
  /**
   * The newest view's units as drawn at wall-clock `now`: one Tick behind, Position and Heading
   * interpolated. Each call is a frame: it moves every unit's Hop and Slosh on to `now`.
   */
  drawnAt(now: number): DrawnUnit[];
}

/** Per-unit Renderer state ([30]): the unit in the earlier and in the later of the last two views, and its Hop and Slosh. */
interface RendererUnitState {
  from: ObservableUnit;
  to: ObservableUnit;
  motionState: MotionState;
}

/** `a` to `b` at `t`, in integer sub-units: exact at both ends, and never outside them. */
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** The Heading `t` of the way along the short turn from `from` to `to`, as a binary angle in [0, HEADING_STEPS). */
function headingBetween(from: number, to: number, t: number): number {
  // Wrapped twice: a hair below 0 lands on HEADING_STEPS after the add, and the second `%` takes that to 0.
  return (((from + turnDelta(from, to) * t) % HEADING_STEPS) + HEADING_STEPS) % HEADING_STEPS;
}

/**
 * The Renderer's intake of views ([30]): draws one Tick behind, moving each unit from the earlier of
 * the last two views to the later over one Tick of wall-clock time. On that path it hops or rolls as its
 * visual's `motion` says, and its fill line sloshes ([39]). Everything else is drawn as the newest view has it.
 */
export function createViewIntake(unitTypes: UnitTypeRegistry, visuals: UnitTypeVisualRegistry, colourOf: FactionColours): ViewIntake {
  const states = new Map<UnitId, RendererUnitState>();
  /** When the newest view arrived. */
  let arrived = 0;
  return {
    receive(units, now) {
      // A unit that vanished from view loses its state: if it comes back, it is drawn for the first time.
      const present = new Set(units.map((u) => u.id));
      for (const id of states.keys()) if (!present.has(id)) states.delete(id);
      for (const unit of units) {
        const state = states.get(unit.id);
        if (state) {
          state.from = state.to;
          state.to = unit;
        } else states.set(unit.id, { from: unit, to: unit, motionState: restingAt(unit.position.x / SUB_UNITS, unit.position.z / SUB_UNITS, now) });
      }
      arrived = now;
    },
    drawnAt(now) {
      // Past the end of the Tick, hold on the newest view: never extrapolate.
      const t = Math.min(1, (now - arrived) / TICK_MS);
      return Array.from(states.values(), ({ from, to, motionState }) => {
        const type = unitTypes[to.typeId]!;
        const drawn = {
          ...drawnUnit(to, type, colourOf),
          x: lerp(from.position.x, to.position.x, t) / SUB_UNITS,
          z: lerp(from.position.z, to.position.z, t) / SUB_UNITS,
          heading: headingBetween(from.heading, to.heading, t),
        };
        return { ...drawn, ...stepMotion(motionState, drawn, now, hopHeight(type.weight, visuals[to.typeId]!.motion)) };
      });
    },
  };
}
