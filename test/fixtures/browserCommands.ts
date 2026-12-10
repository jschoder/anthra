// Node-side commands that Chromium tests call through `commands` from 'vitest/browser'.
import type { BrowserCommand } from 'vitest/node';
import { gameRegistries } from '../../src/game/registries';
import { type Replay, replayMatch } from '../../src/harness/replay';
import { fixtureRegistry } from './registry';

/** Which UnitTypes a replay runs over: the fixture sim Worker's, or the shipped one's. */
export type RegistryName = 'fixture' | 'game';

/** Replays a Replay in Node over the UnitTypes its sim Worker ran; rejects at the first divergent checkpoint. */
const replayInNode: BrowserCommand<[replay: Replay, registry?: RegistryName]> = (_context, replay, registry = 'fixture') =>
  replayMatch(replay, registry === 'game' ? gameRegistries.unitTypes : fixtureRegistry, replay.buildId);

export const browserCommands = { replayInNode };

declare module 'vitest/browser' {
  interface BrowserCommands {
    replayInNode: (replay: Replay, registry?: RegistryName) => Promise<void>;
  }
}
