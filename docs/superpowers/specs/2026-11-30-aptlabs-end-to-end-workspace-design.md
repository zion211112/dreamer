# APT-LABS End-to-End Product Workspace

**Status:** Proposed for review  
**Date:** 2026-11-30  
**Scope:** Public entry, authentication, task-first workspace, session lifecycle, persistence and tenant isolation  
**Direction selected:** B — task-first desk (user selected in visual companion)  
**Design authority:** B12, B13, B14, B15; charter B1, B3, B4; ontology §§3–5, 9–10

## 1. Goal and terminal state

Build one coherent APT-LABS journey from public entry through sign-in, daily work, and sign-out. A headteacher, shopkeeper, cooperative/chama chair, student, researcher, verifier, and founder use the same network and record meanings; each sees only the work, scope, and actions justified by their authenticated identity, active membership, and server-checked authority.

The product is done for a release only when a person can create or recover an account through a real configured identity path, restore and end a session, enter an authorized organization, complete at least one real end-to-end work flow, and return to a coherent desk—with the same records, permissions, and provenance intact. A failed service, expired session, denied action, empty queue, slow connection, or narrow viewport must lead to an explicit recoverable state, never fabricated identity, blank page, dead button, or false success.

“Beats Palantir or Databricks” is an aspiration, not an acceptance metric. Acceptance is task completion, comprehension, accessibility, latency, reliability, and security evidence—not resemblance or an unmeasured superiority claim.

## 2. Verified current state and constraints

The active runnable product is `apps/workspace`: React + Vite, Express 5, and a SQLite prototype. It contains the useful Operate record and workflow surfaces and seeded records, but it is not an authenticated multi-account product.

- `apps/workspace/src/App.tsx` selects `ACT-KEMOLY` directly and passes `actorId` from the browser to workspace APIs.
- `apps/workspace/src/api.ts` requires and transmits `actorId`; `apps/workspace/server/index.ts` trusts it for bootstrap, dossier, commands, VC export, and intelligence requests.
- `apps/workspace/server/db.ts` opens `apps/workspace/data/aptlabs.db`; this is prototype data, not the B12 canonical PostgreSQL store.
- The current running app has no public landing route, sign-in, sign-up, recovery, session restoration, protected route, or sign-out flow. Better Auth packages exist at the root, but no active integration was found in this client/server.
- `e95e049` removed the previous Angular and Preact clients and replaced the React workspace server with a stub. `008264f` restored the useful SQLite prototype engine and fixtures. That restoration is valuable product/domain behavior, not evidence of B12 authentication or tenant isolation.
- `npm test` currently covers two client tests. `npm run test:server` runs the restored SQLite kernel contract suite. Neither proves PostgreSQL-backed isolation or an authenticated session.
- The charter and B12 require Better Auth + PostgreSQL + Drizzle, deny-by-default server authorization, stable APT person identity distinct from auth user, and no local/mock auth fallback. B14 accepts an incremental Preact migration, but explicit prior direction for this task is to stabilize the running workspace without combining a framework rewrite with the end-to-end product flow. This spec keeps React/Vite as a bounded implementation choice for this delivery; B14 migration remains a separate decision/gate.

This state is **PROTOTYPE**, not production-ready.

## 3. Product architecture and information architecture

### One kernel, four primary doors

Use the task-first layout B selected, without introducing separate role applications:

1. **Today** — personal/organization-scoped queue of actions the authenticated person can take now; the most urgent and consequential action is first.
2. **My work** — current commitments, claimed work, delivery and review state; open a work record without losing its route or filter.
3. **Community** — shared, explicitly visible needs, offers, people, groups, and collaboration; sensitive/private records are not discoverable merely because a UI tab exists.
4. **Records** — accepted, disputed, and source-attributed evidence and outcomes; access remains server-authorized.

“Network”, “Workbench”, “Commons”, and supporting analysis are not deleted domain capabilities. Their high-frequency tasks are reached in the relevant door and record context; their specialist views remain secondary links/actions. No separate Studio or Connect environment is shown until that surface has a working product flow. No disabled placeholder is presented as a usable destination.

URL map:

