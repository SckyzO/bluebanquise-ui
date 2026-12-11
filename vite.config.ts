import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The e2e runner reaches the dev server over the compose network (docker-compose.yml).
  server: { allowedHosts: ['bluebanquise-ui'] },
  test: {
    // The e2e specs (tests/e2e) are Playwright's.
    include: ['src/**/*.test.{ts,tsx}'],
    environment: 'jsdom',
    setupFiles: './src/test-setup.ts',
  },
});
