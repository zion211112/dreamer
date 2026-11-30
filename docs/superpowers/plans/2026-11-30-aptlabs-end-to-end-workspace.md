# APT-LABS End-to-End Task-First Workspace Implementation Plan

> **Execution status:** Planning baseline only; implementation has not begun. Use TDD for code changes. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver one authenticated APT-LABS journey from public entry through real sign-in, task-first daily work, authorized record actions, and server-side sign-out on PostgreSQL.

**Architecture:** Keep the existing React/Vite browser and Express 5 server for this release. Better Auth resolves sessions; an APT person and active organization membership are resolved on every protected request; PostgreSQL/Drizzle is canonical. Port the current SQLite engine behavior in bounded areas, leave the SQLite prototype and its data intact as a local reference until parity gates pass, then remove SQLite from the runtime path. The client uses URL-backed routes and four task-first doors over the shared record kernel.

**Tech Stack:** React 18, Vite 6, TypeScript 6, Express 5, Better Auth 1.7, Drizzle ORM/Kit, PostgreSQL 17, pg, Playwright, Vitest. Existing CSS tokens and Lucide icons; no new UI framework or router dependency.

**Spec:** `docs/superpowers/specs/2026-11-30-aptlabs-end-to-end-workspace-design.md`

## Global Constraints

- PostgreSQL is the canonical system of record; Better Auth owns authentication/session lifecycle; Drizzle owns schemas/migrations (B12).
- Map Better Auth user ID to a stable APT person ID. Person, account, organization, membership, actor, and mandate remain distinct.
- Resolve session → person → active organization membership server-side for every protected operation. Client actor/person/organization/role fields never grant authority; deny by default.
- Never import prototype identities as authenticated production users. Keep seeded personas test-only; never offer mock/localStorage auth fallback.
- Migrations are additive and non-destructive. Never reset/drop volumes or databases; preserve the stopped local Docker volume and ignored SQLite files.
- Keep the existing SQLite implementation as a reference/test adapter until PostgreSQL parity and all authorization gates pass. Do not let production routes continue using it.
- Keep React/Vite for this delivery; B14 Preact migration is separate. Add no new state manager, UI framework, or router package.
- Navigation direction B is task-first: Today, My work, Community, Records. Preserve underlying domain capabilities and route them contextually; do not expose nonfunctional Studio/Connect placeholders.
- Update/supersede B15/charter navigation language with an explicit decision before shipping the four-door IA; do not silently contradict an accepted ADR.
- No production readiness claim until real email/recovery, two-account isolation, backups/restore, monitoring, TLS, secrets, and incident ownership are verified.
- Preserve user data, `.env`, ignored SQLite files, and Docker volumes. No `docker compose down -v`, `docker volume rm`, destructive import, or hidden demo identity.

## Review Focus

1. **Forged actor or organization ID:** protected API must derive identity from session and reject or ignore forged client authority. Test every route family, not only bootstrap.
2. **Cross-organization record IDs and revoked memberships:** deny before returning data or executing commands; prove with two authenticated PostgreSQL accounts.
3. **Session expiry, logout, and back/refresh:** no cached protected view may reappear after revocation or expiry; test each route.
4. **Duplicate/replayed writes, invitations, and recovery tokens:** idempotent work commands; invitation/recovery tokens are scoped, expiring, single-use.
5. **Partial PostgreSQL migration or offline/slow request:** no false success, lost source DB, blank screen, or unhandled exception; show retryable state.

---

## File/Responsibility Map

