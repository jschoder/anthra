import { displacement } from '../sim/angle';
import type { Behaviour, BehaviourResult, Effect, PathStyle } from '../sim/behaviour';
import { NEUTRAL } from '../sim/config';
import { type Cell, cell, cellOf, position } from '../sim/coords';
import { FlagKind } from '../sim/flags';
import { TRAIT_MAX, TRAIT_NAMES, type TraitName, type TraitRanges } from '../sim/traits';
import { HEADING_STEPS, type UnitState } from '../sim/unit';
import type { UnitType, UnitTypeRegistry } from '../sim/unitType';
import { type BehaviourView, type ObservableUnit, type ViewUnit, cellAt } from '../sim/view';
import { defaultDoctrine, doctrineValue, pathStyle } from './doctrine';
import { roam, sameIntent, serveFlag } from './serveFlag';
import { forcedMorph } from './tech';
import { UnitTypeId } from './unitTypeId';

// Provisional game content, until Map tickets 51–54: the starter roster's Behaviours and numbers ([22], [34], [35],
// [42], [44], [56], [58], [59]). The Crown is the one unit its Player moves ([59]): it only strikes and heals, and never
// chases, roams, serves a Flag, deserts or morphs. Before its Flag, every other player unit heads for the nearest
// visible enemy within CHASE_RANGE, even away from its Flag ([56]); with none, it serves its Flag ([44]). With no enemy
// in range and serving no Flag, every unit but the Crown, Neutral included, Roams around itself ([58]); a player Pyramid
// also makes Cubes meanwhile, and takes no Flag, so that it keeps making them. Every Behaviour but the Crown's gives up
// its Flag when hurt, takes Flags by sociability, and deserts to Neutral when neglected. Every player unit hits the
// nearest enemy in reach and slowly heals itself. A Tech decision turns every Cube into a D20. Pyramids, which serve no
// Flag, are fully loyal. No type makes way ([50]).

/** Sub-units: the collision radius of each type. */
const RADIUS: Readonly<Record<UnitTypeId, number>> = {
  [UnitTypeId.Ball]: 200,
  [UnitTypeId.Cube]: 300,
  [UnitTypeId.Pyramid]: 400,
  [UnitTypeId.D20]: 350,
  [UnitTypeId.Crown]: 400,
};

/** A player unit serving no Flag for this many Ticks deserts at loyalty 0, at loyalty 500 after twice as many. */
const DESERT_TICKS = 600;
/** A Flag holding n units takes a recruit whose sociability, plus the anchor unit's charisma, is at least n × this. */
const CROWD_STEP = 100;
/** How far, in sub-units, a player unit chases a visible enemy ([56]). */
export const CHASE_RANGE = 10_000;
/** A Pyramid makes a Cube while its faction has fewer units than this, and none unassigned within WAIT_RANGE of it. */
const ARMY_CAP = 30;
/** Sub-units. */
const WAIT_RANGE = 1500;
/** The gap, in sub-units, between a Pyramid and the unit it makes. */
const SPAWN_GAP = 50;
/** A hurt player unit heals itself by 1 on every Tick that is a multiple of this. */
export const REGEN_TICKS = 10;

/** A type's Effects while it roams around itself, with no enemy in range and no Flag ([58]). */
type Produce = (unit: Readonly<ViewUnit>, view: BehaviourView) => Pick<BehaviourResult, 'effects'>;

/** Damage dealt each Tick to the nearest enemy within `reach` sub-units. */
interface Strike {
  readonly damage: number;
  readonly reach: number;
}

/** Each type's strike ([56]). */
export const STRIKE: Readonly<Record<UnitTypeId, Strike>> = {
  [UnitTypeId.Ball]: { damage: 2, reach: 1500 },
  [UnitTypeId.Cube]: { damage: 3, reach: 2000 },
  [UnitTypeId.Pyramid]: { damage: 4, reach: 2500 },
  [UnitTypeId.D20]: { damage: 5, reach: 2500 },
  [UnitTypeId.Crown]: { damage: 1, reach: 1500 },
};

