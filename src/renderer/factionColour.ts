import type { FactionConfig, FactionId } from '../sim/config';

/** An sRGB colour as 0–1 components. The unit shader takes them as they are. */
export type Rgb = readonly [number, number, number];

/** Neutral's colour: a very light, almost white grey that no config can change ([24], as amended by [27]). */
export const NEUTRAL_COLOUR = '#f3f2ef';

const NEUTRAL: FactionId = 0;

/** On Conversion a unit's colour blends from its old Faction colour to its new one over this, in wall-clock ms ([24]). Tuning. */
export const CONVERSION_TWEEN_MS = 500;

/** A faction's colour, by FactionId. */
export type FactionColours = (factionId: FactionId) => Rgb;

export function rgbOf(hex: string): Rgb {
  return [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255) as unknown as Rgb;
}

/**
 * The `FactionId → colour` table, built at Renderer startup from the Renderer-only part of the Match
 * config ([24]). Throws if a player faction has no colour, or one that is not `#RRGGBB`. Duplicates
 * are allowed. Neutral is always NEUTRAL_COLOUR: a config entry for it is never read.
 */
export function factionColours(factions: readonly FactionConfig[]): FactionColours {
  const table = new Map<FactionId, Rgb>([[NEUTRAL, rgbOf(NEUTRAL_COLOUR)]]);
  factions.forEach(({ id, colour }, k) => {
    if (id === NEUTRAL) return;
    if (colour === undefined || !/^#[0-9a-f]{6}$/i.test(colour)) {
      throw new Error(`config.factions[${k}].colour: expected an sRGB "#RRGGBB" colour for faction ${id}, got ${JSON.stringify(colour)}`);
    }
    table.set(id, rgbOf(colour));
  });
  return (factionId) => {
    const colour = table.get(factionId);
    if (colour === undefined) throw new Error(`faction colours: faction ${factionId} has no colour`);
    return colour;
  };
}