| Area | Files | Responsibility |
|---|---|---|
| Decision/docs | `docs/decisions/B18-task-first-workspace.md`, `docs/design/charter.md`, `AGENTS.md`, `QUICKSTART.md` | Superseding IA choice; true current stack, commands, evidence boundary. |
| Persistence/auth | `apps/workspace/server/db/postgres.ts`, `apps/workspace/server/db/schema.ts`, `apps/workspace/server/auth.ts`, `apps/workspace/server/identity.ts`, `apps/workspace/server/membership.ts`, `drizzle.config.ts`, `apps/workspace/drizzle/*` | Pool/Drizzle, additive schema, Better Auth, person/membership resolution. |
| Domain repositories | `apps/workspace/server/repositories/*.ts` | Async PostgreSQL queries for core, PPE, and human-flow records; all tenant scoped. |
| HTTP API | `apps/workspace/server/index.ts`, `apps/workspace/server/middleware/authenticated-context.ts`, `apps/workspace/src/api.ts` | Same-origin session APIs, protected requests, no client actor authority. |
| Browser routes/auth | `apps/workspace/src/router.ts`, `apps/workspace/src/session.tsx`, `apps/workspace/src/pages/{Landing,SignIn,Recover,Join}.tsx` | Refresh-safe routes, session state, real auth entry and lifecycle. |
| Workspace UI | `apps/workspace/src/App.tsx`, `apps/workspace/src/pages/{Today,Work,Community,Records}.tsx`, `apps/workspace/src/components/*`, `apps/workspace/src/styles/*` | Four-door task-first shell, data states, responsive/accessibility polish. |
| Verification | `apps/workspace/server/**/*.test.ts`, `apps/workspace/src/**/*.test.tsx`, `apps/workspace/e2e/*`, `playwright.config.ts`, root scripts | Unit, server, Postgres isolation, browser journey, accessibility and viewport gates. |
| Local operations | `docker-compose.identity.yml`, `.env.example`, root `package.json`, `apps/workspace/package.json` | Local Postgres + mail catcher, safe commands, env validation. |

## Interfaces Between Tasks

- `AuthenticatedContext = { userId: string; personId: string; organizationId: string; actorId: string; permissions: readonly string[] }` is created only by server middleware from a valid Better Auth session and active membership. Route handlers receive it as `req.auth`; they never accept it from request JSON/query.
- `auth.api.getSession({ headers: req.headers })` is the only session resolver. Missing/expired session yields 401; no test fallback in production mode.
- `resolveAuthenticatedContext(db, session): Promise<AuthenticatedContext>` validates an active organization membership and actor/person link; invalid context is 403 and missing mapping is a safe onboarding-required response.
- `WorkspaceRepository` operations are asynchronous and require `AuthenticatedContext` for tenant-scoped reads/writes. They return typed domain contracts from `apps/workspace/shared/types.ts`.
- `api.getSession(): Promise<SessionPayload | null>` drives route guards. Protected client APIs omit actorId and organizationId authority fields; server identifies context from cookie.
- Route constants: `/`, `/sign-in`, `/recover`, `/join/:token`, `/app/setup`, `/app/today`, `/app/work`, `/app/community`, `/app/records`.

---

### Task 1: Record the task-first IA decision and current implementation truth

**Files:**
- Create: `docs/decisions/B18-task-first-workspace.md`
- Modify: `docs/design/charter.md` B1/B3 current navigation paragraphs
- Modify: `AGENTS.md`, `QUICKSTART.md` only factual stack/commands after active implementation is confirmed; for now add a clearly dated transition note, not future-tense claims
- Test: manual decision consistency scan

**Interfaces:** Consumes approved spec and selected layout B. Produces decision B18; underlying five destinations stay as capabilities, surfaced through four task-first doors.

- [x] **Step 1: Add B18 with authority and scope.** State that B18 supersedes only B15's five visible Operate destinations as the primary presentation; retain environment/domain semantics and B12/B13 authority. Explain routes, four doors, contextual deep links, and no feature disappearance. Narrow B14/B15 wording to distinguish historical implementation evidence from the current runnable stack.
- [x] **Step 2: Correct charter/agent docs without claiming auth/Postgres UI is implemented.** Separate active React/Vite prototype facts from accepted target architecture; identify B12 stack as target until DB/session evidence passes.
- [x] **Step 3: Run consistency scan.** Search `docs/design/charter.md`, `AGENTS.md`, `QUICKSTART.md`, B14/B15 for claims of current nav/frontend/auth. Expected: no statement simultaneously calls the old five-door rail the active target and B18 the current chosen presentation; B14 remains a separate migration decision. Verified by grep/manual read; updated stale current-runtime claims in B14/B15 and agent docs.
- [x] **Step 4: Commit.** `e8734d5 docs: adopt task-first workspace navigation` (local only; not pushed).

### Task 2: Make local PostgreSQL and mail testing recoverable, not destructive

**Files:**
- Modify: `docker-compose.identity.yml` (add isolated `postgres-test` service with tmpfs storage and separate port; preserve existing `postgres` service/volume)
- Modify: `.env.example`
- Modify: root `package.json`
- Create: `apps/workspace/server/config.ts`
- Test: `apps/workspace/server/config.test.ts`

