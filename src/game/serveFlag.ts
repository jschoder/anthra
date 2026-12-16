import type { BehaviourResult, MoveIntent, PathStyle } from '../sim/behaviour';
import { type Cell, cell, cellOf } from '../sim/coords';
import { FLAG_ROAM_RANGE, FlagKind } from '../sim/flags';
import { onMap } from '../sim/grid';
import { MoveOutcome } from '../sim/unit';
import { type BehaviourView, type ViewUnit, cellAt } from '../sim/view';

/** A unit that would roam and stands at speed 0 starts a new roam on 1 Tick in this many, at random ([58]). */
export const ROAM_PAUSE = 15;

/**
 * Provisional game content, until Map ticket 54: the Flag part of every Behaviour ([44], [58]); null while `unit`
 * serves no Flag. A unit serving a Flag gets as close to its anchor as it can: it heads for the anchor's Cell (a unit
 * anchor's Cell, as it moves) at full speed until it arrives within FLAG_ROAM_RANGE or its move ends Unreachable. Then
 * it roams around the anchor's Cell (`roam`). It holds its approach, and any other intent it holds within the range is
 * a roam. An Explore assignee completes its Flag instead of roaming.
 *
 * Stateless, so it can't tell an outcome of its approach from one left over from before it was recruited. Accepted
 * limitations, kept by the starter roster (ticket 26): a recruit already within the range roams at once (an Explore one
 * completes at once), and so does an idle recruit still holding an old Unreachable. Nor can it tell its own Unreachable
 * from a chase's ([56], ticket 29): an Explore assignee whose chase ends Unreachable, its foe gone by the next Tick,
 * completes its Flag where it stands. After an Unreachable far from the anchor, its next roam is a long, slow walk back
 * ([58]). An Explore assignee holding another intent within the range may roam before it completes. An approach stands
 * while it is wedged (engine issue 27); a roam doesn't. A stale approach, to a unit anchor's old Cell or in an old
 * PathStyle, is no longer the approach: at speed 0 it may give way to a roam before it arrives.
 */
export function serveFlag(unit: Readonly<ViewUnit>, view: BehaviourView, style: PathStyle): BehaviourResult | null {
  const flag = view.flags.find((f) => f.id === unit.flagAssignment);
  if (!flag) return null;
  const anchor = typeof flag.anchor === 'number' ? cellOf(view.ownUnits.find((u) => u.id === flag.anchor)!.position) : flag.anchor;
  const approach = { moveIntent: { target: anchor, style } };
  if (unit.moveIntent) {
    if (sameIntent(unit.moveIntent, approach.moveIntent)) return {};
    return inRange(unit.moveIntent.target, anchor) ? roam(unit, view, style, anchor) : approach;
  }
  if (unit.moveOutcome !== MoveOutcome.Unreachable && !inRange(cellOf(unit.position), anchor)) return approach;
  if (flag.kind === FlagKind.Explore) return { completeFlag: true };
  return roam(unit, view, style, anchor);
}

/**
 * Provisional game content, until Map ticket 54: a Roam ([58]), a slow move (`useMaxSpeed: false`) to a random Cell
 * near `centre`, with random pauses. Only at speed 0, holding an intent or not, and then on 1 Tick in ROAM_PAUSE (draw
 * 4 of `view.rng`), it picks a new spot; otherwise it returns nothing, so the unit keeps its intent or keeps standing.
 * That also frees a roam wedged by engine issue 27. The spot: of two random Cells within FLAG_ROAM_RANGE of `centre`
 * (draws 0 and 3), on the map, not the unit's own and not known to block, the one closer to `centre`, the first on a
 * tie. With no such Cell, it doesn't move. Re-picking the intent it holds returns nothing. Draws 1 and 2 are the
 * roster's spawn heading and morph fit.
 *
 * Accepted limitations: a leftover goal move runs to its end at full speed, then this takes over once it stands; a
 * heavy unit turning in place at speed 0 can re-pick mid-turn.
 */
export function roam(unit: Readonly<ViewUnit>, view: BehaviourView, style: PathStyle, centre: Cell): BehaviourResult {
  if (unit.speed !== 0 || view.rng(4) % ROAM_PAUSE !== 0) return {};
  const spots = roamSpots(unit, view, centre);
  if (spots.length === 0) return {};
  const [first, second] = [spots[view.rng(0) % spots.length]!, spots[view.rng(3) % spots.length]!];
  const from = (c: Cell) => (c.i - centre.i) ** 2 + (c.j - centre.j) ** 2;
  const intent: MoveIntent = { target: from(second) < from(first) ? second : first, style, useMaxSpeed: false };
  return sameIntent(unit.moveIntent, intent) ? {} : { moveIntent: intent };
}

/** `c` lies within FLAG_ROAM_RANGE cells of `anchor` ([44]). */
export function inRange(c: Cell, anchor: Cell): boolean {
  return (c.i - anchor.i) ** 2 + (c.j - anchor.j) ** 2 <= FLAG_ROAM_RANGE ** 2;
}

/** Whether held intent `a` is `b`: the same target, PathStyle, `fitRadius` and `useMaxSpeed`. */
export function sameIntent(a: MoveIntent | null, b: MoveIntent): boolean {
  return (
    a !== null &&
    a.target.i === b.target.i &&
    a.target.j === b.target.j &&
    a.style.fogCost === b.style.fogCost &&
    a.style.dangerCost === b.style.dangerCost &&
    a.style.crowdCost === b.style.crowdCost &&
    a.fitRadius === b.fitRadius &&
    a.useMaxSpeed === b.useMaxSpeed
  );
}

/** The on-map Cells within range of `centre`, other than the unit's own and not known to block. */
function roamSpots(unit: Readonly<ViewUnit>, view: BehaviourView, centre: Cell): Cell[] {
  const here = cellOf(unit.position);
  const spots: Cell[] = [];
  for (let i = centre.i - FLAG_ROAM_RANGE; i <= centre.i + FLAG_ROAM_RANGE; i++) {
    for (let j = centre.j - FLAG_ROAM_RANGE; j <= centre.j + FLAG_ROAM_RANGE; j++) {
      const c = cell(i, j);
      const known = cellAt(view, c);
      if (onMap(view.bounds, c) && inRange(c, centre) && (i !== here.i || j !== here.j) && (known === null || known.height === 0)) spots.push(c);
    }
  }
  return spots;
}
