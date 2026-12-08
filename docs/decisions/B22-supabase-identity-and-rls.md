# B22 — Supabase Identity and Row-Level Security

| Field | Value |
|---|---|
| Decision ID | B22 |
| Date | 2026-12-08 |
| Status | Accepted |
| Scope | Authentication, session lifecycle, database hosting, and tenant isolation enforcement |
| Decision | Supabase provides authentication (GoTrue), PostgreSQL hosting, and row-level security as the tenant boundary. Better Auth is dropped from the target architecture. Drizzle remains the application schema and migration tool. |
| Supersedes | B12 in its entirety, including its clause that "Supabase is not an application runtime dependency or requirement" and its clause that no Supabase RLS or service key is part of the architecture. B11's Supabase direction is revived; B11's identity and participation principles remain in force. B12's canonical-person, membership and attribution rules survive where restated below. |

## Context

B12 chose Better Auth + Drizzle + PostgreSQL and explicitly excluded Supabase, on the grounds
that Supabase Auth could not link SAML SSO identities to other identities and that RLS was not a
substitute for server-side authorization.

The production refinement mission (single tenant, multiple individually authenticated accounts,
multiple institutions and crews) exposed the operational cost of that choice: self-hosted
backups, point-in-time recovery, email delivery and session infrastructure all become the
project's problem before the first deployment. The stated objective is to avoid meeting those
server problems later, at a worse time.

Current verified state at the time of this decision:

- `apps/workspace/server/db/schema.ts` defines nine tables: Better Auth's `user`, `session`,
  `account`, `verification`, plus `apt_persons`, `organizations`, `organization_memberships`,
  `invitations`, `actor_memberships`.
- Migration `0000_chubby_rachel_grey.sql` applies cleanly to PostgreSQL 17.
- `npm run test:db` passes three constraint tests against a live disposable PostgreSQL, proving
  one person may hold memberships in two organizations, that a duplicate active membership is
  rejected (SQLSTATE 23505), that revocation permits re-grant, and that an actor membership
  whose organization does not match its membership's organization is rejected (SQLSTATE 23503).
- `apps/workspace/server/config.ts` requires `DATABASE_URL`, `BETTER_AUTH_SECRET` and
  `BETTER_AUTH_URL`, enforces HTTPS origins in production, and accepts an optional SMTP block.
- The legacy `supabase/` SQL tree referenced by B12 no longer exists in this repository, so no
  broad shared-access policy is inherited.

## Decision

1. **Supabase Auth owns authentication and the session lifecycle.** The application verifies
   Supabase-issued JWTs on the server for every protected request. No client-supplied user,
   person, role, membership or tenant claim is authoritative, and no session is accepted from
   browser storage.
2. **`apt_persons.id` remains the stable canonical person identifier**, distinct from the auth
   user id, connected by a unique mapping. Authentication proves account control only; it never
   confers institutional authority.
3. **Tenant isolation is enforced by PostgreSQL row-level security**, keyed on active
   organization membership, written to deny by default. RLS is an additional boundary, not a
   replacement: server-side resolution of the session and of active membership still happens in
   the same transaction as protected access, as B12 clause 4 required.
4. **Individual attribution is retained on every consequential action.** Every table that records
   an act keeps the acting person id, and no policy or code path may write an act attributed to
   an organization, a role, or the tenant rather than to a person.
5. **Drizzle remains the schema and migration tool of record.** Supabase hosting does not change
   that. RLS policies live in a separate, additive SQL layer applied after migrations, so the
   constraint tests above keep running against the same schema.
6. **The four Better Auth tables are replaced by Supabase's `auth.users`**, and `apt_persons`
   maps to it. The `user`, `session`, `account` and `verification` tables in the current schema
   are dropped by an additive migration; no populated identity data exists to preserve.
7. **Environments.** Local development and proof run against self-hosted Supabase. Production
   targets a Supabase project whose URL and keys are held outside version control; only
   `.env.example` documents the names.
8. **No production-readiness claim** follows from this decision. The mission's delivery gates
   still govern: clean build, unit and server tests, full E2E, two-account authorisation tests,
   migration verification, and a backup and restore rehearsal.

## Accepted consequences

- **Lost:** institutional SSO federation and multi-method identity linking. B11's research
  records that Supabase Auth cannot link SAML SSO identities to other identities. If a customer
  requires SAML, this decision is revisited; until then the membership model carries roles and
  mandates and does not depend on federation.
- **Gained:** managed PostgreSQL with backups and point-in-time recovery, hosted email delivery,
  and a session layer that is not this project's to operate.
- **Cost:** authorization now spans two places — RLS policies and server-side transaction checks.
  Both must be tested, and a policy that silently widens access is a new failure mode that the
  two-account tests exist to catch.