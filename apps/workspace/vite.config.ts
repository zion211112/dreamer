/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

// Windows Defender locks files in the system temp dir, so esbuild cannot delete
// its >1MB scratch files and the build dies with "Access is denied". Point the
// temp dir at a project-local folder Defender does not scan.
const esbuildTmp = join(process.cwd(), '.esbuild-tmp');
mkdirSync(esbuildTmp, { recursive: true });
process.env.TEMP = esbuildTmp;
process.env.TMP = esbuildTmp;

// The dev server and the API it proxies to are both configurable, because the
// browser suite must not share ports with a developer's `npm run dev`. Without
// this the suite's Vite would proxy /api to whichever kernel already holds
// 3000 — the developer's database — and every sign-in would fail for a reason
// that has nothing to do with the code under test.
const webPort = Number(process.env.APT_WEB_PORT) || 5173;
const apiPort = Number(process.env.APT_API_PORT) || 3000;
const apiTarget = process.env.APT_API_URL || `http://127.0.0.1:${apiPort}`;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Two node_modules trees exist (repo root + this workspace). Without dedupe the
  // duplicate React copies get bundled and inflate the chunk by ~80 kB.
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
  server: {
    host: '127.0.0.1',
    port: webPort,
    // A taken port must stop the run, not silently become port + 1: the suite
    // would then test a server nothing is pointing at.
    strictPort: true,
    allowedHosts: true,
    watch: {
      // Atomic-save editors on Windows stage the new file in a sibling temp
      // directory. Watching that directory throws EBUSY and kills the watcher,
      // so the dev server dies mid-edit; ignore the staging paths.
      ignored: ['**/*.tmpdir/**', '**/.*.tmpdir/**'],
    },
    proxy: {
      '/api': {
        target: apiTarget,
        // Preserve the browser's Host header so the kernel's same-origin and
        // CSRF checks see the origin the user is actually on.
        changeOrigin: false,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
  test: {
    // Live-database tests need the disposable Postgres service; run them via `npm run test:db`.
    exclude: ['**/node_modules/**', '**/dist/**', '**/*.integration.test.ts'],
  },
});