interface Options {
  readonly strike: Strike;
  /** The Flag kinds it takes. */
  readonly takes: readonly FlagKind[];
  readonly produce?: Produce;
}

/** A type's Behaviour: `preset` shaded into its PathStyle, and `produce` while it roams with no enemy and no Flag. */
function gameBehaviour(preset: PathStyle, { strike, takes, produce }: Options): Behaviour {
  return {
    update(unit, view) {
      const style = pathStyle(preset, unit.traits, view.doctrine);
      const into = forcedMorph(unit.typeId, view.tech);
      const result: { -readonly [K in keyof BehaviourResult]: BehaviourResult[K] } = {};
      let state: UnitState = unit.state;
      if (into !== undefined) {
        // Due to morph, fitting the new radius ([35]): at its own Cell, then, once that move ends unmorphed, nearby.
        result.morph = into;
        const fitRadius = RADIUS[into as UnitTypeId];
        if (unit.moveIntent?.fitRadius !== fitRadius) {
          const ended = unit.moveIntent === null && unit.moveOutcome !== null;
          result.moveIntent = { target: ended ? fitSpot(unit, view) : cellOf(unit.position), style, fitRadius };
        }
      } else if (unit.flagAssignment !== null && leaves(unit, view)) {
        result.leaveFlag = true;
        result.moveIntent = null;
      } else {
        const roaming = () => ({ ...roam(unit, view, style, cellOf(unit.position)), ...produce?.(unit, view) });
        const { state: own, ...wants } = chase(unit, view, style) ?? serveFlag(unit, view, style) ?? roaming();
        Object.assign(result, wants);
        if (own) state = { ...state, ...own };
      }
      if (unit.factionId !== NEUTRAL) {
        const neglect = unit.flagAssignment === null ? (unit.state.neglect as number) + 1 : 0;
        state = { ...state, neglect };
        if (deserts(unit, neglect)) result.convertToNeutral = true;
        const effects = strikeAndHeal(unit, view, strike);
        if (effects.length > 0) result.effects = [...(result.effects ?? []), ...effects];
      }
      if (Object.entries(state).some(([name, value]) => unit.state[name] !== value)) result.state = state;
      return result;
    },
    considerFlag(unit, flag, view) {
      if (unit.flagAssignment !== null || !takes.includes(flag.kind)) return false;
      if (TRAIT_MAX * unit.health < unit.maxHealth * doctrineValue(view.doctrine, 'caution')) return false;
      const anchor = typeof flag.anchor === 'number' ? view.ownUnits.find((u) => u.id === flag.anchor) : undefined;
      return flag.assigned * CROWD_STEP <= unit.traits.sociability + (anchor?.traits.charisma ?? 0);
    },
  };
}

/** The Crown's Behaviour ([59]): it strikes and heals like every player unit, and nothing else. Its Player moves it. */
const crownBehaviour: Behaviour = {
  update(unit, view) {
    const effects = strikeAndHeal(unit, view, STRIKE[UnitTypeId.Crown]);
    return effects.length > 0 ? { effects } : {};
  },
  considerFlag: () => false,
};

/**
 * A player unit's own Effects: it hits the nearest visible enemy in reach, and heals itself by 1 every REGEN_TICKS
 * while hurt ([56]).
 */
function strikeAndHeal(unit: Readonly<ViewUnit>, view: BehaviourView, strike: Strike): Effect[] {
  const effects: Effect[] = [];
  const foe = nearestFoe(unit, view, strike.reach);
  if (foe) effects.push({ kind: 'damage', target: foe.id, amount: strike.damage });
  if (unit.health < unit.maxHealth && view.tick % REGEN_TICKS === 0) effects.push({ kind: 'heal', target: unit.id, amount: 1 });
  return effects;
}

/**
 * A hurt unit gives up its Flag: below a share of its MaxHealth that `caution` raises and courage and loyalty lower.
 * A unit that takes a Flag (`considerFlag`) is never below it.
 */
