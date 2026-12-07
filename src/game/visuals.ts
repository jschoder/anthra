import type { UnitTypeVisualRegistry } from '../renderer/unitVisual';

/** The game's UnitTypeVisuals, paired to `gameRegistries.unitTypes` by UnitTypeId. Browser only: a headless run never loads them. */
export const gameVisuals: UnitTypeVisualRegistry = {}; // They arrive with the starter roster (ticket 26).
