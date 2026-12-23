import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// The PostgreSQL tests, run by tests/pg.sh (`make test-pg`) against the servers of BBUI_TEST_PG.
// They are not in the projects of vite.config.ts: they need these servers.
export default defineConfig({
  test: {
    root: fileURLToPath(new URL('../../..', import.meta.url)),
    include: ['server/db/pg/*.pg.ts'],
    environment: 'node',
    // A server that does not answer costs 3 s each time.
    testTimeout: 30_000,
  },
});