- `/` — public landing; signed-in users may continue to `/app/today`.
- `/sign-in` — sign-in and account-creation entry; return destination is validated as a same-origin application path.
- `/recover` — request and complete account recovery.
- `/join/:invitationToken` — invitation acceptance; token is single-use, scoped, expiring, and never grants authority beyond an explicit membership.
- `/app/setup` — authenticated first-use state for a person with no active organization membership: create a workspace or accept an invitation. Creating a workspace grants only narrowly scoped membership administration, not work-approval authority.
- `/app/today`, `/app/work`, `/app/community`, `/app/records` — authenticated destinations with refresh-safe URLs.

Every protected URL checks the server session on boot and refresh. No active organization or no authorized membership leads to `/app/setup`, not access to seeded records. Deep links survive auth redirects without allowing open redirects.

### Shared shell

At desktop widths: compact navigation rail, content header with location and organization context, searchable record/action command surface, primary work surface, and one account menu. The account menu shows the authenticated person and active organization; it can change context only among server-returned active memberships and signs out through the server. At small widths, navigation becomes a labeled, keyboard-accessible drawer/bottom navigation with a visible page title and primary action.

Use the repo's Structural Emergence identity: warm mineral/ivory as default per charter B4; forest/sage as a restrained action/state accent; established sans for operations, serif only for editorial moments or record names where it improves identification, mono for compact identifiers and measured values. Keep current named tokens as the source of truth; do not add a second token system. Dark theme remains available if contrast and all states are verified. No shader, three-dimensional scene, custom cursor, scroll-jacking, permanent animation, extra UI framework, or global redesign library. Motion is limited to brief opacity/transform transitions and respects reduced-motion preferences.

### Today projection

The first screen is composed from server-authorized tasks and records, not static persona cards or generic KPI tiles. Each item states: the record, the requested action, the accountable deadline/state when real, and why the current person is allowed to act. One primary button opens the exact work stratum and retains the originating URL. Counts must match the queue query. A zero-result state says there is nothing awaiting the person and offers only actions they are authorized to take.

Task assignment is not inferred from a role name alone. It is derived from authenticated person + active organization membership + scoped mandate/permissions + visible record state. Recommendations never grant authority. Do not fabricate deadlines, counts, assignment, safety impact, status, or “AI saved” values.

## 4. Identity and authorization

Implement the accepted B12 architecture, not a client-only sign-in imitation:

- Better Auth owns account authentication and session lifecycle using PostgreSQL through the Drizzle adapter. Same-origin, secure, HTTP-only, appropriately SameSite cookies are used in production; secure attributes are environment-correct in local development.
- Map Better Auth user ID to a stable `apt_persons.id`. Person, account, organization, membership, actor, and mandate remain distinct. No global role or user-selected role grants access.
- Resolve session → APT person → active organization membership server-side for every protected endpoint. A client-supplied actor/person/org/role is ignored or rejected as authority. Membership and tenant-scoped record checks happen in the same transaction/query boundary as reads and writes.
- Default deny. Enforce permissions on every mutation and sensitive read. Preserve separation-of-duties and actor attribution in the restored domain engine. Client hiding/disabled controls are helpful presentation only, never security.
- Remove the persona switcher from the production bundle. Seeded personas remain fixture-only and cannot be reached through an unauthenticated endpoint. Development identity simulation, if retained for automated tests, is gated by explicit test configuration and cannot start in production.
- Sign-out invalidates the server session, clears the cookie, and returns to `/`; browser back/refresh cannot reopen protected data. Expired/revoked sessions show a concise re-authentication state and preserve only a safe same-origin return path.
- Sign-up does not ask users to choose a global role. It creates the person identity and provides a secure next step: accept an invitation or create a personal/organization context under the membership rules. Organization creation grants only scoped member/invitation administration; it does not grant work authorization, verification, or approval. Authority is granted by explicit membership/mandate, not onboarding choice.
- Email verification, password recovery, throttling, and abuse controls are active only when a real delivery configuration exists. No pretend Google/GitHub/SSO buttons. Provider outages fail closed and are reported accurately.

## 5. Persistence and migration

PostgreSQL is the canonical system of record under B12. Do not ship a production path that authenticates users in PostgreSQL while silently authorizing workspace records from an unscoped local SQLite file.

