import { resolve } from 'node:path';
import { build } from 'rolldown';
import { cliBundle } from '../../rolldown.config';
import { GAME_CLI, TEST_CLI } from './helpers';

/** Builds the test CLI entry and the shipped bin's entry once per run, as the shipped bin is built. */
export default async function setup() {
  await build(cliBundle(resolve(import.meta.dirname, '../fixtures/cli.ts'), TEST_CLI));
  await build(cliBundle(resolve(import.meta.dirname, '../../src/harness/bin.ts'), GAME_CLI));
}
