import { defineConfig } from 'vite';
import { licenses } from './vite.licenses';

// The bbui command, bundled with its imports into one file the runtime image runs.
export default defineConfig({
  plugins: [licenses()],
  build: { ssr: 'server/bbui.ts', outDir: 'dist-server', emptyOutDir: true },
  ssr: { noExternal: true },
});
