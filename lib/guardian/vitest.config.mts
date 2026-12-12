import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const repositoryRoot = fileURLToPath(new URL('../..', import.meta.url));

export default defineConfig({
  cacheDir: fileURLToPath(new URL('./.vite', import.meta.url)),
  resolve: {
    alias: {
      'fast-check': fileURLToPath(new URL('./node_modules/fast-check/lib/esm/fast-check.js', import.meta.url)),
      '@vitest/coverage-v8': fileURLToPath(new URL('./node_modules/@vitest/coverage-v8/dist/index.js', import.meta.url)),
    },
  },
  root: repositoryRoot,
  test: {
    include: [
      'lib/agents/matchmaker/**/*.test.ts',
      'lib/guardian/**/*.test.ts',
      'app/api/demo/leak/**/*.test.ts',
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      reportsDirectory: 'lib/guardian/coverage',
      include: [
        'lib/agents/matchmaker/**/*.ts',
        'lib/guardian/**/*.ts',
      ],
      exclude: [
        '**/*.test.ts',
        'lib/guardian/vitest.config.mts',
      ],
    },
  },
});
