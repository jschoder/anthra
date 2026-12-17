import type { AiPlayerFactory } from '../ai/player';
import { NEUTRAL } from '../sim/config';
import { type Cell, type Position, cell, cellOf } from '../sim/coords';
import { FlagKind, FlagVolume } from '../sim/flags';
import { onMap } from '../sim/grid';
import type { PlayerInput } from '../sim/match';
import { type FactionView, cellAt } from '../sim/view';
import { inRange } from './serveFlag';
import type { GameTech } from './tech';
import { UnitTypeId } from './unitTypeId';

/** Skirmish decides on every Tick that is a multiple of this: the browser asks an AI on every view, so it throttles itself ([31]). */
const DECISION_TICKS = 10;
/** The Tick from which Skirmish researches `ascension`, which turns its Cubes into D20s. */
export const ASCENSION_TICK = 900;
/** The types Skirmish guards. */
const GUARDED: readonly string[] = [UnitTypeId.Pyramid, UnitTypeId.Crown];

/**
 * Provisional game content, for the demo Match: a scripted AI Player. On every DECISION_TICKS-th Tick it
 * - researches `ascension` once ASCENSION_TICK has passed;
 * - guards each of its Pyramids and its Crown with a Low Guard Flag;
 * - keeps a High Attack Flag on the visible enemy nearest its units, moving it once that enemy is out of the Flag's
 *   roam range;
 * - keeps a Mid Explore Flag on the frontier Cell nearest the map centre: a Cell it knows to be walkable, next to
 *   one it hasn't explored; the first such in (i, j) order on a tie.
 * It never moves its Crown, which stays where the Level placed it ([59]). It draws no randomness.
 */
export const skirmish: AiPlayerFactory = () => ({
  act(view) {
    if (view.tick % DECISION_TICKS !== 0) return [];
    return [...research(view), ...guard(view), ...attack(view), ...explore(view)];
  },
});

function research(view: FactionView): PlayerInput[] {
  if (view.tick < ASCENSION_TICK || (view.tech as GameTech).ascension === true) return [];
  return [{ kind: 'tech', tech: { ascension: true } satisfies GameTech }];
}

function guard(view: FactionView): PlayerInput[] {
  return view.ownUnits
    .filter((u) => GUARDED.includes(u.typeId) && !view.flags.some((f) => f.anchor === u.id))
    .map((u) => ({ kind: 'placeFlag', flagKind: FlagKind.Guard, volume: FlagVolume.Low, anchor: u.id }));
}

function attack(view: FactionView): PlayerInput[] {
  let target: Cell | undefined;
  let best = Infinity;
  for (const foe of view.visibleOthers) {
    if (foe.factionId === NEUTRAL) continue;
    for (const own of view.ownUnits) {
      const d2 = distance2(foe.position, own.position);
      if (d2 < best) [target, best] = [cellOf(foe.position), d2];
    }
  }
  const current = view.flags.find((f) => f.kind === FlagKind.Attack);
  if (!target) return [];
  if (current && typeof current.anchor !== 'number' && inRange(target, current.anchor)) return [];
  const place: PlayerInput = { kind: 'placeFlag', flagKind: FlagKind.Attack, volume: FlagVolume.High, anchor: target };
  return current ? [{ kind: 'removeFlag', flagId: current.id }, place] : [place];
}

function explore(view: FactionView): PlayerInput[] {
  if (view.flags.some((f) => f.kind === FlagKind.Explore)) return [];
  const { width, depth } = view.bounds;
  let anchor: Cell | undefined;
  let best = Infinity;
  for (let i = 0; i < width; i++) {
    for (let j = 0; j < depth; j++) {
      const c = cell(i, j);
      if (cellAt(view, c)?.height !== 0) continue;
      const next = [cell(i + 1, j), cell(i - 1, j), cell(i, j + 1), cell(i, j - 1)];
      if (!next.some((n) => onMap(view.bounds, n) && cellAt(view, n) === null)) continue;
      // Twice the distance to the map centre, squared, so it stays an integer.
      const d2 = (2 * i + 1 - width) ** 2 + (2 * j + 1 - depth) ** 2;
      if (d2 < best) [anchor, best] = [c, d2];
    }
  }
  return anchor ? [{ kind: 'placeFlag', flagKind: FlagKind.Explore, volume: FlagVolume.Mid, anchor }] : [];
}

function distance2(a: Position, b: Position): number {
  return (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
}
