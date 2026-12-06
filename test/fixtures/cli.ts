import { runCli } from '../../src/harness/cli';
import { fixtureRegistries } from './registry';

// The test-only CLI entry: the shipped bin with fixture registries. Harness tests spawn its build.
process.exitCode = await runCli(process.argv.slice(2), fixtureRegistries);