- Add Drizzle schemas and additive migrations for Better Auth, APT people, organizations, memberships, actor/person links, and workspace record families needed for the shipped journey.
- Port the active SQLite record repositories needed by Today → Work → Records into PostgreSQL with explicit foreign keys, organization scope, version/audit fields, and transaction boundaries. Keep domain concepts provider-independent; adapt the restored engine through repositories rather than deleting its workflow semantics.
- Provide an explicit, repeatable, dry-run-first migration/import tool for the existing SQLite prototype. Preserve IDs, provenance, source and record status; report skipped/invalid rows; never import demo identities as authenticated production users. Migration never drops the source DB. Production import needs an approved backup/restore path and explicit execution authorization.
- Keep local seed/test fixtures separate from runtime production startup. Migrations run through the documented command, not destructive or implicit boot-time behavior.

## 6. Visual and interaction craft

- Useful state renders immediately: stable app shell + real loading skeletons for the specific list/detail, not a blank page or theatrical preloader.
- Consistent shared primitives for buttons, form controls, menus, dialogs, tables/lists, status, and toast feedback, using existing React/Lucide/CSS tokens. No shadcn/Tailwind migration unless a demonstrated gap cannot be met with existing primitives.
- Clear hierarchy: page title, active context, primary action, task list, record metadata. Eliminate explanatory paragraphs that repeat a label or sell a feature inside operational screens. Put definitions/help behind contextual disclosure only when a term is genuinely unfamiliar or consequential.
- Inputs have persistent labels, errors, autocomplete/inputMode, password-manager support, submit loading state, and preserved non-secret fields on recoverable errors. Never log passwords, cookies, reset tokens, or auth response bodies.
- Every action gives a pending, success, or error state; retries are idempotent for writes. Destructive/irreversible actions require an explicit confirmation and explain their consequence in one sentence.
- Empty state, permission-denied, not-found, network-offline, API unavailable, expired session, and conflict states are first-class and non-contradictory.
- Search supports records and actions the viewer may access, returns source/type/status, and has keyboard navigation/escape. Shortcuts never steal focus from text inputs and have a discoverable help list.

## 7. Security, privacy and operations

- Same-origin API; production HTTPS; secure cookie settings; CSRF defense appropriate to cookie-authenticated mutations; strict trusted origins; safe redirect validation; request size limits; auth and mutation rate limits; security headers and CSP; no secrets in client bundles.
- Redact private records before serialization. Verify tenant/org isolation with two independently authenticated users in distinct organizations. Include negative tests for guessed record IDs, changed query params, forged body actor IDs, revoked memberships, expired sessions, unauthorized commands, and replayed invitation/recovery tokens.
- Audit attributable consequential actions; do not use audit logging to store credentials or unnecessary sensitive content. Apply data minimization, export/correction/deletion rules per the governing protocol and retention policy.
- Add structured server logs with request IDs and redaction. Health/readiness endpoints reveal no secrets or tenant data. Operational runbook documents environment setup, migrations, email setup, key rotation, backup/restore verification, incident response, and rollback/forward policy.
- A local development stack can be complete and verifiable; production readiness is not claimed until a real domain/TLS deployment, managed PostgreSQL, email provider, backups/restore drill, alerting, and operational ownership are evidenced.

## 8. Accessibility, responsiveness and performance

Target WCAG 2.2 AA for the shipped routes: semantic landmarks, skip link, logical headings, full keyboard operation, visible unobscured focus, accessible status announcements, contrast, reduced motion, password-manager compatibility, no cognitive puzzle requirement, and pointer targets meeting 24×24 CSS px minimum (prefer 40×40 for primary mobile controls).

Verify at 1440, 1024, 768, and 390 CSS px, plus keyboard-only and 200% zoom. No horizontal overflow, clipped dialogs, hover-only functions, or hidden focused controls. Test a throttled 3G profile and request failures. Avoid loading the entire product bundle for the public landing/sign-in; split route-level code only when it materially improves measured entry time without creating a new state-management layer.

## 9. Scope and sequence

Deliver in reviewable slices while preserving one end-to-end acceptance goal:

