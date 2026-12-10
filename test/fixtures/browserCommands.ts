// Node-side commands that Chromium tests call through `commands` from 'vitest/browser'.
import type { BrowserCommand } from 'vitest/node';
import { type Replay, replayMatch } from '../../src/harness/replay';
import { fixtureRegistry } from './registry';

/** Replays a Replay in Node over the fixture UnitTypes, as the fixture sim Worker runs them; rejects at the first divergent checkpoint. */
const replayInNode: BrowserCommand<[replay: Replay]> = (_context, replay) => replayMatch(replay, fixtureRegistry, replay.buildId);

export const browserCommands = { replayInNode };

declare module 'vitest/browser' {
  interface BrowserCommands {
    replayInNode: (replay: Replay) => Promise<void>;
  }
}
