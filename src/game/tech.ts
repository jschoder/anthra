import { UnitTypeId } from './unitTypeId';

/**
 * Provisional game content, until Map ticket 53: the game's Tech state. Tech state is opaque plain data to the engine
 * and a Player may post any, so Behaviours read it defensively. With `ascension: true`, every Cube of the faction
 * morphs into a D20.
 */
export interface GameTech {
  readonly ascension?: boolean;
}

/** The UnitTypeId a faction's Tech state `tech` forces a unit of `typeId` to morph into, if any ([35]). */
export function forcedMorph(typeId: string, tech: unknown): string | undefined {
  const ascended = typeof tech === 'object' && tech !== null && (tech as GameTech).ascension === true;
  return ascended && typeId === UnitTypeId.Cube ? UnitTypeId.D20 : undefined;
}
