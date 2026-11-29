# APT-LABS Preact Workspace and Benben-OS Cutover Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Port all supported workspace and Benben-OS browser routes/workflows to one Preact + TypeScript + Vite application and make it the primary build only after parity and release gates pass.

**Architecture:** Keep Express, Better Auth, PostgreSQL/Drizzle, `libs/domain`, `libs/ontology`, and server-side authorization unchanged. Add Benben-OS as a route-contained Preact experience with one API boundary, one server-derived session/capability context, and task-specific screens; retain Angular until the Preact client proves parity. Preserve the existing separate school-console visual context while sharing tokens, controls, state patterns, and build/runtime.

**Tech Stack:** Preact 11, TypeScript 6 strict, Vite 8, `preact-iso`, Better Auth browser client, existing Express APIs, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-28-aptlabs-preact-workspace-cutover-design.md`

## Global Constraints

- Browser target: Preact + TypeScript + Vite; existing server/auth/database/domain contracts remain authoritative.
- Node floor: `^20.19.0 || >=22.12.0`.
- Authorization is server-side; client roles, capabilities, URL state, and visibility never grant authority.
- Do not add dependencies, database schemas, APIs, demo records, local authentication, or new runtime boundaries without a separate approved decision.
- Preserve current Structural Emergence design direction; share tokens and interaction patterns without forcing Benben-OS into the workspace shell.
- Keep Angular as primary until route, auth, workflow, isolation, build, test, and accessibility gates pass.
- No production deploy, production data mutation, infrastructure changes, or deletion of unrelated/untracked user files.
- Evidence labels are explicit: `VERIFIED`, `PROTOTYPE`, `TARGET`, `PLANNED`, `UNKNOWN`.

## Review Focus

1. Direct deep links and page refresh on `/benben-os/*` retain the intended route and authentication return path; cover in Benben route browser tests.
2. Accounts without school membership and accounts requiring school selection get distinct, honest states; cover server-shaped `no_school_membership` and `school_selection_required` responses.
3. Teachers cannot use hidden UI assumptions to exceed assigned class/subject scope; browser mock proves affordance and API regression proves the actual server denial.
4. Failed/duplicate attendance, mark confirmation/reopen, payment, or invoice requests do not appear successful or silently discard user input; cover error response and visible state in workflow browser tests.
5. Learner/guardian, mark, and fee data remain within labelled/scrollable regions on narrow screens without page overflow; cover 390px and 1440px layouts.

---

### Task 1: Benben-OS API/session boundary and routed shell

**Files:**
- Create: `preact/src/benben/types.ts`
- Create: `preact/src/benben/api.ts`
- Create: `preact/src/benben/session.tsx`
- Create: `preact/src/benben/app.tsx`
- Create: `preact/src/benben/shell.tsx`
- Create: `preact/src/benben/format.ts`
- Create: `preact/src/benben/onboarding.tsx`
- Create: `preact/src/benben/styles.css`
- Modify: `preact/src/main.tsx`
- Modify: `preact/src/styles.css`
- Test: `preact/src/benben/api.test.ts`
- Test: `preact/src/benben/format.test.ts`
- Test: `tests/preact/benben.spec.ts`

**Interfaces:**
- Consumes: Existing Preact `AuthProvider`, `useAuth`, `signOut`; same-origin browser runtime; existing `/api/benbenos` contract and `libs/benbenos/src/permissions.ts` role vocabulary.
- Produces: `BenbenApi.get<T>(path: string): Promise<T>`, `BenbenApi.send<T>(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T>`; `BenbenSessionProvider`; `useBenbenSession(): { me: Me | null; loading: boolean; error: string | null; needsSchool: boolean; can(capability: string): boolean; refresh(): Promise<void>; createSchool(payload: unknown): Promise<void> }`; `<BenbenApp />` route dispatch for all Benben child paths; `BenbenOnboarding({ onCreated })`. Preserve explicit `school_selection_required`; do not invent or silently choose a membership.

- [ ] **Step 1: Add failing API boundary tests** for cookie credentials, JSON mutations, non-JSON/empty response behavior, network errors, and preservation of HTTP status plus API error code.
- [ ] **Step 2: Run `npm run test:preact -- --reporter=dot`** and confirm the new API contract tests fail before implementation.
- [ ] **Step 3: Implement the typed Benben API boundary, copied server response types, formatting/error vocabulary, school session context, role-aware shell, and onboarding form**; route `/benben-os` and `/benben-os/*` through `<BenbenApp />` without changing workspace route behavior.
- [ ] **Step 4: Add browser tests** for direct Benben routes, loading/retry, sign-out, no-membership onboarding state, and the explicit multi-membership-required error.
- [ ] **Step 5: Run `npm run test:preact` and `npm run test:e2e:preact`**; expected: existing Preact tests and Benben shell/API tests pass.

### Task 2: Overview, school onboarding, learners, and attendance

**Files:**
- Create: `preact/src/benben/overview.tsx`
- Create: `preact/src/benben/onboarding.tsx`
- Create: `preact/src/benben/learners.tsx`
- Create: `preact/src/benben/attendance.tsx`
- Modify: `preact/src/benben/app.tsx`
- Modify: `tests/preact/benben.spec.ts`
- Test: `preact/src/benben/format.test.ts`

**Interfaces:**
- Consumes: Task 1 `BenbenApi`, `useBenbenSession`, `Page`/state patterns and shared format helpers.
- Produces: Screen exports `BenbenOverview`, `BenbenOnboarding`, `BenbenLearners`, `BenbenAttendance`; `splitTerms(startsOn: string, endsOn: string)` with the existing UTC three-term boundaries.

- [ ] **Step 1: Add failing tests** for valid/invalid term splitting, school onboarding payload, learner create/search/filter/detail/enrolment, and attendance save of selected rows only.
- [ ] **Step 2: Run focused Benben format tests and browser tests**; expected: missing exports/flows fail.
- [ ] **Step 3: Port the four screens** with labelled forms, retained server state after errors, per-action pending states, explicit no-data states, and no invented records.
- [ ] **Step 4: Add a 390px and 1440px browser check** for learner detail and attendance table containment, labels, focus, and absence of document overflow.
- [ ] **Step 5: Run `npm run test:preact` and `npm run test:e2e:preact`**; expected: learner, onboarding, and attendance flows pass.

### Task 3: Assessment authoring, mark entry, confirmation, and reports

**Files:**
- Create: `preact/src/benben/assessments.tsx`
- Create: `preact/src/benben/reports.tsx`
- Modify: `preact/src/benben/app.tsx`
- Modify: `tests/preact/benben.spec.ts`
- Test: `preact/src/benben/academics.test.ts`

**Interfaces:**
- Consumes: Task 1 types/API/session; Task 2 formatting helpers.
- Produces: `BenbenAssessments`, `BenbenReports`; `validateSchemeTotal(scheme: SchemeQuestion[], maxScore: number): boolean` for client feedback only (server validation remains mandatory).

- [ ] **Step 1: Add failing tests** for scheme total validation, draft mark save, answer-sheet auto-mark submission, confirm/reopen affordances, report generation, and print action semantics.
- [ ] **Step 2: Run focused academic tests**; expected: unimplemented helpers/flows fail.
- [ ] **Step 3: Port assessments and reports** preserving server-authoritative draft/confirmed states and independent role controls; display server errors without claiming a failed write succeeded.
- [ ] **Step 4: Add browser tests** proving marks cannot be edited while confirmed, confirm/reopen use separate requests, and API denials remain visible.
- [ ] **Step 5: Run `npm run test:preact` and `npm run test:e2e:preact`**; expected: academic workflow tests pass.

### Task 4: Fees, school setup, staff, assignments, and audit

**Files:**
- Create: `preact/src/benben/fees.tsx`
- Create: `preact/src/benben/setup.tsx`
- Create: `preact/src/benben/staff.tsx`
- Modify: `preact/src/benben/app.tsx`
- Modify: `tests/preact/benben.spec.ts`
- Test: `preact/src/benben/finance.test.ts`

**Interfaces:**
- Consumes: Task 1 API/session/types; Task 2 format helpers; Task 3 screen conventions.
- Produces: `BenbenFees`, `BenbenSetup`, `BenbenStaff`.

- [ ] **Step 1: Add failing tests** for KES string-to-cents parsing boundaries, fee payment, invoice generation, academic-year/term/class creation, invitation and role/status update, assignment removal, and server-denial/error feedback.
- [ ] **Step 2: Run focused finance tests**; expected: unimplemented formatting and flows fail.
- [ ] **Step 3: Port fee, setup, and staff screens** with idempotency/duplicate responses reported honestly, confirm-before-destructive controls where applicable, and server-derived navigation.
- [ ] **Step 4: Add narrow/wide browser tests** for dense ledger/staff tables and all labelled form actions.
- [ ] **Step 5: Run `npm run test:preact` and `npm run test:e2e:preact`**; expected: fee/setup/staff workflow tests pass.

### Task 5: Parity audit, primary build/deploy cutover, and Angular retirement gate

**Files:**
- Modify: `package.json`
- Modify: `vercel.json`
- Modify: `vite.preact.config.ts`
- Modify: `playwright.preact.config.ts`
- Modify: `AGENTS.md`
- Modify: `QUICKSTART.md`
- Modify only after verification: `angular.json`, root Angular bootstrap/routes/components/specs, Angular-only dependencies and lockfile
- Test: `tests/preact/workspace.spec.ts`
- Test: `tests/preact/benben.spec.ts`

**Interfaces:**
- Consumes: complete Preact workspace and all eight Benben routes from Tasks 1–4; current Angular route and workflow inventory; existing Workbench/Studio/Benben API isolation suites.
- Produces: root `npm start`, `npm run build`, `npm test`, `npm run typecheck`, and deployment output target the Preact app only after all gates pass; legacy routes resolve; Angular frontend removal proposal and evidence ledger.

- [ ] **Step 1: Expand route/deep-link tests** to cover every supported workspace/Benben route, root redirect, legacy aliases, refresh, auth redirect preservation, and unknown routes.
- [ ] **Step 2: Run the full parity/evidence suite on the retained dual tree:** `npm run typecheck`, `npm run build:preact`, `npm run test:preact`, `npm run test:e2e:preact`, `npm run test:workbench-api`, `npm run test:studio-api`, Benben API suite, current `npm run build`, and `npm test`.
- [ ] **Step 3: Check accessibility/responsive/performance evidence** at 390px, 760px, 1024px, and 1440px; inspect keyboard paths and reduced motion; record measured Preact build output and route-specific load evidence.
- [ ] **Step 4: Switch root scripts and Vercel output to Preact only if every previous gate passes.** If a gate is unavailable or fails, keep Angular deployment as-is, record the exact blocked criteria, and do not remove Angular source/dependencies.
- [ ] **Step 5: Remove only Angular frontend files/dependencies proven unused** after cutover approval; rerun root build/typecheck/unit/browser/API suites and inspect the final dependency graph and diff scope.

## Plan self-review

- Spec coverage: the plan maps the existing workspace routes and every Benben operational workflow into route/auth integration, four implementation slices, and a separately gated build/deployment cutover.
- Critical review inputs are called out above and attached to owning tasks; server isolation remains tested by existing API suites.
- Cutover does not assume the Angular routes or APIs are disposable. It explicitly preserves Angular if parity evidence is missing.
- Factory readiness stays bounded to repeatable client build/configuration and verified browser behavior; unverified production operations remain outside the claim.
