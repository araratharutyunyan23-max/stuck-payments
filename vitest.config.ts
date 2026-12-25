import { defineConfig } from 'vitest/config';

// Its own file, because the root of the page's vite.config.ts is web/ and would hide the tests in test/.
export default defineConfig({
  test: { include: ['test/**/*.test.ts', 'web/src/**/*.test.ts'] },
});
