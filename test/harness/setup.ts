import { resolve } from 'node:path';
import { build } from 'rolldown';
import { cliBundle } from '../../rolldown.config';
import { TEST_CLI } from './helpers';

/** Builds the test CLI entry once per run, as the shipped bin is built. */
export default async function setup() {
  await build(cliBundle(resolve(import.meta.dirname, '../fixtures/cli.ts'), TEST_CLI));
}
