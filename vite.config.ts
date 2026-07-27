import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
  test: {
    /**
     * dst.test.ts checks that a departure time skipped by US spring-forward
     * gets rejected — but parseDepartureDateTime reads the clock change from
     * the HOST timezone, not a fixed one. On a UTC test runner (no DST at
     * all) that assertion silently stops testing anything. Pin a US zone so
     * the test means the same thing everywhere it runs.
     */
    env: { TZ: 'America/Los_Angeles' },
  },
});
