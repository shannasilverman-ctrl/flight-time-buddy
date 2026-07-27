import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

/*
 * A per-build identifier, stamped onto <html data-build>.
 *
 * Derived from the COMMIT, not the clock. A timestamp seemed fine and was not:
 * it made Cloudflare's build of a commit differ from a local build of the same
 * commit, so "does prod serve what I just built?" — checked by comparing bundle
 * hashes all night — could never be answered again. Same commit now means same
 * bytes and the same hash everywhere.
 *
 * It still does the job it was added for. Because the id is referenced at
 * runtime it survives tree-shaking, so a real change always produces a new
 * content hash, and a cache entry poisoned against an old asset URL cannot
 * outlive the deploy that replaces it.
 */
const BUILD_ID =
  process.env.CF_PAGES_COMMIT_SHA?.slice(0, 8) ??
  (() => {
    try {
      return execSync('git rev-parse --short=8 HEAD').toString().trim();
    } catch {
      return 'dev';
    }
  })();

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
