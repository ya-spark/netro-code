import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Hosted Windows runners can be several times slower than the others.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // The settings of whoever runs them must not matter. On Windows git cannot read the null device.
    env: {
      GIT_CONFIG_GLOBAL: join(tmpdir(), 'netro-there-is-no-such-file'),
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_COUNT: '0',
    },
    include: ['{src,scripts,editors/vscode/src}/**/*.test.{js,ts,tsx}'],
  },
});
