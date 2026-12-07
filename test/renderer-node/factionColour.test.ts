import { describe, expect, test } from 'vitest';
import { NEUTRAL_COLOUR, factionColours, rgbOf } from '../../src/renderer/factionColour';
import type { FactionConfig } from '../../src/sim/config';

const faction = (id: number, colour?: string): FactionConfig => ({ id, player: 'human', ...(colour === undefined ? {} : { colour }) });

describe('the FactionId → colour table', () => {
  test('T24.1 Renderer startup throws if a player faction has no colour in the match config', () => {
    expect(() => factionColours([faction(1, '#e0352b'), faction(2)])).toThrow(/factions\[1\]\.colour/);
  });

  test('a colour that is not sRGB #RRGGBB is a load error too', () => {
    for (const colour of ['e0352b', '#e0352', '#e0352bff', '#gg352b', 'red']) {
      expect(() => factionColours([faction(1, colour)]), colour).toThrow(/#RRGGBB/);
    }
  });

  test('T24.3 duplicate colours across player factions load without error', () => {
    const colourOf = factionColours([faction(1, '#3fe0b5'), faction(2, '#3fe0b5')]);
    expect(colourOf(1)).toEqual(colourOf(2));
  });

  test('T24.4 Neutral always renders NEUTRAL_COLOUR, whatever the match config says', () => {
    expect(factionColours([])(0)).toEqual(rgbOf(NEUTRAL_COLOUR));
    expect(factionColours([faction(1, '#e0352b'), faction(0, '#3fe0b5')])(0)).toEqual(rgbOf(NEUTRAL_COLOUR));
    expect(factionColours([faction(0)])(0)).toEqual(rgbOf(NEUTRAL_COLOUR));
  });

  test("each player faction gets its config colour as sRGB 0–1 components, which the fill shader takes as they are", () => {
    const colourOf = factionColours([faction(2, '#00FF80'), faction(1, '#e0352b')]);
    expect(colourOf(1)).toEqual([0xe0 / 255, 0x35 / 255, 0x2b / 255]);
    expect(colourOf(2)).toEqual([0, 1, 0x80 / 255]);
  });

  test('a faction the config does not bind has no colour', () => {
    expect(() => factionColours([faction(1, '#e0352b')])(2)).toThrow(/faction 2/);
  });
});
