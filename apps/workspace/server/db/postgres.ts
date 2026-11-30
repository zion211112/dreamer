import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import type { AppConfig } from '../config.js';
import { workspaceSchema } from './schema.js';

export interface PostgresDatabase {
  pool: Pool;
  db: NodePgDatabase<typeof workspaceSchema>;
}

export function getPostgresDb(config: Pick<AppConfig, 'databaseUrl'>): PostgresDatabase {
  const pool = new Pool({ connectionString: config.databaseUrl, max: 10, idleTimeoutMillis: 30_000 });
  const db = drizzle(pool, { schema: workspaceSchema });
  return { pool, db };
}
