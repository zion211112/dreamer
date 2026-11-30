// Bundles the Express kernel into the single ESM module that Vercel runs as a
// function. better-sqlite3 stays external: it is a native addon and must be
// loaded from the traced node_modules, not inlined.
import { build } from 'esbuild';

await build({
  entryPoints: ['apps/workspace/server/index.ts'],
  outfile: 'api/_server.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  // Express and its dependencies are CommonJS; bundling them into ESM needs a
  // real require() for builtins like 'tty' and 'stream'.
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
  external: ['better-sqlite3'],
  logLevel: 'info',
});
