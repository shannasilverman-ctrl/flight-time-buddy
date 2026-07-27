import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

/*
 * A per-build identifier, stamped onto <html data-build>.
 *
 * Two jobs. It says which build a page is actually running, which mattered the
 * day production served a blank app and the only way to tell what was live was
 * to diff bundle hashes by hand. And because it changes the bundle's contents,
 * every deploy gets a genuinely new content hash — so a cache entry poisoned
 * against an old asset URL can never keep serving it.
 */
const BUILD_ID = new Date().toISOString().replace(/[^0-9]/g, '').slice(0, 14);

export default defineConfig({
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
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