**Interfaces:** `loadConfig(env): AppConfig` validates `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, trusted origins, SMTP, and `NODE_ENV`; test config can use explicit test-only secrets. Missing production credentials fail startup/readiness closed. Add local Mailpit SMTP only as a dev/test service; no public OAuth placeholders.

- [x] **Step 1: Write config tests.** `apps/workspace/server/config.test.ts` covers required DB URL, missing/weak production secret, explicit local config, exact/wildcard/HTTPS origin rules, production SMTP requirements, and partial SMTP config.
- [x] **Step 2: Run config tests before implementation.** Confirmed the initial run failed because the implementation file did not exist.
- [x] **Step 3: Implement config validation and local Mailpit service.** Retained persistent Postgres volume/port; added an isolated tmpfs test service and Mailpit bound to localhost, safe up/stop scripts, SMTP settings, and local instructions.
- [x] **Step 4: Run config test and Compose validation.** Config tests passed and `docker compose ... config --quiet` succeeded; persistent volume declaration remains unchanged.
- [x] **Step 5: Start only isolated `postgres-test` and verify health.** `pg_isready` succeeded on port 54330; tmpfs service stopped afterward. Mailpit Compose health and `http://127.0.0.1:8025/` succeeded, then it stopped. Persistent container remained exited and its volume remained present/untouched.
- [x] **Step 6: Commit config/compose only after test-service health check.** `git status`/diff reviewed; commit includes only the isolated config, local service definitions, instructions, and this plan's evidence. The SQLite app remains runtime-default.

### Task 3: Add PostgreSQL schemas and Better Auth, with additive migration proof

**Files:**
- Create: `apps/workspace/server/db/schema.ts`
- Create: `apps/workspace/server/db/postgres.ts`
- Create: `apps/workspace/server/auth.ts`
- Modify: `drizzle.config.ts`
- Modify: root `package.json` migration scripts if needed
- Create: generated `apps/workspace/drizzle/0000_*.sql`
- Test: `apps/workspace/server/auth.test.ts`, migration integration test

**Interfaces:** `getPostgresDb(config): { pool, db }`; `auth` created from Better Auth + Drizzle PostgreSQL adapter; tables include Better Auth user/session/account/verification plus B12 `apt_persons`, `organizations`, `organization_memberships`, invitations and `actor_memberships`. Use explicit FK, unique active membership, revoked/created timestamps and transaction-safe actor links. `drizzle.config.ts` must point only to active workspace schema and migrations, not deleted `src/server` paths.

- [x] **Step 1: Add schema and live PostgreSQL tests for FK/unique constraints and auth table names.** Includes two organizations, one person in both, revoked membership, duplicate active membership, and actor/organization composite FK isolation.
- [x] **Step 2: Generate migration from schema and inspect SQL.** Initial generated SQL exposed a composite FK/constraint mismatch; fixed via proper unique constraint and regenerated a fresh baseline. SQL is create/constraint/index only; no DROP/TRUNCATE/Supabase.
- [x] **Step 3: Apply migration to the isolated `postgres-test` database after verified health.** `npm run db:migrate:test` succeeded; `0000_chubby_rachel_grey` applied to disposable tmpfs only. Persistent identity container was never started.
- [ ] **Step 4: Add Better Auth config with email/password, verification and reset delivery via configured SMTP; restrict trusted origins; cookies same-origin/HTTP-only/SameSite and secure in production.** NOT STARTED: real authentication/session implementation is security-sensitive and held for explicit user authorization. Nodemailer dependency experiment was reverted.
- [ ] **Step 5: Test Better Auth create/sign-in/get-session/sign-out against isolated Postgres + Mailpit.** NOT STARTED pending authorization in Step 4.
- [x] **Step 6: Run current schema gates.** `npm run build:api`, schema unit tests, `npm run test:db`, `npm run db:generate:test` (no schema changes), SQLite contracts, full UI tests, and Vite build passed. Auth tests are not part of this scope yet.

### Task 4: Resolve authenticated person, membership and actor server-side

**Files:**
- Create: `apps/workspace/server/identity.ts`
- Create: `apps/workspace/server/membership.ts`
- Create: `apps/workspace/server/middleware/authenticated-context.ts`
- Modify: `apps/workspace/server/index.ts`
- Test: `apps/workspace/server/identity.integration.test.ts`

