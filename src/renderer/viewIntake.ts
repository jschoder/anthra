import { turnDelta } from '../sim/angle';
import type { FactionId } from '../sim/config';
import { SUB_UNITS } from '../sim/coords';
import { TICK_MS } from '../sim/match';
import { HEADING_STEPS, type UnitId } from '../sim/unit';
import type { UnitTypeRegistry } from '../sim/unitType';
import type { ObservableUnit } from '../sim/view';
import { CORPSE_MS, corpseAt } from './corpse';
import { type DrawnUnit, drawnUnit } from './drawnUnit';
import { CONVERSION_TWEEN_MS, type FactionColours, type Rgb } from './factionColour';
import { type MotionState, hopHeight, restingAt, stepMotion } from './motion';
import type { RendererView } from './rendererView';
import type { UnitTypeVisualRegistry } from './unitVisual';

export interface ViewIntake {
  /**
   * Takes the newest view's units and deaths, which arrived at wall-clock `now` (ms). Each view is one Tick. A unit
   * in its deaths that was drawn until now becomes a Corpse ([40]).
   */
  receive(view: Pick<RendererView, 'units' | 'deaths'>, now: number): void;
  /**
   * The newest view's units, and the Corpses, as drawn at wall-clock `now`: one Tick behind, Position and Heading
   * interpolated. Each call is a frame: it moves every unit's Hop and Slosh on to `now`.
   */
  drawnAt(now: number): DrawnUnit[];
}

/**
 * Per-unit Renderer state ([30]): the unit in the earlier and in the later of the last two views (a Corpse's
 * deaths entry stays the later), its Hop and Slosh, its colour, and its Corpse once it died in sight.
 */
interface RendererUnitState {
  from: ObservableUnit;
  to: ObservableUnit;
  motionState: MotionState;
  blend: Blend;
  corpse?: Corpse;
}

/** A Conversion blend ([24]): from the colour shown when it started, at wall-clock `since`, to `factionId`'s colour. */
interface Blend {
  readonly from: Rgb;
  readonly factionId: FactionId;
  readonly since: number;
}

/** A unit that died in sight ([40]). */
interface Corpse {
  /** The Tick it died in: its deaths entry's view's. */
  readonly deathTick: number;
  /** The fill it was last drawn with alive, which drains. */
  readonly fill: number;
  /** Its hop Y and Slosh at its death, held from then on. */
  held?: Pick<DrawnUnit, 'y' | 'tiltX' | 'tiltZ'>;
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
 * visual's `motion` says, and its fill line sloshes ([39]). On Conversion its colour blends to the new
 * Faction colour over CONVERSION_TWEEN_MS of wall-clock time ([24]). Everything else is drawn as the newest view has it.
 *
 * A unit that dies in sight is drawn on as a Corpse, timed in Ticks drawn ([40]): it reaches its deaths entry's
 * Position like a living unit, then drains, waits and sinks, holding the hop and Slosh it died with.
 */
export function createViewIntake(unitTypes: UnitTypeRegistry, visuals: UnitTypeVisualRegistry, colourOf: FactionColours): ViewIntake {
  const states = new Map<UnitId, RendererUnitState>();
  /** The colour `blend` shows at wall-clock `now`: exactly its end colour once it is over. */
  const colourAt = ({ from, factionId, since }: Blend, now: number): Rgb => {
    const s = Math.min(1, (now - since) / CONVERSION_TWEEN_MS);
    const to = colourOf(factionId);
    return from.map((c, k) => c * (1 - s) + to[k]! * s) as unknown as Rgb;
  };
  /** When the newest view arrived. */
  let arrived = 0;
  /** The newest view's Tick, counted in views from the first, 0. */
  let tick = -1;
  return {
    receive({ units, deaths }, now) {
      tick++;
      const present = new Map(units.map((u) => [u.id, u]));
      const died = new Map(deaths.map((u) => [u.id, u]));
      for (const [id, state] of states) {
        const dead = died.get(id);
        if (dead) state.corpse = { deathTick: tick, fill: state.to.health / state.to.maxHealth };
        // A unit that vanished from view loses its state: if it comes back, it is drawn for the first time.
        const unit = present.get(id) ?? dead ?? (state.corpse && state.to);
        if (!unit) {
          states.delete(id);
          continue;
        }
        state.from = state.to;
        state.to = unit;
        // Seen in a new faction: blend to its colour from the one shown.
        if (unit.factionId !== state.blend.factionId) state.blend = { from: colourAt(state.blend, now), factionId: unit.factionId, since: now };
      }
      for (const unit of units) {
        if (states.has(unit.id)) continue;
        // Drawn for the first time: its current colour, no blend.
        const blend = { from: colourOf(unit.factionId), factionId: unit.factionId, since: -Infinity };
        states.set(unit.id, { from: unit, to: unit, motionState: restingAt(unit.position.x / SUB_UNITS, unit.position.z / SUB_UNITS, now), blend });
      }
      arrived = now;
    },
    drawnAt(now) {
      // Past the end of the Tick, hold on the newest view: never extrapolate.
      const t = Math.min(1, (now - arrived) / TICK_MS);
      const drawnTick = tick - 1 + t;
      const drawn: DrawnUnit[] = [];
      for (const [id, { from, to, motionState, blend, corpse }] of states) {
        const age = corpse ? (drawnTick - corpse.deathTick) * TICK_MS : 0;
        if (age >= CORPSE_MS) {
          states.delete(id);
          continue;
        }
        const type = unitTypes[to.typeId]!;
        const height = hopHeight(type.weight, visuals[to.typeId]!.motion);
        const unit = {
          ...drawnUnit(to, type, colourOf),
          x: lerp(from.position.x, to.position.x, t) / SUB_UNITS,
          z: lerp(from.position.z, to.position.z, t) / SUB_UNITS,
          heading: headingBetween(from.heading, to.heading, t),
          colour: colourAt(blend, now),
        };
        if (!corpse) {
          drawn.push({ ...unit, ...stepMotion(motionState, unit, now, height) });
          continue;
        }
        // Until it dies a Corpse moves like a living unit, at its last fill: from its first frame dead it holds its hop and Slosh.
        const alive = { ...unit, fill: corpse.fill };
        const { y, tiltX, tiltZ } = age < 0 ? stepMotion(motionState, alive, now, height) : (corpse.held ??= stepMotion(motionState, alive, now, height));
        // Its Slosh drains with its fill, so stays within min(f, 1 − f).
        const { fillLeft, sink } = corpseAt(age);
        drawn.push({ ...alive, fill: alive.fill * fillLeft, y: y - sink * sink, tiltX: tiltX * fillLeft, tiltZ: tiltZ * fillLeft, sink });
      }
      return drawn;
    },
  };
}
