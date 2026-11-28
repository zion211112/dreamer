# APT-LABS Preact Workspace and Benben-OS Cutover Design

**Status:** Approved by the user on 2026-11-28.  
**Scope:** Browser application migration and experience quality.  
**Authority:** B14 (`docs/decisions/B14-preact-browser-client.md`), B15, charter A1–A10/B4–B8/B13, and explicit user approval in this thread.

## Goal

Deliver one production-buildable Preact + TypeScript + Vite browser client for the APT-LABS workspace and Benben-OS, then remove the Angular frontend only after route, auth, data-isolation, accessibility, build, and independent-verification gates pass.

“Factory-ready” means repeatable build/test/deployment configuration and production-quality, evidence-backed browser behavior. It does not imply that unverified hosting, backups, recovery, mail delivery, incident response, or live service operations are production-ready.

## Architecture

- Preact + TypeScript + Vite is the sole target browser runtime and build output.
- Keep the existing Express API, Better Auth, PostgreSQL/Drizzle schemas, `libs/domain`, `libs/ontology`, and server-side policy/authorization. This task introduces no server, data-store, identity, or authority replacement.
- Use one same-origin session provider and typed API boundary. Workspace and Benben-OS retain distinct routes and operational shells; they share frontend runtime, visual tokens, accessible primitives and conventions.
- Benben school membership, school selection, capabilities, and teacher/class scope come from server responses and are enforced on every server request. Client navigation filters are affordances only. When an account has multiple memberships, select only from the server-returned membership list and send the existing `x-benben-school` header; never treat browser state as authorization.
- Keep Angular in the repository and deployment path while parity is incomplete. Make Preact the root production/dev app only after cutover gates are independently verified. Remove Angular code/dependencies only after no supported route or server integration depends on them.
- Do not add dependencies, seed/demo records, local authentication, server-side rendering, offline sync, new APIs, or new data schemas as part of the port.

## Route and behavior parity

Preserve the current supported URL surface:

- Public: `/`, `/landing`, `/sign-in`, `/sign-up`, including session-aware landing, redirect preservation, form validation, failure states, and sign-out.
- Workspace: `/workspace`, Commons, Workbench/list/detail/value and legacy value aliases, Network (people/institutions/capabilities), Records (Canon/Annals/Roll), Studio/Reference alias, Connect, Intelligence, profile/settings, and legacy ontology/sovereignty aliases. Keep honest planned states where functionality is not implemented.
- Benben-OS: `/benben-os` overview, `/learners`, `/attendance`, `/assessments`, `/reports`, `/fees`, `/setup`, and `/staff`, plus unknown-path behavior. Preserve onboarding for accounts without school membership, the explicit `school_selection_required` response for accounts with multiple memberships (do not silently select or invent an identity), capability-aware navigation, data loading/error/retry states, and all existing forms and actions. A real multi-school chooser requires a separately scoped server contract because the current error response does not provide the membership list.
- Deep links must survive refresh and authentication redirects. Back/forward navigation must retain the routed view and filters encoded in the URL where already supported.

Benben workflows to preserve: school/year/term onboarding; learner create/search/filter/detail/guardian/enrollment; class/date attendance entry and save; formative/summative assessment creation and mark scheme; answer-sheet auto-marking and manual scores; draft confirmation/reopen separation; term reports and printable report cards; fee structures, invoice generation, ledger, and payment recording; school-year/term/class setup; staff invitation/role/status changes, teaching assignments, and audit history.

## Experience and visual quality

- Follow Structural Emergence: warm, restrained, legible, operational UI. Do not adopt generic dashboard card grids, unsupported metrics, fake live states, decorative charts, unnecessary motion, or fabricated data.
- Keep cross-network coordination and school operations visually coherent but contextually distinct. Reuse colors/tokens, typography, controls, table/forms patterns, status semantics, keyboard behavior, and state messaging; do not force Benben-OS into the workspace navigation shell.
- Make next actions clear. Use terse operational labels, visible attribution and evidence standing, and complete loading/empty/error/success/disabled states. Sensitive learner and finance data should not be placed in public or invented demo content.
- Preserve semantic headings/landmarks, accessible names, keyboard operation, visible focus, reduced-motion preference, WCAG AA contrast, and touch-usable controls. At 390px and desktop widths the document must not horizontally overflow; dense tables may have an explicitly labelled local scroll region.
- Measure the Preact production bundle and representative route load before performance changes. Prefer existing platform/project capabilities; optimize only evidenced bottlenecks.

## Cutover and release gates

Angular remains until every gate below has reproducible evidence on the current tree:

1. Route inventory parity tests cover all supported URLs, legacy redirects, refresh/deep-link behavior, and unknown routes.
2. Better Auth sign-in/sign-up/sign-out, expired-session redirect/return, and failure states pass browser tests.
3. Preact component/browser tests cover each Benben workflow, onboarding, the explicit multiple-membership selection-required state, teacher/role-aware navigation, and backend-denial visibility.
4. Existing Workbench, Studio, and Benben PostgreSQL API isolation/regression suites pass without changing server authority semantics.
5. Strict Preact typecheck, unit tests, browser tests, production build, and deployment rewrite/output configuration pass. The root documented commands target the Preact production app after cutover.
6. Keyboard-only and mobile/desktop responsive checks pass; no horizontal document overflow at 390px, 760px, 1024px, and 1440px; reduced motion and focus are verified.
7. No Angular frontend runtime/build dependencies remain after cutover, except a specific documented non-frontend dependency with a confirmed consumer.
8. A fresh-context independent verifier reviews the frozen diff and evidence ledger before Angular removal is accepted as complete.

A build alone does not establish route parity, data isolation, accessibility, performance, or production operations. Deploying, deleting user data, or changing production infrastructure is outside this authorization.

## Explicitly out of scope

- New workspace verticals, changes to the APT-LABS domain model, new backend APIs, database schema/migrations, or server permission rules. The current Benben `school_selection_required` response is surfaced honestly; a chooser needs an approved server contract.
- A new identity provider, localStorage auth fallback, client-controlled role/school authority, demo persona switching, and mock business records.
- Production deployment, live data migration, infrastructure changes, and claims about backup/recovery/email/incident readiness.
- Deleting unrelated design studies, user-owned artifacts, generated files, skills, or other untracked work.

## Evidence boundary

- `VERIFIED`: Current code has an Angular primary application and an additive Preact client, an Express/Better Auth/PostgreSQL API, Preact workspace/Studio/Connect routes, Benben APIs and Angular screens, and server-side school capability enforcement.
- `PLANNED`: Full Preact route and Benben workflow parity; Preact as root build/deployment target; Angular removal; independent cutover verification.
- `UNKNOWN`: Production hosting topology, restore/recovery exercise, email delivery and full production operations.