**Interfaces:** `resolveAuthenticatedContext(db, session, requestedOrganizationId?): Promise<AuthenticatedContext>` obtains the person by unique Better Auth user mapping, validates active membership in the requested/default organization, resolves actor mapping and permission grants from server-owned records, and returns a deny-by-default context. `requireAuth` sets `req.auth`; no request-provided `actorId` accepted.

- [ ] **Step 1: Write PostgreSQL integration tests.** `anonymous_bootstrap_is_401`, `unknown_user_person_mapping_requires_onboarding`, `member_resolves_actor_and_permissions`, `non_member_org_is_403`, `revoked_membership_is_403`, `forged_actor_id_is_ignored`, `forged_org_id_is_403`, and `cross_org_record_id_is_not_found_or_forbidden_without_data_leak`.
- [ ] **Step 2: Run the integration tests against local Postgres and confirm expected failures.**
- [ ] **Step 3: Implement session middleware and context resolver in a transaction-safe authorization boundary.** Ensure database operations are parameterized and record authorization is checked before serialization.
- [ ] **Step 4: Mount `/api/auth/*` Better Auth handler and `/api/session` endpoint; health/readiness distinguish DB/auth configuration without returning secrets.**
- [ ] **Step 5: Re-run tests and `npm run build:api`. Commit.**

### Task 5: Port the core undertaking kernel to async PostgreSQL repositories

**Files:**
- Create: `apps/workspace/server/repositories/core.ts`
- Create/modify: Drizzle schema and additive migration for institutions, actors, resources, intentions, workflow definitions, undertakings, decisions, commitments, encumbrances, activities, claims, value entries, knowledge, outbox, provenance, idempotency.
- Create: `apps/workspace/server/engine-postgres.ts`
- Modify: core HTTP handlers in `apps/workspace/server/index.ts`
- Test: `apps/workspace/server/core-postgres.integration.test.ts`

**Interfaces:** Async replacements for `getBootstrap`, `getUndertakingDossier`, `queryNetworkReadiness`, `validateWorkflowDefinition`, `simulateWorkflow`, `executeCommand`, `exportClaimVcBundle`, `verifyBundleAgainstRegistry`, and `runIntelligenceQuery`. Each tenant-scoped signature takes `AuthenticatedContext` as first argument; mutation wraps permission check, state transition, provenance/audit append, and idempotency record in one PostgreSQL transaction.

- [ ] **Step 1: Add parity fixtures and test names for bootstrap, dossier, forbidden scope, command lifecycle, SoD, idempotency replay, VC export/verification and readiness query.** Compare stable domain outputs with the SQLite reference, excluding generated timestamps/cryptographic key randomness.
- [ ] **Step 2: Run PG parity tests; record current expected failure.**
- [ ] **Step 3: Create additive Drizzle schema/migration matching the current database constraints and IDs.** Migration never imports test identities as authenticated users.
- [ ] **Step 4: Implement async parameterized PostgreSQL repository methods.** Apply org access predicates in queries and/or same-transaction authorization; do not fetch globally then filter in client.
- [ ] **Step 5: Port core state transitions and provenance writes; preserve command names, validation, separation of duties, statuses, and response contract.**
- [ ] **Step 6: Run existing `npm run test:server` SQLite contract suite unchanged; run new PG parity/security suite.** Expected: both pass; fixture-only SQLite remains reference, not production route backend.
- [ ] **Step 7: Commit core port.**

### Task 6: Port human-flow and PPE features; remove SQLite from production API path

**Files:**
- Create: `apps/workspace/server/repositories/human-flow.ts`
- Create: `apps/workspace/server/repositories/ppe.ts`
- Create: `apps/workspace/server/human-flow-postgres.ts`, `apps/workspace/server/ppe-postgres.ts`
- Modify: all routes in `apps/workspace/server/index.ts`
- Modify: workspace scripts/dependencies only when no active runtime import remains
- Test: `apps/workspace/server/human-flow-postgres.integration.test.ts`, `apps/workspace/server/ppe-postgres.integration.test.ts`

**Interfaces:** PostgreSQL versions of bootstrap projections and authorized actions for asset commit, wallet, investment, Commons ideas/votes, collaborator join, work claims, production cell, capital packet and multiplier signal. Each takes `AuthenticatedContext`; mutations append provenance and use idempotency where a retry could duplicate effects.

