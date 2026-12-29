import { devNull } from 'node:os';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Hosted Windows runners can be several times slower than the others.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // The settings of whoever runs them must not matter.
    env: { GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_COUNT: '0' },
    include: ['{src,scripts}/**/*.test.{js,ts,tsx}'],
  },
});
