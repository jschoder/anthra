import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';
import { browserCommands } from './test/fixtures/browserCommands';

const nodeProject = (name: string, globalSetup?: string) => ({
  test: { name, include: [`test/${name}/**/*.test.ts`], environment: 'node', globalSetup },
});

export default defineConfig({
  test: {
    projects: [
      nodeProject('unit'),
      nodeProject('scenario'),
      nodeProject('property'),
      nodeProject('harness', 'test/harness/setup.ts'),
      nodeProject('renderer-node'),
      {
        test: {
          name: 'renderer-browser',
          include: ['test/renderer-browser/**/*.test.ts'],
          browser: {
            enabled: true,
            provider: playwright(),
            headless: true,
            instances: [{ browser: 'chromium' }],
            commands: browserCommands,
          },
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['src/sim/**/*.ts'],
      thresholds: { lines: 100, branches: 100 },
    },
  },
});
