import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';
import { expect, test } from 'vitest';

const SIM_DIR = resolve(import.meta.dirname, '../../src/sim');

/** Every import specifier in SimCore, as `file: specifier`, found by the TypeScript pre-processor. */
function simImports(): { file: string; specifier: string }[] {
  const files = readdirSync(SIM_DIR, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'));
  expect(files.length).toBeGreaterThan(0);
  return files.flatMap((file) =>
    ts
      .preProcessFile(readFileSync(join(SIM_DIR, file), 'utf8'), true, true)
      .importedFiles.map(({ fileName }) => ({ file, specifier: fileName })),
  );
}

test('SimCore imports nothing from Babylon.js and nothing from outside SimCore', () => {
  const offending = simImports().filter(({ file, specifier }) => {
    if (/babylon/i.test(specifier)) return true;
    if (!specifier.startsWith('.')) return false;
    return relative(SIM_DIR, resolve(SIM_DIR, dirname(file), specifier)).startsWith('..');
  });
  expect(offending).toEqual([]);
});