function leaves(unit: Readonly<ViewUnit>, view: BehaviourView): boolean {
  const below = doctrineValue(view.doctrine, 'caution') - Math.floor((unit.traits.courage + unit.traits.loyalty) / 4);
  return TRAIT_MAX * unit.health < unit.maxHealth * below;
}

/** A player unit neglected for long enough deserts to Neutral ([23]); a fully loyal one never does. */
function deserts(unit: Readonly<ViewUnit>, neglect: number): boolean {
  return neglect * (TRAIT_MAX - unit.traits.loyalty) > DESERT_TICKS * TRAIT_MAX;
}

/** The nearest visible player unit of another faction within `range` sub-units, the lowest UnitId on a tie. */
function nearestFoe(unit: Readonly<ViewUnit>, view: BehaviourView, range: number): ObservableUnit | undefined {
  let best: ObservableUnit | undefined;
  let bestD2 = range * range;
  for (const other of view.visibleOthers) {
    if (other.factionId === NEUTRAL) continue;
    const d2 = (other.position.x - unit.position.x) ** 2 + (other.position.z - unit.position.z) ** 2;
    if (d2 < bestD2 || (d2 === bestD2 && !best)) [best, bestD2] = [other, d2];
  }
  return best;
}

/**
 * Where a unit due to morph steers next once a fit move has ended and units still block the morph: a random Cell among
 * its own and the 8 around it that it knows to be walkable. [35] leaves walking to an emptier spot to the Behaviour.
 */
function fitSpot(unit: Readonly<ViewUnit>, view: BehaviourView): Cell {
  const here = cellOf(unit.position);
  const spots: Cell[] = [];
  for (let i = here.i - 1; i <= here.i + 1; i++) {
    for (let j = here.j - 1; j <= here.j + 1; j++) if (cellAt(view, cell(i, j))?.height === 0) spots.push(cell(i, j));
  }
  return spots.length === 0 ? here : spots[view.rng(2) % spots.length]!;
}

/**
 * Every type's step before its Flag or its roam ([56]): a player unit heads for the nearest visible enemy within
 * CHASE_RANGE, or holds that intent; null with no such enemy, so the Flag or the roam decides.
 */
function chase(unit: Readonly<ViewUnit>, view: BehaviourView, style: PathStyle): BehaviourResult | null {
  const foe = unit.factionId === NEUTRAL ? undefined : nearestFoe(unit, view, CHASE_RANGE);
  if (!foe) return null;
  const intent = { target: cellOf(foe.position), style };
  return sameIntent(unit.moveIntent, intent) ? {} : { moveIntent: intent };
}

/**
 * A Pyramid's extra while it roams ([58]): a player Pyramid makes a Cube just outside its own circle, in a random
 * direction, or a D20 once its faction's Tech state turns Cubes into D20s. A new unit, unassigned within WAIT_RANGE,
 * stops production until recruited or gone: the condition, not a cost in UnitState, ends a spawn ([35]).
 */
const produce: Produce = (unit, view) => {
  if (unit.factionId === NEUTRAL || view.ownUnits.length >= ARMY_CAP) return {};
  const waiting = (u: ViewUnit) => u.id !== unit.id && u.flagAssignment === null && (u.position.x - unit.position.x) ** 2 + (u.position.z - unit.position.z) ** 2 <= WAIT_RANGE ** 2;
  if (view.ownUnits.some(waiting)) return {};
  const typeId = (forcedMorph(UnitTypeId.Cube, view.tech) ?? UnitTypeId.Cube) as UnitTypeId;
  const heading = view.rng(1) % HEADING_STEPS;
  const { dx, dz } = displacement(RADIUS[UnitTypeId.Pyramid] + RADIUS[typeId] + SPAWN_GAP, heading);
  const spawn: Effect = { kind: 'spawn', typeId, position: position(unit.position.x + dx, unit.position.z + dz), heading };
  return { effects: [spawn] };
};