- [ ] **Step 1: Write parity/security tests for each exported human-flow and PPE action, including denied permissions, cross-org data, repeat command key, malformed values and insufficient funds.**
- [ ] **Step 2: Run and confirm failures against the new PG adapter.**
- [ ] **Step 3: Add schema/migrations/repositories and port asynchronous functions.** Keep money/value representation exact and never label simulated wallet actions as actual payments.
- [ ] **Step 4: Replace every production `server/index.ts` SQLite route dependency with PostgreSQL repository calls and `req.auth`.** Remove default actor IDs and request-body actor identity.
- [ ] **Step 5: Run SQLite reference contracts, all PostgreSQL tests, `npm run build:api`, and static scan for `better-sqlite3` reachable from production API entry.** Expected: no SQLite import reachable from `server/index.ts` and no actor-ID fallback.
- [ ] **Step 6: Commit.**

### Task 7: Add explicit, dry-run-first prototype-data import and development fixtures

**Files:**
- Create: `apps/workspace/server/db/import-sqlite.ts`
- Create: `apps/workspace/server/db/seed-test-memberships.ts`
- Modify: root `package.json` with `db:import:dry-run`, `db:import`, and isolated test fixture commands
- Test: `apps/workspace/server/db/import-sqlite.test.ts`

- [ ] **Step 1: Test dry-run inventory and validation.** It reports source counts, schema version, collisions, unsupported rows and intended writes without mutation.
- [ ] **Step 2: Test that import refuses production by default, never creates Better Auth users from seeded actors, keeps original SQLite unchanged, and never overwrites an existing PostgreSQL ID.**
- [ ] **Step 3: Implement transactional explicit import for reviewed domain records while preserving stable record IDs/provenance.** Support `--dry-run` default and require a distinct explicit `--apply` confirmation; exclude demo account/person mappings by default.
- [ ] **Step 4: Create only test/dev memberships through test helpers, connected to Better Auth test accounts.** No seeded identities exposed by public bootstrap.
- [ ] **Step 5: Verify importing no records is safe and inspect counts before/after. Do not modify or delete ignored SQLite DB. Commit.**

### Task 8: Implement public entry, real auth routes and session restoration

**Files:**
- Create: `apps/workspace/src/router.ts`
- Create: `apps/workspace/src/session.tsx`
- Create: `apps/workspace/src/pages/Landing.tsx`, `SignIn.tsx`, `Recover.tsx`, `Join.tsx`
- Modify: `apps/workspace/src/main.tsx`, `apps/workspace/src/api.ts`, `apps/workspace/index.html`, `apps/workspace/src/styles/*`
- Test: page/component tests and browser auth e2e

**Interfaces:** `navigate(path, { replace? })`, `useRoute()`, `getSession()`, `useSession()`; auth methods call Better Auth same-origin endpoints. Protected route gate waits for session and routes unauthenticated users to `/sign-in?next=<encoded same-origin path>`. The redirect validator permits only the declared `/app/*` paths.

- [ ] **Step 1: Write browser tests for public landing CTA, unauthenticated protected route, sign-in return path, malicious external `next`, signup duplicate email, verification pending, recovery request/success/error, invite invalid/expired/used, new user with no membership routes to setup, workspace creation grants no work authority, reload session, session expiry and sign-out back-button behavior.**
- [ ] **Step 2: Run tests to show missing route/session behavior.**
- [ ] **Step 3: Add a small History API router and typed session client/context; no router dependency.**
- [ ] **Step 4: Build minimal landing/sign-in/recovery/invitation UI using current tokens.** Persistent labels, password-manager autocomplete, keyboard states, no fake providers or role selector; recovery errors don’t reveal account existence.
- [ ] **Step 5: Connect Better Auth; session cookie only, no localStorage auth, actor IDs or seeded persona controls. New users with no membership continue to `/app/setup`, never into seeded records.**
- [ ] **Step 6: Verify against local PostgreSQL + Mailpit in desktop and 390px mobile browser. Run client tests and build; commit.**

### Task 9: Build task-first shell, Today, and the vertical work journey

**Files:**
- Create: `apps/workspace/src/pages/Today.tsx`, `Work.tsx`, `Community.tsx`, `Records.tsx`
- Create/modify: focused list/detail/form components in `apps/workspace/src/components/`
- Modify: `apps/workspace/src/App.tsx`, `apps/workspace/src/api.ts`, CSS tokens/states
- Test: route/component tests and authenticated browser flow

