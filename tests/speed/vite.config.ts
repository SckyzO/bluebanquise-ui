import { defineConfig } from 'vite';

// The two programs of `make measure-speed`, bundled with their imports: the site and the runner.
// dist-lab/ is what git, ESLint and the image builds leave out already.
export default defineConfig({
  build: {
    ssr: true,
    outDir: 'dist-lab/speed',
    emptyOutDir: true,
    rolldownOptions: { input: ['tests/speed/site.ts', 'tests/speed/run.ts'] },
  },
  ssr: { noExternal: true, external: ['@playwright/test'] },
});
