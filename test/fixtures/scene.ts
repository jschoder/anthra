import { fc } from '@fast-check/vitest';
import type { PathStyle } from '../../src/sim/behaviour';
import { NEUTRAL } from '../../src/sim/config';
import { cell } from '../../src/sim/coords';
import { FlagKind, FlagVolume } from '../../src/sim/flags';
import type { SimState } from '../../src/sim/match';
import { TRAIT_MAX, type Traits } from '../../src/sim/traits';
import { HEADING_STEPS, MoveOutcome, type Unit, type UnitId } from '../../src/sim/unit';
import type { UnitTypeRegistry } from '../../src/sim/unitType';
import { world } from './world';

/** The largest side of a random scene's Grid, and so the most units in it. */
const MAX_SIDE = 6;
const MAX_UNITS = MAX_SIDE * MAX_SIDE;
/** The most Flags a random scene gives each player faction. */
const MAX_FLAGS = 3;

/** What a random scene sets on each unit after it is placed: plain draws, mapped onto the unit's own ranges. */
interface UnitDraws {
  readonly health: number;
  readonly traits: Traits;
  /** Picks one of its faction's Flags, or none. */
  readonly flag: number;
  readonly intent: { readonly target: { readonly i: number; readonly j: number }; readonly style: PathStyle } | null;
  readonly outcome: MoveOutcome | null;
  /** Each top-level integer field of its UnitState. */
  readonly stateValue: number;
}

/** A Flag a random scene gives a player faction: on a Cell, or (Guard, `onUnit`) on one of the faction's own units. */
interface FlagDraws {
  readonly kind: FlagKind;
  readonly volume: FlagVolume;
  readonly anchor: { readonly i: number; readonly j: number };
  readonly onUnit: number | null;
}

/** A random scene: a fixture world, plus what is set on it before the Behaviour runs. */
export interface Scene {
  readonly rows: string[];
  readonly playerFactions: number;
  /** Level `units` entries. */
  readonly units: unknown[];
  /** The unit under test: at least one unit of the asked-for type. */
  readonly subjectId: UnitId;
  readonly seed: number;
  readonly tick: number;
  readonly draws: readonly UnitDraws[];
  /** Per player faction 1..3. */
  readonly flags: readonly (readonly FlagDraws[])[];
  /** Every player faction's Tech state. */
  readonly tech: unknown;
  /** Each integer Doctrine parameter of every type, for every faction. */
  readonly doctrineDraw: number;
}

const cellIn = (width: number, depth: number) => fc.record({ i: fc.nat(width - 1), j: fc.nat(depth - 1) });

const style = fc.record({ fogCost: fc.integer({ min: 1, max: 5000 }), dangerCost: fc.nat(1000), crowdCost: fc.nat(1000) });

/**
 * A random scene for `registry` holding at least one unit of `typeId`, its subject: a Grid up to 6×6 with random
 * walls, up to 3 player factions, units of the registry's types at distinct walkable cell centres, a seed and a Tick.
 * With a crown type in the registry, every player faction has exactly one crown, as a Level must ([59]): a crown
 * subject is faction 1's, and every other player faction's crown stands on a random walkable Cell, in place of the unit
 * drawn there. Player factions that find no such Cell are left out, and their units are Neutral.
 * On top of the Level, `stateOf` sets each unit's health, Traits, MoveIntent, MoveOutcome, integer UnitState fields
 * and Flag assignment (none for a crown), gives each player faction up to 3 Flags, and sets Tech state (a mix of plain
 * data, the game's `ascension` included) and Doctrine.
 */