1. **Baseline and operational truth:** route inventory, dependency/config cleanup, production-vs-test environment rules, clear dev run; update stale AGENTS/QUICKSTART only to describe the actual stack and verified commands.
2. **Database and identity foundation:** PostgreSQL reachability, Drizzle schema/migrations, Better Auth config, stable person/org/membership model, session resolver and protected API middleware. Fail closed by default.
3. **Workspace data boundary:** PostgreSQL repositories for the selected journey; guarded reads/writes; explicit SQLite import tool; preserve existing kernel contract suite and add DB-backed authorization tests.
4. **Journey UI:** public landing → sign-in/sign-up/recovery/invitation → Today → My work → Community → Records → sign-out. Route guards, session restore, active organization selection, responsive shell, error/loading/empty states.
5. **Hardening and evidence:** independent-user E2E tests, authorization adversarial tests, accessibility and visual sweeps, persistence/refresh/retry tests, operational docs/runbook.

Do not add new domain programs, student actor model, payment processing, production agent runtime, new chart/graph features, or complete B14 Preact framework migration in this implementation. Treat those as separately reviewed tasks. Existing functionality is preserved if its server-backed route is part of the supported flow; otherwise it remains clearly secondary, not silently represented as complete.

## 10. Acceptance gates

### Functional

- Anonymous requests to all protected routes/APIs are denied; sign-in returns to a valid requested path.
- Sign-up maps exactly one stable person; sign-in, refresh, recovery, invitation acceptance, organization switching, sign-out, and session expiry work in browser tests.
- At least two separately authenticated persons in distinct organizations see only authorized records. Changing URL, actor ID, organization ID, body fields, or record IDs never crosses the boundary.
- Authorized person can complete one real seeded local journey from need/offer through commitment, activity/evidence, independent review/acceptance, and records, preserving each server-side transition and audit/provenance. Fixture content is labeled as test data in test environments only.
- Actions are permission-gated server-side, correctly attributed, safely retryable, and reflected in Today after refresh.
- Landing, auth, account recovery, protected routes and logout have complete loading, failure, success, empty, denied and not-found states.

### Quality

- Strict typecheck, production build, server contracts, unit tests, DB-backed isolation tests, and browser journey tests pass in documented sequence.
- WCAG 2.2 AA target: automated scan plus keyboard/screen-reader-oriented manual checks of public/auth/Today/work/detail/menu/dialog/error states.
- At 1440/1024/768/390 and 200% zoom: no horizontal overflow or lost function; screenshots reviewed in the production theme.
- No unhandled console/page errors, leaked credentials, fake auth affordances, unverified count, dead primary nav, or unexplained placeholder screens.
- Measured: time-to-interactive/first useful content on landing and Today; completion rate and median time for the core work path in moderated task checks with representative school, cooperative, research and builder participants. Report sample size and limits; do not infer universal success from synthetic tests.

### Release classification

- **Local workflow complete** only when all functional/quality checks are verified against local PostgreSQL and a local mail catcher/provider test.
- **Production-ready** only after deployment/TLS, real email verification and recovery, backup/restore rehearsal, monitoring, secure secret management/rotation, incident ownership, and production two-account isolation evidence exist. A successful build alone never satisfies this gate.

## 11. Benchmark principles

Reference material reviewed 2026-11-30:

- Palantir Foundry docs describe a persistent navigation sidebar, home/search, recents, favorites, application access, and contextual dashboards. Borrow the predictable shell and search; do not copy its breadth because APT-LABS has a smaller daily task set.
- Databricks workspace docs emphasize homepage shortcuts, workspace object navigation, and recents. Borrow direct return to recent authorized work; do not create extra navigation catalogs or AI upsell surface.
- Linear navigation guidance centers Inbox/My Issues, shared workspace, favorites, and Cmd/Ctrl+K quick navigation. Borrow the personal queue + fast command/search pattern, while retaining accessible visible navigation for non-power users.
- WCAG 2.2 guidance covers visible/unobscured focus, 24×24 minimum target size, and accessible authentication. Apply it to the actual forms and shell, not as a badge claim.

These are pattern references, not measured evidence that APT-LABS can outperform these products.
