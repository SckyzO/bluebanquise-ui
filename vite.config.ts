import { availableParallelism } from 'node:os';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { licenses } from './vite.licenses';

export default defineConfig({
  // Relative, so one build serves under any BBUI_BASE_PATH: the server rewrites the asset URLs.
  base: './',
  plugins: [react(), tailwindcss(), licenses()],
  build: {
    rolldownOptions: {
      output: {
        // The big libraries get a chunk each, their dependencies included, so no chunk passes
        // Vite's 500 kB (tests/build/chunk-size.sh) and a release that changes only the app leaves
        // them cached. The app's own code is cut in three for the same limit. Route splitting would
        // not do it: the Overview, the landing page, draws charts, and the shell needs React, React
        // Router and Cosmos on every page. Seven groups:
        // - react: React, React DOM, React Router;
        // - lucide: the lucide icons of the first load, Cosmos's included, and createLucideIcon.
        //   `$initial` keeps out the full set the link icons load on demand
        //   (src/app/linkIcons.ts): without it the group would take it in, and without the group
        //   the lazy set would split the app's icons into chunks every page preloads
        //   (tests/build/icon-chunk.sh);
        // - cosmos-forms: Cosmos's form fields, with the date picker's react-day-picker and
        //   date-fns. Cosmos in one chunk passed 500 kB once the plan dialog used DatePicker;
        // - cosmos: the rest of Cosmos;
        // - charts: Recharts and Cosmos's charts;
        // - components: src/components and what it uses of the rest of src/. `$initial` keeps out
        //   what only a mode loads (src/main.tsx);
        // - settings: Settings and Profile, which share their cards. The other pages and the shell
        //   stay in the entry chunk.
        // A group takes the dependencies of what it matches, unless a group of higher priority
        // matches them first: react comes first, so its modules stay in its chunk. At
        // the same priority, the first of the list wins.
        codeSplitting: {
          groups: [
            {
              name: 'react',
              test: /node_modules[\\/](react|react-dom|scheduler|react-router)[\\/]/,
              priority: 5,
            },
            {
              name: 'lucide',
              test: /node_modules[\\/]lucide-react[\\/]/,
              tags: ['$initial'],
              priority: 4,
            },
            {
              name: 'cosmos-forms',
              test: /node_modules[\\/](@sckyzo[\\/]cosmos-react[\\/]dist[\\/]forms|react-day-picker|date-fns|@date-fns)[\\/]/,
              priority: 3,
            },
            { name: 'cosmos', test: /node_modules[\\/]@sckyzo[\\/]cosmos-react[\\/]/, priority: 2 },
            {
              name: 'charts',
              test: /node_modules[\\/](recharts|@sckyzo[\\/]cosmos-charts)[\\/]/,
              priority: 1,
            },
            {
              name: 'components',
              test: /[\\/]src[\\/]components[\\/]/,
              tags: ['$initial'],
            },
            {
              name: 'settings',
              test: /[\\/]src[\\/]pages[\\/](settings|profile)[\\/]/,
              tags: ['$initial'],
            },
          ],
        },
      },
    },
  },
  // The e2e runner reaches the dev server over the compose network (docker-compose.yml).
  server: { allowedHosts: ['bluebanquise-ui'] },
  test: {
    // Vitest's own default outside watch mode, one worker per core but one, and 8 at most, as for
    // Playwright (tests/workers.ts): on 32 cores the default took 11 GB, and 8 take 4. The projects
    // share these workers.
    maxWorkers: Math.min(8, Math.max(1, availableParallelism() - 1)),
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
      // lab/tests/ is left out: those tests need the running lab.
      {
        test: {
          name: 'lab',
          include: ['lab/site/**/*.test.ts', 'lab/render/**/*.test.ts', 'lab/packs/**/*.test.ts'],
          environment: 'node',
        },
      },
      // The number of browsers of the Playwright runs, and the report of make measure-speed, whose
      // measures run apart.
      {
        test: {
          name: 'tests',
          include: ['tests/*.test.ts', 'tests/speed/**/*.test.ts'],
          environment: 'node',
        },
      },
    ],
  },
});
