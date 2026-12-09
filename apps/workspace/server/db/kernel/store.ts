/**
 * The kernel's data port.
 *
 * The kernel was written against synchronous better-sqlite3. PostgreSQL is
 * asynchronous, so the port is async from now on: `all`, `one` and `run`.
 *
 * Both stores speak the SAME SQL. Ported modules write PostgreSQL placeholders
 * (`$1`, `$2`, ...); the SQLite adapter rewrites them to `?`. That lets one
 * module run against either store.
 */
import type Database from 'better-sqlite3';
import type { Pool, PoolClient, QueryResult } from 'pg';

export interface KernelStore {
  /** Which SQL dialect is behind the port. Migrations and health checks branch on it. */
  readonly dialect: 'sqlite' | 'postgres';
  all<T = any>(sql: string, params?: readonly unknown[]): Promise<T[]>;
  one<T = any>(sql: string, params?: readonly unknown[]): Promise<T | undefined>;
  run(sql: string, params?: readonly unknown[]): Promise<void>;
  /** DDL. The kernel schema is applied by db:kernel:migrate; this is for seeds and tests. */
  exec(sql: string): Promise<void>;
  tx<T>(work: (tx: KernelStore) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** `$1` -> `?`, for stores that use positional question marks. */
export function toQuestionMarks(sql: string): string {
  return sql.replace(/\$(\d+)/g, (_m, n: string) => {
    const index = Number(n);
    if (!Number.isFinite(index) || index < 1) throw new Error(`BAD_PLACEHOLDER: $${n}`);
    return '?';
  });
}

export function createSqliteStore(db: Database.Database): KernelStore {
  let txDepth = 0;
  const store: KernelStore = {
    dialect: 'sqlite',
    async all<T>(sql: string, params: readonly unknown[] = []) {
      return db.prepare(toQuestionMarks(sql)).all(...params) as T[];
    },
    async one<T>(sql: string, params: readonly unknown[] = []) {
      return db.prepare(toQuestionMarks(sql)).get(...params) as T | undefined;
    },
    async run(sql: string, params: readonly unknown[] = []) {
      db.prepare(toQuestionMarks(sql)).run(...params);
    },
    async exec(sql: string) {
      db.exec(sql);
    },
    async tx<T>(work: (tx: KernelStore) => Promise<T>) {
      // A nested tx joins the outer one. Kernel commands are one transaction
      // each, and a command that seeds on first use must not start a second
      // BEGIN inside the first.
      if (txDepth > 0) return work(store);
      db.exec('BEGIN');
      txDepth += 1;
      try {
        const result = await work(store);
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      } finally {
        txDepth -= 1;
      }
    },
    async close() {
      db.close();
    },
  };
  return store;
}

type Query = (sql: string, params: readonly unknown[]) => Promise<QueryResult>;

/**
 * A PostgreSQL store over one query channel: the pool, or the client of an
 * open transaction. A nested tx joins the channel it is given, so the four
 * query methods are written once and the transaction is the only difference.
 */
function pgStore(query: Query): KernelStore {
  const store: KernelStore = {
    dialect: 'postgres',
    async all<T>(sql: string, params: readonly unknown[] = []) {
      return (await query(sql, params)).rows as T[];
    },
    async one<T>(sql: string, params: readonly unknown[] = []) {
      return (await query(sql, params)).rows[0] as T | undefined;
    },
    async run(sql: string, params: readonly unknown[] = []) {
      await query(sql, params);
    },
    async exec(sql: string) {
      await query(sql, []);
    },
    async tx<T>(work: (tx: KernelStore) => Promise<T>) {
      return work(store);
    },
    async close() {
      /* the owner of the channel closes it */
    },
  };
  return store;
}

export function createPgStore(pool: Pool): KernelStore {
  return {
    ...pgStore((sql, params) => pool.query(sql, params as unknown[])),
    async tx<T>(work: (tx: KernelStore) => Promise<T>) {
      const client: PoolClient = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await work(pgStore((sql, params) => client.query(sql, params as unknown[])));
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };
}