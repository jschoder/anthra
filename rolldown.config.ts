import { execFileSync } from 'node:child_process';
import { type BuildOptions, defineConfig } from 'rolldown';

/** A Node CLI bundle of `input`, with the git commit baked in as the Replay build id. */
export function cliBundle(input: string, file: string): BuildOptions {
  const buildId = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  return {
    input,
    platform: 'node',
    transform: { define: { __BUILD_ID__: JSON.stringify(buildId) } },
    output: { file, format: 'esm', banner: '#!/usr/bin/env node' },
  };
}

/** The shipped bin. */
export default defineConfig(cliBundle('src/harness/bin.ts', 'dist/anthra.js'));
