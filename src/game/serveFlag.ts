import type { BehaviourResult, PathStyle } from '../sim/behaviour';
import { type Cell, cell, cellOf } from '../sim/coords';
import { FLAG_ROAM_RANGE, FlagKind } from '../sim/flags';
import { onMap } from '../sim/grid';
import { MoveOutcome } from '../sim/unit';
import { type BehaviourView, type ViewUnit, cellAt } from '../sim/view';

/**
 * Provisional game content, until Map ticket 54: the Flag part of every Behaviour ([44]); null while `unit` serves no
 * Flag. A unit serving a Flag gets as close to its anchor as it can: it heads for the anchor's Cell (a unit anchor's
 * Cell, as it moves) until it arrives within FLAG_ROAM_RANGE or its move ends Unreachable. Then it roams: each time a
 * move ends, it picks another Cell within the range at random (draw 0 of `view.rng`), so it never holds a fixed spot.
 * An intent it already holds within the range stands. An Explore assignee completes its Flag instead of roaming.
 *
 * Stateless, so it can't tell an outcome of its approach from one left over from before it was recruited. Accepted
 * limitations, kept by the starter roster (ticket 26): a recruit already within the range roams at once (an Explore one
 * completes at once), and so does an idle recruit still holding an old Unreachable. Nor can it tell its own Unreachable
 * from a chase's ([56], ticket 29): an Explore assignee whose chase ends Unreachable, its foe gone by the next Tick,
 * completes its Flag where it stands.
 */
export function serveFlag(unit: Readonly<ViewUnit>, view: BehaviourView, style: PathStyle): BehaviourResult | null {
  const flag = view.flags.find((f) => f.id === unit.flagAssignment);
  if (!flag) return null;
  const anchor = typeof flag.anchor === 'number' ? cellOf(view.ownUnits.find((u) => u.id === flag.anchor)!.position) : flag.anchor;
  const approach = { moveIntent: { target: anchor, style } };
  if (unit.moveIntent) return inRange(unit.moveIntent.target, anchor) ? {} : approach;
  if (unit.moveOutcome !== MoveOutcome.Unreachable && !inRange(cellOf(unit.position), anchor)) return approach;
  if (flag.kind === FlagKind.Explore) return { completeFlag: true };
  return { moveIntent: { target: roamSpot(unit, view, anchor), style } };
}

/** `c` lies within FLAG_ROAM_RANGE cells of `anchor` ([44]). */
export function inRange(c: Cell, anchor: Cell): boolean {
  return (c.i - anchor.i) ** 2 + (c.j - anchor.j) ** 2 <= FLAG_ROAM_RANGE ** 2;
}

/** A random on-map Cell within range of `anchor`, other than the unit's own and not known to block; else the anchor. */
function roamSpot(unit: Readonly<ViewUnit>, view: BehaviourView, anchor: Cell): Cell {
  const here = cellOf(unit.position);
  const spots: Cell[] = [];
  for (let i = anchor.i - FLAG_ROAM_RANGE; i <= anchor.i + FLAG_ROAM_RANGE; i++) {
    for (let j = anchor.j - FLAG_ROAM_RANGE; j <= anchor.j + FLAG_ROAM_RANGE; j++) {
      const c = cell(i, j);
      const known = cellAt(view, c);
      if (onMap(view.bounds, c) && inRange(c, anchor) && (i !== here.i || j !== here.j) && (known === null || known.height === 0)) spots.push(c);
    }
  }
  return spots.length === 0 ? anchor : spots[view.rng(0) % spots.length]!;
}
