import { type Level, loadLevel } from '../../src/sim/level';
import { type SimState, type Tick, loadSimState } from '../../src/sim/match';
import { RngPhase, keyedRng } from '../../src/sim/rng';
import type { UnitId } from '../../src/sim/unit';
import type { UnitTypeRegistry } from '../../src/sim/unitType';
import { type BehaviourView, type ViewUnit, behaviourView, buildFactionView } from '../../src/sim/view';

/** A Match config binding each of `ids` to a human Player. */
export const human = (...ids: number[]) => ({ factions: ids.map((id) => ({ id, player: 'human' as const })) });

const HEIGHTS: Record<string, number> = { '.': 0, '#': 1 };

/**
 * Level JSON from grid strings. String k is X = k and character m is Z = m (same nesting as the
 * JSON `cells` array). `.` = height 0, `#` = height 1. `units` are Level `units` entries.
 */
export function levelJson(rows: string[], playerFactions = 0, units: unknown[] = []) {
  return {
    width: rows.length,
    depth: rows[0]?.length ?? 0,
    cells: rows.map((row) =>
      [...row].map((ch) => {
        const height = HEIGHTS[ch];
        if (height === undefined) throw new Error(`world builder: unknown cell character ${JSON.stringify(ch)}`);
        return { height };
      }),
    ),
    playerFactions,
    units,
  };
}

/** A Level from grid strings (see `levelJson`), loaded through the real loader. */
export function level(rows: string[], playerFactions = 0, units: unknown[] = []): Level {
  return loadLevel(levelJson(rows, playerFactions, units));
}

/** A Match's Tick-0 state from grid strings and Level `units` entries (see `levelJson`), loaded as `createMatch` loads it. */
export function world(registry: UnitTypeRegistry, rows: string[], playerFactions = 0, units: unknown[] = [], seed = 0): SimState {
  return loadSimState(registry, level(rows, playerFactions, units), seed);
}

/** What the engine hands unit `id`'s Behaviour in Tick `tick` of `state`: its entry in its faction's view, and its Behaviour view. */
export function behaviourInputs(
  registry: UnitTypeRegistry,
  state: SimState,
  id: UnitId,
  tick: Tick = state.tick + 1,
): { unit: ViewUnit; view: BehaviourView } {
  const view = buildFactionView(registry, { ...state, tick }, state.units.byId.get(id)!.factionId);
  const unit = view.ownUnits.find((u) => u.id === id)!;
  return { unit, view: behaviourView(view, unit.typeId, keyedRng(state.seed, RngPhase.Behaviour, tick, id)) };
}
