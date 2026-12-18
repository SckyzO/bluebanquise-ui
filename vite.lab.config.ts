import { defineConfig } from 'vite';

// The lab's site, bundled with its imports into one file its image runs. Not part of `pnpm build`.
export default defineConfig({
  build: { ssr: 'lab/site/main.ts', outDir: 'dist-lab', emptyOutDir: true },
  ssr: { noExternal: true },
});