export const sceneOf = (registry: UnitTypeRegistry, typeId: string) => {
  const crownType = Object.keys(registry).find((id) => registry[id]!.crown);
  const subjectCrown = registry[typeId]!.crown === true;
  return fc
    .record({ width: fc.integer({ min: 1, max: MAX_SIDE }), depth: fc.integer({ min: 1, max: MAX_SIDE }) })
    .chain(({ width, depth }) =>
      fc.record({
        width: fc.constant(width),
        depth: fc.constant(depth),
        walls: fc.array(fc.boolean(), { minLength: width * depth, maxLength: width * depth }),
        playerFactions: fc.integer({ min: subjectCrown ? 1 : 0, max: 3 }),
        placements: fc.uniqueArray(
          fc.record({
            cell: fc.integer({ min: 0, max: width * depth - 1 }),
            typeId: fc.constantFrom(...Object.keys(registry).filter((id) => !registry[id]!.crown)),
            faction: fc.nat(3),
            heading: fc.integer({ min: 0, max: HEADING_STEPS - 1 }),
          }),
          { selector: (p) => p.cell, minLength: 1, maxLength: width * depth },
        ),
        /** Per player faction 1..3: picks its crown's Cell among those left. */
        crownPicks: fc.array(fc.nat(), { minLength: 3, maxLength: 3 }),
        subject: fc.nat(),
        seed: fc.integer({ min: 0, max: 0xffff_ffff }),
        tick: fc.integer({ min: 1, max: 1_000_000 }),
        draws: fc.array(
          fc.record({
            health: fc.nat(),
            traits: fc.record({ courage: fc.nat(TRAIT_MAX), sociability: fc.nat(TRAIT_MAX), loyalty: fc.nat(TRAIT_MAX), charisma: fc.nat(TRAIT_MAX) }),
            flag: fc.nat(MAX_FLAGS),
            intent: fc.option(fc.record({ target: cellIn(width, depth), style }), { nil: null }),
            outcome: fc.constantFrom(null, MoveOutcome.Arrived, MoveOutcome.Unreachable),
            stateValue: fc.nat(5000),
          }),
          { minLength: MAX_UNITS, maxLength: MAX_UNITS },
        ),
        flags: fc.array(
          fc.array(
            fc.record({
              kind: fc.constantFrom(...Object.values(FlagKind)),
              volume: fc.constantFrom(...Object.values(FlagVolume)),
              anchor: cellIn(width, depth),
              onUnit: fc.option(fc.nat(), { nil: null }),
            }),
            { maxLength: MAX_FLAGS },
          ),
          { minLength: 3, maxLength: 3 },
        ),
        tech: techArbitrary,
        doctrineDraw: fc.nat(TRAIT_MAX),
      }),
    )
    .map(({ width, depth, walls, playerFactions, placements, subject, crownPicks, ...rest }): Scene => {
      const subjectCell = placements[subject % placements.length]!.cell;
      const rows = Array.from({ length: width }, (_, i) =>
        Array.from({ length: depth }, (_, j) => (walls[i * depth + j] && i * depth + j !== subjectCell ? '#' : '.')).join(''),
      );
      // Faction f's crown Cell, for each player faction f that needs one.
      const crownCells = new Map<number, number>();
      let factions = playerFactions;
      for (let f = subjectCrown ? 2 : 1; crownType !== undefined && f <= factions; f++) {
        const free = [...walls.keys()].filter((c) => !walls[c] && c !== subjectCell && !crownCells.has(c));
        if (free.length === 0) factions = f - 1;
        else crownCells.set(free[crownPicks[f - 1]! % free.length]!, f);
      }
      const centre = (c: number) => ({ x: 1000 * Math.floor(c / depth) + 500, z: 1000 * (c % depth) + 500 });
      const factionOf = (p: (typeof placements)[number]) => {
        if (p.cell === subjectCell && subjectCrown) return 1;
        const f = p.faction % (playerFactions + 1);
        return f <= factions ? f : NEUTRAL;
      };
      const placed = placements.filter((p) => p.cell === subjectCell || (!walls[p.cell] && !crownCells.has(p.cell)));
      const units = [
        ...placed.map((p) => ({ typeId: p.cell === subjectCell ? typeId : p.typeId, factionId: factionOf(p), position: centre(p.cell), heading: p.heading })),
        ...[...crownCells].map(([c, f]) => ({ typeId: crownType, factionId: f, position: centre(c), heading: 0 })),
      ];
      return { rows, playerFactions: factions, units, subjectId: placed.findIndex((p) => p.cell === subjectCell) + 1, ...rest };
    });
};

/** Tech states: baseline, the game's `ascension` either way, or another record of plain data. */
const techArbitrary = fc.oneof(
  fc.constant({}),
  fc.record({ ascension: fc.boolean() }),
  fc.dictionary(fc.string(), fc.oneof(fc.integer(), fc.boolean(), fc.string(), fc.constant(null))),
);

/** `scene`'s state: its world, with every draw applied as `sceneOf` says. */
export function stateOf(registry: UnitTypeRegistry, scene: Scene): SimState {
  const state = world(registry, scene.rows, scene.playerFactions, scene.units, scene.seed);
  const units = [...state.units.byId.values()];
  for (const faction of state.factions) {
    if (faction.id === 0) continue;
    faction.tech = structuredClone(scene.tech);
    for (const [typeId, doctrine] of Object.entries(faction.doctrine)) {
      faction.doctrine[typeId] = Object.fromEntries(Object.entries(doctrine).map(([name, v]) => [name, Number.isSafeInteger(v) ? scene.doctrineDraw : v]));
    }
    const own = units.filter((u) => u.factionId === faction.id);
    for (const f of scene.flags[faction.id - 1]!) {
      const anchorUnit = f.kind === FlagKind.Guard && f.onUnit !== null && own.length > 0 ? own[f.onUnit % own.length]!.id : undefined;
      faction.flags.push({ id: ++state.lastFlagId, factionId: faction.id, kind: f.kind, volume: f.volume, anchor: anchorUnit ?? cell(f.anchor.i, f.anchor.j) });
    }
  }
  units.forEach((unit, k) => {
    const draws = scene.draws[k]!;
    const faction = state.factions[unit.factionId]!;
    const mutable = unit as { -readonly [K in keyof Unit]: Unit[K] };
    mutable.health = 1 + (draws.health % registry[unit.typeId]!.maxHealth(faction));
    mutable.traits = { ...draws.traits };
    mutable.moveIntent = draws.intent && { target: cell(draws.intent.target.i, draws.intent.target.j), style: { ...draws.intent.style } };
    mutable.moveOutcome = draws.intent ? null : draws.outcome;
    mutable.state = Object.fromEntries(Object.entries(unit.state).map(([name, v]) => [name, Number.isSafeInteger(v) ? draws.stateValue : v]));
    const flag = faction.flags[draws.flag];
    // Recruitment never asks a crown ([59]).
    mutable.flagAssignment = flag && flag.anchor !== unit.id && !registry[unit.typeId]!.crown ? flag.id : null;
  });
  return state;
}
