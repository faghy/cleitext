import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // SWC instead of esbuild: NestJS dependency injection needs decorator metadata.
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    globalSetup: ['./test/global-setup.ts'],
    // Each test file gets its own temporary folder, removed when it ends.
    setupFiles: ['@cleitext/testing/vitest-setup'],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    // Work done after the response (hooks, queues) can take over the default second on a
    // busy CI: expect.poll waits up to 10 s, still ending as soon as the value is there.
    expect: { poll: { timeout: 10_000 } },
    // A transaction that takes a second connection of its pool fails the test (pool exhaustion).
    env: { CLEITEXT_DB_NESTING: 'error' },
  },
});
