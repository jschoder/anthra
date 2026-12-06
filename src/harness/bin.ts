import { gameRegistries } from '../game/registries';
import { runCli } from './cli';

// Top-level await: should an AI's Promise never settle, Node exits 13 instead of a silent 0.
process.exitCode = await runCli(process.argv.slice(2), gameRegistries);
