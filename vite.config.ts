import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative, so one build serves under any BBUI_BASE_PATH: the server rewrites the asset URLs.
  base: './',
  plugins: [react(), tailwindcss()],
  build: {
    rolldownOptions: {
      output: {
        // The three big library families get a chunk each, their dependencies included, so no
        // chunk passes Vite's 500 kB (tests/build/chunk-size.sh) and a release that changes only
        // the app leaves them cached. Route splitting would not do it: the Overview, the landing
        // page, draws charts, and the shell needs React, React Router and Cosmos on every page.
        codeSplitting: {
          groups: [
            {
              name: 'react',
              test: /node_modules[\\/](react|react-dom|scheduler|react-router)[\\/]/,
              priority: 3,
            },
            { name: 'cosmos', test: /node_modules[\\/]@sckyzo[\\/]cosmos-react[\\/]/, priority: 2 },
            {
              name: 'charts',
              test: /node_modules[\\/](recharts|@sckyzo[\\/]cosmos-charts)[\\/]/,
              priority: 1,
            },
          ],
        },
      },
    },
  },
  // The e2e runner reaches the dev server over the compose network (docker-compose.yml).
  server: { allowedHosts: ['bluebanquise-ui'] },
  test: {
    // The e2e specs (tests/e2e) are Playwright's. Inline projects inherit this config.
    projects: [
      {
        test: {
          name: 'app',
          include: ['src/**/*.test.{ts,tsx}'],
          environment: 'jsdom',
          setupFiles: './src/test-setup.ts',
        },
      },
      { test: { name: 'server', include: ['server/**/*.test.ts'], environment: 'node' } },
    ],
  },
});
