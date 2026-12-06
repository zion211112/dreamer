# B21 — Durable kernel storage: ephemeral defaults are refused

- Status: Accepted for the demo build
- Date: 2026-12-02
- Supersedes: nothing. Complements B12 (PostgreSQL/Better Auth target) and B20 (session identity).

## Context

The kernel is serialized by construction: a single process, one transaction per command, idempotency
keys. That guarantee only holds when every instance reads and writes the *same* store. On Vercel the
deployment bundle is read-only, so the database path defaulted to `/tmp/aptlabs.db`, which is
per-instance. Two serverless instances opened two divergent databases: a write sealed to the
provenance chain on instance A was invisible to instance B, and all state silently reset on cold
start. The code comment admitted "this is a demo surface, not durable storage" — but the workspace
is factory-ready and real people create real work on it, so silently forking state is no longer
honest.

## Decision

1. An ephemeral default is refused. When a serverless environment is detected (`VERCEL` set) and no
   explicit durable path is provided (`APT_DB_PATH`), the server fails loudly at boot with an error
   naming the missing configuration, instead of opening a per-instance `/tmp` database that pretends
   to be the kernel.
2. Explicit paths are never refused: `APT_DB_PATH` set to any location, `:memory:` (used by tests and
   verification), and local/self-hosted runs without `VERCEL` keep their existing file-path behavior
   unchanged.
3. Production requires an explicitly provided durable store — for the SQLite kernel, a file on a
   mounted volume shared by all instances. PostgreSQL/Drizzle per B12 remains the production target;
   this guard only stops the silent-fork default, it does not add a new storage backend.
4. No schema changes and no new dependencies.

## Consequences

- A serverless deployment without a durable volume now fails at boot with a clear error instead of
  quietly diverging. Deploying the SQLite kernel on serverless requires attaching a persistent
  volume and pointing `APT_DB_PATH` at it.
- Local development, self-hosted runs, and tests are unaffected.
- The single-instance serialization assumption is now also a deployment requirement; scaling to
  multiple instances against one SQLite file requires either a single-writer arrangement or the B12
  PostgreSQL migration.
