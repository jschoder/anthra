import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RecorderRegistry } from '../../src/harness/recorder';

/** Fixture Recorder ids, separate from the game's `RecorderId`. */
export enum FixtureRecorderId {
  Log = 'Log',
}

export const fixtureRecorders: RecorderRegistry = {
  /** Appends each call, as a JSON array `[name, ...args]`, as one line to `<outDir>/recorder.jsonl`. */
  [FixtureRecorderId.Log]: (outDir) => {
    const log = (...call: unknown[]) => appendFileSync(join(outDir, 'recorder.jsonl'), `${JSON.stringify(call)}\n`);
    return { record: (...args) => log('record', ...args), end: (...args) => log('end', ...args) };
  },
};