- [ ] **Step 1: Write tests for four route destinations, role-neutral (permission-derived) navigation, active organization context, loading/empty/error/denied state, queue counts matching rows, and deep links to exact record/action.**
- [ ] **Step 2: Run tests and establish failure.**
- [ ] **Step 3: Replace three-environment rail and disabled persona pills with four task-first doors; retain secondary/context links to specialist functions and no dead controls.** Add `/app/setup` (create workspace or accept invite) for membership-less authenticated users; workspace creation grants only scoped membership administration. Add skip link, keyboard navigation and visible focus.
- [ ] **Step 4: Implement Today queue from authorized server records only; each action links to the target route/detail, never inferred from client role. Add retry and idempotent pending/success/error feedback.
- [ ] **Step 5: Connect Work, Community and Records to PostgreSQL APIs. Preserve the real need → undertaking → offer/commitment → activity/evidence → independent review/acceptance → record flow. Any action not fully supported is visibly unavailable, not a fake success.
- [ ] **Step 6: Add active-organization menu from memberships; switch context through server-validated session-scoped API and reload projection. Add sign-out confirmation only if unsaved work exists; otherwise direct sign-out.
- [ ] **Step 7: Run authenticated browser journey at 1440, 1024, 768 and 390, including keyboard-only and 200% zoom. Check no overflow/focus loss. Commit.**

### Task 10: Security, accessibility, resilience, operational docs and release classification

**Files:**
- Create: `apps/workspace/e2e/tenant-isolation.spec.ts`, `auth-workflow.spec.ts`, `accessibility.spec.ts`
- Modify: `playwright.config.ts`, `package.json`, `.env.example`, `README.md`, `QUICKSTART.md`, `AGENTS.md`
- Create: `docs/operations/workspace-local-and-production.md`

- [ ] **Step 1: Write adversarial E2E tests for forged actor/org fields on every protected route family, guessed IDs, revoked member, replayed invitation/reset token, double-submit command, expiry and logout cache.**
- [ ] **Step 2: Add axe or existing browser accessibility assertions for landmarks, labels, focus visibility, target sizes, dialogs, error announcements and contrast; include no-motion preference.**
- [ ] **Step 3: Add throttled-network/API-offline tests for skeleton, timeout, retry, safe write state, no false success and recovery after reconnect.**
- [ ] **Step 4: Run full strict typecheck, workspace build, client/unit tests, SQLite reference contracts, PostgreSQL integration, API tests and Playwright journey; report exact commands/results.**
- [ ] **Step 5: Exercise local migrations from an empty isolated test database and backup/restore rehearsal using a separate disposable container with tmpfs. Never start migrations against the preserved identity volume without explicit confirmation and a verified backup.**
- [ ] **Step 6: Document verified local run, email config, migration/import, backups, restore, secrets, health/readiness, and known production gaps. Mark production readiness `BLOCKED` until deployment controls and real email are proven.**
- [ ] **Step 7: Final review of diffs, secrets scan, non-destructive Docker state, generated files, and clean build. Commit.**

## Plan Self-Review

- **Spec coverage:** Identity/session, four-door IA, B18, PostgreSQL schema and repository port, explicit source-data handling, auth lifecycle, work journey, UI states, security, accessibility, responsive and performance checks, local operations and release evidence are assigned to Tasks 1–10.
- **Type consistency:** `AuthenticatedContext` and `resolveAuthenticatedContext` are defined once in Interfaces; later repository/API/UI tasks consume them. `api.getSession` and route path table are stable across tasks.
- **Review Focus coverage:** forged IDs and cross-org records → Tasks 4–6/10; expiry/logout → Tasks 8/10; replay/idempotency → Tasks 5–7/10; recovery/offline/migration recovery → Tasks 2/7/8/10.
- **Non-destructive boundary:** old Docker volume and SQLite DB are preserved; no automatic fixture import; local Postgres must be health-checked before migration; disposable DB is used for destructive test/restore drills.
- **Decision conflict:** Task 1 authors B18 before changing the visible nav, respecting B15 rather than silently overriding it.
- **Scope caution:** This is a large multi-month product delivery, not one UI PR. Each task is independently reviewable; production launch remains a separate external operations gate even after local end-to-end completion.
