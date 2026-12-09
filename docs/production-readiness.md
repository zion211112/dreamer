# Production readiness — what is verified and what is not

Last updated: 2026-12-08. This file exists because the mission's ninth gate asks for
honest documented limitations, and because a passing test suite is routinely read as
more than it is.

Evidence labels follow AGENTS.md: **VERIFIED** (observed here), **PROTOTYPE** (works,
not production-grade), **TARGET** (planned, not built), **UNKNOWN** (no evidence).

## Verified against the hosted project (2026-12-09)

| Area | Evidence |
|---|---|
| Hosted project reachable | `uhacqnekotzftfteazja` answers on the REST and Auth endpoints; the publishable key is accepted. |
| Kernel schema applied | `npm run db:kernel:migrate` — 41 public tables before, 41 after (40 kernel tables plus Supabase's own). A second run changed nothing. |
| Identity schema applied | `npx drizzle-kit migrate` against the hosted database: `apt_persons`, `organizations`, `organization_memberships`, `invitations`, `actor_memberships`, and the `drizzle` bookkeeping table. |
| Row-level security is on | All 46 public tables have RLS enabled. The API role `postgres` has `bypassrls`, which is why the kernel can write; the tenant boundary still holds for `authenticated`. |
| Kernel write path | A rolled-back probe inserted an institution through the pooler. A provenance row then failed on its actor foreign key — the expected result, since no actor exists yet. |
| Connection route | The direct host `db.<ref>.supabase.co` does not resolve here. The session pooler `aws-1-eu-west-1.pooler.supabase.com:5432` works, with user `postgres.<ref>`. |

## Verified in this change set

| Area | Evidence |
|---|---|
| Browser suite isolation | `npm run test:e2e` — 14 passed, exit 0. Suite owns ports 5199/3100 and a disposable database. |
| Tenant boundary | `npm run test:rls` — 6 passed. Two accounts, two institutions, real PostgreSQL RLS. |
| Identity schema constraints | `npm run test:db` — 3 passed against PostgreSQL 17. |
| Kernel contracts | `npm run test:server` — exit 0. |
| Unit suite | `npm test` — 32 passed across 4 files. |
| Build and typecheck | `npm run build` exit 0; `npm run build:api` exit 0. |
| Supabase Auth sign-up | POST `/signup` returned HTTP 200 and persisted a row in `auth.users`. |
| Reproducible stack | `docker-compose.supabase.yml` boots from an empty volume via its init script. |
| JWT verification | `npm test` covers signature, expiry, `alg: none`, issuer, audience and subject type. |
| Identity resolution | `npm run test:identity` — 5 passed. Person, actor and active membership resolved in one transaction; no person, no membership and no actor each refused by name. |
| Bearer request path | A real GoTrue sign-up token reached `GET /api/bootstrap` (200, the right actor) and `POST /api/commands/execute`. A tampered token returned 401 `INVALID_TOKEN`; an account with no person returned 403 `PERSON_NOT_PROVISIONED`. |
| Schema matches B22 | Migration `0001` drops the four Better Auth tables and makes `apt_persons.auth_user_id` a uuid. |

The six boundary tests prove: a member sees their own institution and not another's;
one account cannot read the other account's institution; a person reads only their own
person row; membership does not confer write (SQLSTATE 42501); revocation closes access
immediately; and an invitation is readable only by the person whose email claim it names.

## Not done — do not read the above as production readiness

- **The kernel still reads SQLite, although its PostgreSQL schema now exists and is applied.**
  The port is in progress. Nothing reads the hosted kernel tables yet.
- **The bearer path resolves identity in PostgreSQL, but the kernel still reads SQLite.**
  A verified token now yields the right person and actor, yet the domain records live in
  the prototype SQLite store. A bearer write therefore answers 404 `ACTOR_NOT_FOUND` —
  the actor is real in Postgres and unknown to the kernel. Moving the kernel onto
  PostgreSQL is the next structural task, not a configuration change.
- **Nothing provisions a person from a sign-up.** An account that has no `apt_persons`
  row gets `PERSON_NOT_PROVISIONED`, by design; the operator flow that creates the
  person, institution, membership and actor does not exist yet.
- **The browser still signs in through the SQLite door.** The gate accepts a Supabase
  token, but the client has no Supabase sign-in screen, so the cookie path is what a
  user actually uses today.
- **Password recovery and invitation email are unproven.** GoTrue is configured against
  Mailpit and sign-up works, but no test drives recovery or an invitation round trip.
- **Membership acceptance and revocation have no UI.** The rules are enforced in the
  database; the flow a person would use does not exist.
- **No backup or restore rehearsal.** No automated backup exists against the Supabase
  volume, so the "backups and tested restoration" requirement is **TARGET**.
- **Production hosting is not configured.** The local stack uses plain PostgreSQL plus
  GoTrue, not a Supabase project. Roles, PostgREST and Kong are not provisioned.
- **Operate writes are still four commands** against a 34-command kernel. Initiation,
  binding, claims, verification and adjudication remain unreachable from the UI.
- **Network and Studio have no automated coverage.** They render and respond against
  live records, but nothing in the suite exercises them.
- **No machine authentication and no outbox dispatcher.** No service identity, scoped
  token, signed callback or dead-letter handling exists. n8n cannot authenticate.
- **Bundle is ~888 kB** with cytoscape in the initial chunk; no pagination beyond the
  kernel's basic limits.
- **Legacy code is still mounted nowhere.** Roughly 4,600 lines of components are
  imported by nothing that renders.

## The one thing most likely to mislead

`npm run test:server` used to print "ALL APT-LABS FACTORY-READY CONTRACT TESTS PASSED".
It now states what it does not prove. Treat no single suite here as a deployment gate;
the table above is the record, and this section is the counterweight to it.
