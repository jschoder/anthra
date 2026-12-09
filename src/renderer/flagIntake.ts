import type { FactionId } from '../sim/config';
import { centerOf } from '../sim/coords';
import { type FlagAnchor, type FlagKind, sameAnchor } from '../sim/flags';
import type { PlaceFlagInput } from '../sim/match';
import type { FlagId, UnitId } from '../sim/unit';
import { worldOf } from './coords';
import type { FactionColours, Rgb } from './factionColour';
import type { RendererView } from './rendererView';
import { BLOCK_HEIGHT, type TerrainAccessor, terrainAccessor } from './terrain';

// The Flag life cycle signed off in the flag2 prototype ([44]).
/** How long a Flag takes to fade in or out, in wall-clock ms. */
export const FLAG_FADE_MS = 350;
/** A Flag's size at the start of a fade in and the end of a fade out, as a share of its full size. */
export const FLAG_FADE_SIZE = 0.4;
/** The opacity a ghost settles at, as a share of a confirmed Flag's. */
export const GHOST_OPACITY = 0.34;
/** How fast a confirmed Flag's coin spins, clockwise seen from above. */
export const FLAG_SPIN_DEG_PER_S = 98;
/** A ghost that no view has confirmed by this many views after it was placed counts as dropped. */
export const GHOST_CONFIRM_VIEWS = 2;

const SPIN_PER_MS = (FLAG_SPIN_DEG_PER_S * Math.PI) / 180 / 1000;

/** One Flag as the Renderer draws it this frame: world units, Renderer floats. Neither its volume nor its assigned count is drawn ([44]). */
export interface DrawnFlag {
  /** Stays the same while the Flag is drawn, from its ghost to the end of its fade out. */
  readonly key: number;
  readonly kind: FlagKind;
  /** Its faction's colour, with no blend ([24]). */
  readonly colour: Rgb;
  readonly x: number;
  readonly z: number;
  /** What its coin hovers over: the anchor cell's remembered top, or the floor under an anchor unit. */
  readonly floor: number;
  /** Where its beam starts: the anchor cell's remembered top, or the anchor unit's top. */
  readonly beamFoot: number;
  /** Whether it has a ring on the ground: only a Cell anchor on a known cell does. */
  readonly ring: boolean;
  /** Its size, as a share of full size: FLAG_FADE_SIZE to 1. */
  readonly size: number;
  /** Its opacity, as a share of a confirmed Flag's: 0 to 1. */
  readonly opacity: number;
  /** How far its coin has turned, in radians, as Babylon's `rotation.y`: clockwise seen from above. */
  readonly spin: number;
}

/** An anchor unit as drawn this frame. */
export interface AnchorUnit {
  readonly x: number;
  readonly z: number;
  /** The height of the top of its mesh. */
  readonly top: number;
}

export interface FlagIntake {
  /** Takes the newest view, which arrived at wall-clock `now` (ms). */
  receive(view: RendererView, now: number): void;
  /** Shows the Flag that `factionId`'s Player just placed as a ghost from `now` on, until a view confirms or drops it. */
  placed(factionId: FactionId, input: PlaceFlagInput, now: number): void;
  /** The Flags as drawn at wall-clock `now`. A unit anchor is drawn where `unitAt` says, and isn't drawn until it says. */
  drawnAt(now: number, unitAt: (id: UnitId) => AnchorUnit | undefined): DrawnFlag[];
}

/** `ghost`: placed, not yet in a view. `live`: in the newest view. `dying`: fading out, for any cause. */
type Stage = 'ghost' | 'live' | 'dying';

interface Look {
  readonly opacity: number;
  readonly size: number;
}

const TARGET: Readonly<Record<Stage, Look>> = {
  ghost: { opacity: GHOST_OPACITY, size: 1 },
  live: { opacity: 1, size: 1 },
  dying: { opacity: 0, size: FLAG_FADE_SIZE },
};

type Place = Pick<DrawnFlag, 'x' | 'z' | 'floor' | 'beamFoot' | 'ring'>;

/** A Flag or a ghost as the Renderer draws it, from its ghost or its first view to the end of its fade out. */
interface Visual {
  readonly key: number;
  readonly factionId: FactionId;
  readonly kind: FlagKind;
  readonly anchor: FlagAnchor;
  stage: Stage;
  /** The Flag it shows, once a view has confirmed it. */
  flagId: FlagId | null;
  /** While a ghost: how many views have arrived since it was placed. */
  views: number;
  /** Its look and spin when its stage last changed, and when that was. */
  from: Look;
  spinFrom: number;
  since: number;
  /** Where it was last drawn. */
  place: Place | undefined;
}

