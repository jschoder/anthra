import type { PathStyle } from '../sim/behaviour';
import type { Doctrine } from '../sim/faction';
import { TRAIT_MAX, type Traits } from '../sim/traits';

/**
 * The graded decisions of the game's Behaviours that Traits and Doctrine shade ([42]): a MoveIntent's PathStyle costs,
 * `leaveFlag`, `considerFlag` and Conversion to Neutral. A larger value is "more": a higher cost, or true over false.
 */
export type Decision = 'fogCost' | 'dangerCost' | 'crowdCost' | 'leaveFlag' | 'considerFlag' | 'convertToNeutral';

/**
 * A Doctrine parameter: an integer 0..TRAIT_MAX with a default, and the decisions raising it pushes, up (1) or down
 * (−1). It leaves every other decision unchanged ([22], [42]).
 */
export interface DoctrineParam {
  readonly default: number;
  readonly pushes: Readonly<Partial<Record<Decision, 1 | -1>>>;
}

/**
 * Provisional game content, until Map ticket 54: every game UnitType's Doctrine but the Crown's (empty) has these
 * parameters, and a parameter name means the same thing in every type. `caution` makes units avoid fog and danger,
 * give up a Flag sooner when hurt, and turn Flags down when hurt.
 */
export const DOCTRINE_PARAMS = {
  caution: { default: 500, pushes: { fogCost: 1, dangerCost: 1, leaveFlag: 1, considerFlag: -1 } },
} as const satisfies Readonly<Record<string, DoctrineParam>>;

export type DoctrineParamName = keyof typeof DOCTRINE_PARAMS;

/** The default Doctrine of a game UnitType: each parameter at its default. */
export function defaultDoctrine(): Doctrine {
  return Object.fromEntries(Object.entries(DOCTRINE_PARAMS).map(([name, param]) => [name, param.default]));
}

/**
 * Parameter `name` of `doctrine`, clamped to 0..TRAIT_MAX. A Doctrine input is checked for shape only, so any other
 * value reads as the default.
 */
export function doctrineValue(doctrine: Doctrine, name: DoctrineParamName): number {
  const value = doctrine[name];
  if (!Number.isSafeInteger(value)) return DOCTRINE_PARAMS[name].default;
  return Math.min(TRAIT_MAX, Math.max(0, value as number));
}

/**
 * A unit's PathStyle: its type's preset PathStyle ([34]), shaded by courage and sociability ([42]) and by the Doctrine's `caution`.
 * Fear, `caution` scaled by the lack of courage, adds up to the preset's `fogCost` again and scales `dangerCost` up to
 * twice the preset. A loner's crowd cost goes up to twice the preset, a sociable unit's down to 0.
 */
export function pathStyle(preset: PathStyle, traits: Traits, doctrine: Doctrine): PathStyle {
  const fear = Math.floor((doctrineValue(doctrine, 'caution') * (TRAIT_MAX - traits.courage)) / TRAIT_MAX);
  return {
    fogCost: preset.fogCost + Math.floor((preset.fogCost * fear) / TRAIT_MAX),
    dangerCost: Math.floor((2 * preset.dangerCost * fear) / TRAIT_MAX),
    crowdCost: Math.floor((2 * preset.crowdCost * (TRAIT_MAX - traits.sociability)) / TRAIT_MAX),
  };
}
