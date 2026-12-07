import { resolve } from 'node:path';
import { build } from 'rolldown';
import { describe, expect, test } from 'vitest';
import { cliBundle } from '../../rolldown.config';

const ROOT = resolve(import.meta.dirname, '../..');

/** Every module bundled into the headless CLI built from `input`. */
async function bundledModules(input: string): Promise<string[]> {
  const { output } = await build({ ...cliBundle(resolve(ROOT, input), resolve(ROOT, 'node_modules/.cache/anthra/unused.mjs')), write: false });
  return output.flatMap((chunk) => (chunk.type === 'chunk' ? chunk.moduleIds : []));
}

describe('headless build', () => {
  test.each(['src/harness/bin.ts', 'test/fixtures/cli.ts'])(
    'T29.5 a headless run builds no UnitTypeVisual meshes: %s bundles neither Babylon nor the Renderer',
    async (input) => {
      const modules = await bundledModules(input);
      expect(modules.some((id) => id.endsWith(resolve(ROOT, input))), 'the bundle holds its entry').toBe(true);
      expect(modules.filter((id) => id.includes('@babylonjs') || id.includes(resolve(ROOT, 'src/renderer')))).toEqual([]);
    },
  );
});
