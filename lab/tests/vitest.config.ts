import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// The lab tests, run by the runner of lab/compose.test.yml (`make lab-test`) on the lab's network.
// They are not in the projects of vite.config.ts: they need the running lab. One file at a time,
// as they share one site, with time for a job to end.
export default defineConfig({
  test: {
    root: fileURLToPath(new URL('../..', import.meta.url)),
    include: ['lab/tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
