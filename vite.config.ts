import { defineConfig } from 'vite';

/** The browser build: `npm run dev`, `npm run build:web`. The CLI bundle is rolldown's (rolldown.config.ts). */
export default defineConfig({
  build: { outDir: 'dist/web' },
  worker: { format: 'es' },
});
