/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Two node_modules trees exist (repo root + this workspace). Without dedupe the
  // duplicate React copies get bundled and inflate the chunk by ~80 kB.
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    allowedHosts: true,
    watch: {
      // Atomic-save editors on Windows stage the new file in a sibling temp
      // directory. Watching that directory throws EBUSY and kills the watcher,
      // so the dev server dies mid-edit; ignore the staging paths.
      ignored: ['**/*.tmpdir/**', '**/.*.tmpdir/**'],
    },
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3000',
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