/** Trait ranges from `[min, max]` pairs. */
function ranges(pairs: Readonly<Record<TraitName, readonly [number, number]>>): TraitRanges {
  return Object.fromEntries(TRAIT_NAMES.map((name) => [name, { min: pairs[name][0], max: pairs[name][1] }])) as TraitRanges;
}

interface Stats {
  readonly weight: number;
  /** Sub-units per Tick. */
  readonly maxSpeed: number;
  /** Cells. */
  readonly sight: number;
  readonly maxHealth: number;
  readonly traits: Readonly<Record<TraitName, readonly [number, number]>>;
}

function gameType(id: UnitTypeId, stats: Stats, behavior: Behaviour): UnitType {
  const { weight, maxSpeed, sight, maxHealth, traits } = stats;
  return {
    id,
    collisionRadius: RADIUS[id],
    weight,
    maxSpeed: () => maxSpeed,
    sightRange: () => sight,
    behavior,
    maxHealth: () => maxHealth,
    initialState: () => ({ neglect: 0 }),
    defaultDoctrine,
    traitRanges: ranges(traits),
  };
}

/** The Flag kinds a Cube or a D20 takes. */
const FIGHTER_FLAGS = [FlagKind.Attack, FlagKind.Guard, FlagKind.Persuade];

/** The game's UnitTypes, keyed by UnitTypeId. */
export const gameUnitTypes: UnitTypeRegistry = {
  [UnitTypeId.Ball]: gameType(
    UnitTypeId.Ball,
    { weight: 10, maxSpeed: 120, sight: 7, maxHealth: 40, traits: { courage: [200, 700], sociability: [100, 600], loyalty: [300, 900], charisma: [200, 600] } },
    gameBehaviour({ fogCost: 1000, dangerCost: 300, crowdCost: 100 }, { strike: STRIKE[UnitTypeId.Ball], takes: [FlagKind.Explore, FlagKind.Persuade] }),
  ),
  [UnitTypeId.Cube]: gameType(
    UnitTypeId.Cube,
    { weight: 30, maxSpeed: 80, sight: 5, maxHealth: 120, traits: { courage: [400, 900], sociability: [400, 900], loyalty: [400, 1000], charisma: [200, 700] } },
    gameBehaviour({ fogCost: 1500, dangerCost: 100, crowdCost: 200 }, { strike: STRIKE[UnitTypeId.Cube], takes: FIGHTER_FLAGS }),
  ),
  [UnitTypeId.Pyramid]: gameType(
    UnitTypeId.Pyramid,
    { weight: 60, maxSpeed: 40, sight: 4, maxHealth: 200, traits: { courage: [100, 500], sociability: [500, 1000], loyalty: [1000, 1000], charisma: [500, 1000] } },
    gameBehaviour({ fogCost: 3000, dangerCost: 500, crowdCost: 300 }, { strike: STRIKE[UnitTypeId.Pyramid], takes: [], produce }),
  ),
  [UnitTypeId.D20]: gameType(
    UnitTypeId.D20,
    { weight: 40, maxSpeed: 70, sight: 6, maxHealth: 240, traits: { courage: [600, 1000], sociability: [300, 800], loyalty: [500, 1000], charisma: [400, 900] } },
    gameBehaviour({ fogCost: 1200, dangerCost: 50, crowdCost: 200 }, { strike: STRIKE[UnitTypeId.D20], takes: FIGHTER_FLAGS }),
  ),
  // Its traits stay mid: only its charisma is read, by recruits to a Guard Flag on it. Nothing of it reads Doctrine.
  [UnitTypeId.Crown]: {
    ...gameType(
      UnitTypeId.Crown,
      { weight: 25, maxSpeed: 30, sight: 5, maxHealth: 300, traits: { courage: [500, 500], sociability: [500, 500], loyalty: [500, 500], charisma: [500, 500] } },
      crownBehaviour,
    ),
    initialState: () => ({}),
    defaultDoctrine: () => ({}),
    crown: true,
  },
};
