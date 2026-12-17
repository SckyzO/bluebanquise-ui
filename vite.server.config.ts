import { defineConfig } from 'vite';

// The bbui command, bundled with its imports into one file the runtime image runs.
export default defineConfig({
  build: { ssr: 'server/bbui.ts', outDir: 'dist-server', emptyOutDir: true },
  ssr: { noExternal: true },
});
