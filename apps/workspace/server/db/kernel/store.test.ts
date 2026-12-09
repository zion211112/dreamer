import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { createSqliteStore, toQuestionMarks } from './store.js';

describe('kernel store: placeholders', () => {
  it('rewrites numbered placeholders to question marks', () => {
    expect(toQuestionMarks('SELECT * FROM t WHERE a = $1 AND b = $2')).toBe(
      'SELECT * FROM t WHERE a = ? AND b = ?'
    );
  });

  it('refuses $0', () => {
    expect(() => toQuestionMarks('SELECT $0')).toThrow('BAD_PLACEHOLDER');
  });
});

describe('kernel store: sqlite adapter', () => {
  function store() {
    const db = new Database(':memory:');
    db.exec('CREATE TABLE t (id TEXT PRIMARY KEY, n INTEGER NOT NULL)');
    return { db, store: createSqliteStore(db) };
  }

  it('runs, reads one and reads all with $n placeholders', async () => {
    const { store: s, db } = store();
    await s.run('INSERT INTO t (id, n) VALUES ($1, $2)', ['a', 1]);
    await s.run('INSERT INTO t (id, n) VALUES ($1, $2)', ['b', 2]);

    expect(await s.one<{ n: number }>('SELECT n FROM t WHERE id = $1', ['b'])).toEqual({ n: 2 });
    expect(await s.one('SELECT n FROM t WHERE id = $1', ['zz'])).toBeUndefined();
    expect((await s.all<{ id: string }>('SELECT id FROM t ORDER BY id')).map((r) => r.id)).toEqual([
      'a',
      'b',
    ]);
    db.close();
  });

  it('rolls back a failed transaction and keeps a passing one', async () => {
    const { store: s, db } = store();
    await expect(
      s.tx(async (tx) => {
        await tx.run('INSERT INTO t (id, n) VALUES ($1, $2)', ['a', 1]);
        throw new Error('boom');
      })
    ).rejects.toThrow('boom');
    expect(await s.all('SELECT id FROM t')).toEqual([]);

    const value = await s.tx(async (tx) => {
      await tx.run('INSERT INTO t (id, n) VALUES ($1, $2)', ['b', 2]);
      return (await tx.one<{ n: number }>('SELECT n FROM t WHERE id = $1', ['b']))?.n;
    });
    expect(value).toBe(2);
    db.close();
  });
});
