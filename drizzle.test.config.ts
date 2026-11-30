import { defineConfig } from 'drizzle-kit';

// Deliberately pinned to the disposable tmpfs-only postgres-test service.
export default defineConfig({
  dialect: 'postgresql',
  schema: ['./apps/workspace/server/db/schema.ts'],
  out: './apps/workspace/server/db/migrations',
  dbCredentials: {
    url: 'postgres://apt_labs_test:test-only-not-a-production-secret@127.0.0.1:54330/apt_labs_test',
  },
  strict: true,
  verbose: true,
});
