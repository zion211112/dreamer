# Production readiness — what is verified and what is not

Last updated: 2026-12-08. This file exists because the mission's ninth gate asks for
honest documented limitations, and because a passing test suite is routinely read as
more than it is.

Evidence labels follow AGENTS.md: **VERIFIED** (observed here), **PROTOTYPE** (works,
not production-grade), **TARGET** (planned, not built), **UNKNOWN** (no evidence).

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

The six boundary tests prove: a member sees their own institution and not another's;
one account cannot read the other account's institution; a person reads only their own
person row; membership does not confer write (SQLSTATE 42501); revocation closes access
immediately; and an invitation is readable only by the person whose email claim it names.

## Not done — do not read the above as production readiness

- **No application-level JWT verification yet.** The database layer and the auth server
  are proven. The Express kernel does not yet verify a Supabase JWT and resolve the
  person and active membership inside the request transaction (B22 clause 3). Until it
  does, the boundary is proven at the database and not enforced by the API.
- **`config.ts` still requires Better Auth variables.** `loadConfig` demands
  `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL`. B22 supersedes Better Auth, so this block
  is stale work, not a working integration.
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