/** `from` to `to` at `s`: exact at both ends. */
const mix = (from: number, to: number, s: number) => from * (1 - s) + to * s;

/**
 * The Renderer's intake of Flags ([44]): each Flag in a view, and each ghost the Player placed, from
 * its first appearance to the end of its fade out. A Flag or ghost fades in from FLAG_FADE_SIZE and
 * see-through, and fades out the same way reversed, for any cause. Every fade starts from the size and
 * opacity shown at that moment, so nothing jumps. A ghost holds still at GHOST_OPACITY until the first
 * view with a new Flag of its faction, kind and anchor turns it into that Flag. If none has by
 * GHOST_CONFIRM_VIEWS views after it was placed, the input was dropped, and it fades out. Fades and
 * spin run on wall-clock time.
 */
export function createFlagIntake(colourOf: FactionColours): FlagIntake {
  let visuals: Visual[] = [];
  let nextKey = 0;
  /** The newest view's Terrain memory. */
  let cellAt: TerrainAccessor = () => null;

  const progress = (v: Visual, now: number) => Math.min(1, (now - v.since) / FLAG_FADE_MS);
  const lookAt = (v: Visual, now: number): Look => {
    const s = progress(v, now);
    const to = TARGET[v.stage];
    return { opacity: mix(v.from.opacity, to.opacity, s), size: mix(v.from.size, to.size, s) };
  };
  const spinAt = (v: Visual, now: number) => (v.stage === 'live' ? v.spinFrom + (now - v.since) * SPIN_PER_MS : v.spinFrom);
  const enter = (v: Visual, stage: Stage, now: number) => {
    v.from = lookAt(v, now);
    v.spinFrom = spinAt(v, now);
    v.stage = stage;
    v.since = now;
  };
  const add = (factionId: FactionId, kind: FlagKind, anchor: FlagAnchor, stage: Stage, flagId: FlagId | null, now: number) => {
    const from = { opacity: 0, size: FLAG_FADE_SIZE };
    visuals.push({ key: nextKey++, factionId, kind, anchor, stage, flagId, views: 0, from, spinFrom: 0, since: now, place: undefined });
  };
  const placeOf = (anchor: FlagAnchor, unitAt: (id: UnitId) => AnchorUnit | undefined): Place | undefined => {
    if (typeof anchor === 'number') {
      const unit = unitAt(anchor);
      return unit && { x: unit.x, z: unit.z, floor: 0, beamFoot: unit.top, ring: false };
    }
    const known = cellAt(anchor);
    const top = known !== null && known.height >= 1 ? BLOCK_HEIGHT : 0;
    return { ...worldOf(centerOf(anchor)), floor: top, beamFoot: top, ring: known !== null };
  };
  /** Forgets the visuals whose fade out has ended. */
  const prune = (now: number) => {
    visuals = visuals.filter((v) => v.stage !== 'dying' || progress(v, now) < 1);
  };

  return {
    receive(view, now) {
      prune(now);
      cellAt = terrainAccessor(view);
      const inView = new Set(view.flags.map((f) => f.id));
      const drawn = new Set<FlagId>();
      for (const v of visuals) {
        if (v.stage !== 'live') continue;
        if (inView.has(v.flagId!)) drawn.add(v.flagId!);
        else enter(v, 'dying', now);
      }
      for (const flag of view.flags) {
        if (drawn.has(flag.id)) continue;
        const ghost = visuals.find((v) => v.stage === 'ghost' && v.factionId === flag.factionId && v.kind === flag.kind && sameAnchor(v.anchor, flag.anchor));
        if (ghost) {
          ghost.flagId = flag.id;
          enter(ghost, 'live', now);
        } else add(flag.factionId, flag.kind, flag.anchor, 'live', flag.id, now);
      }
      for (const v of visuals) if (v.stage === 'ghost' && ++v.views >= GHOST_CONFIRM_VIEWS) enter(v, 'dying', now);
    },
    placed(factionId, input, now) {
      add(factionId, input.flagKind, input.anchor, 'ghost', null, now);
    },
    drawnAt(now, unitAt) {
      prune(now);
      const flags: DrawnFlag[] = [];
      for (const v of visuals) {
        // A fading-out Flag stays where it was last drawn.
        if (v.stage !== 'dying' || !v.place) v.place = placeOf(v.anchor, unitAt) ?? v.place;
        if (!v.place) continue;
        flags.push({ key: v.key, kind: v.kind, colour: colourOf(v.factionId), ...v.place, ...lookAt(v, now), spin: spinAt(v, now) });
      }
      return flags;
    },
  };
}
