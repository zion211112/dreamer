import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

if (!process.env['DATABASE_URL']) {
  throw new Error('DATABASE_URL is required to generate or apply database migrations.');
}

export default defineConfig({
  dialect: 'postgresql',
  schema: ['./apps/workspace/server/db/schema.ts'],
  out: './apps/workspace/server/db/migrations',
  dbCredentials: { url: process.env['DATABASE_URL'] },
  strict: true,
  verbose: true,
});
