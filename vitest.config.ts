import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Hosted Windows runners can be several times slower than the others.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    include: ['{src,scripts}/**/*.test.{js,ts,tsx}'],
  },
});
