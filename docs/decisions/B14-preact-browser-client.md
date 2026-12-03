# B14 — Preact Browser Client

| Field | Value |
|---|---|
| Decision ID | B14 |
| Date | 2026-11-26 |
| Status | Accepted as a possible future browser migration direction; B18's current delivery explicitly retains the runnable React/Vite workspace. A Preact migration is separate and not part of this end-to-end implementation. |
| Scope | Browser UI framework and frontend build only |
| Decision | Replace the Angular browser client incrementally with Preact + TypeScript + Vite, following the user-approved migration. Keep the current Express API, Better Auth, PostgreSQL, Drizzle, server authorization, domain contracts, and B13 shared-network model. Remove Angular frontend dependencies only after route, session, API, and workflow parity is demonstrated by scoped checks. |
| Authority | Explicit user approval in the 2026-11-26 workspace redesign conversation |
| Related | Charter A1–A10 and B1–B8/B13; B12 permanent identity infrastructure; historical design spec removed from the tree (git history: `docs/superpowers/specs/2026-11-26-aptlabs-preact-workspace-design.md`) |

## Context

At the time B14 was recorded, the repository shipped an Angular 22 standalone/zoneless frontend with an Express API, Better Auth, PostgreSQL/Drizzle, and a server-backed undertaking workflow. The current runnable tree has since changed: the root package scripts serve `apps/workspace/`, a React/Vite + Express prototype whose domain engine uses SQLite. B18 explicitly keeps this React/Vite client for the current end-to-end delivery; do not infer the former stack or B12 integration is still the active runtime. The frontend framework is an implementation choice, not the B13 product architecture.

Those attachments are independent React/Next.js prototypes, not a drop-in client. They introduce separate Supabase or SQLite schemas, seed records, role models, action systems, server runtime assumptions, and speculative security/cryptographic/offline assertions. They are design references only and are not authority for APT-LABS semantics or runtime behavior.

## Decision details

1. Use Preact + TypeScript + Vite as the target browser stack. Keep views route-level and task-focused; use URL routes, small typed API/session boundaries, Preact-native primitives, semantic HTML, and the current Structural Emergence tokens. Framework choice does not itself reduce complexity; preserve clear boundaries and test real behavior.
2. Keep `libs/ontology` and `libs/domain` framework-independent. Existing product/domain meanings, evidence labels, stable records, and authorization contracts survive the renderer migration.
3. Keep Better Auth session resolution and all permissions on the existing server. Client role labels, selected organizations, route state, and visibility controls never confer authority.
4. Keep the same-origin Express API and PostgreSQL/Drizzle system of record. Never use prototype SQLite as a runtime source or import Supabase fixtures, seeded personas, or demo identities as authenticated users. B18's approved migration plan permits only an explicit, reviewed, dry-run-first import of eligible domain records, preserving provenance and leaving the SQLite source untouched.
5. Follow B18 for primary workspace navigation: Today, My work, Community, and Records. Commons, Network, Workbench, and specialist capabilities remain reachable in the relevant task/record context. This narrows the presentation choice only; the shared store, workflow semantics and authority guarantees do not change.
6. Migrate one route slice at a time with both frontends retained until its behavior is checked. Do not run two frontends simultaneously in one browser runtime as a permanent architecture. Final Angular removal is a separately scoped cutover gated by route, auth, isolation, build, test, and accessibility evidence.
7. No new database, auth service, workspace identity, workflow engine, global state framework, Nx, SSR, offline sync, graph backend, AI agent runtime, payment, credential, or deployment boundary follows from this choice. Dependencies beyond Preact and the Vite build/tooling require demonstrated need and review.

## Consequences

- B14's incremental Preact direction is not exercised by this delivery. The runnable React/Vite workspace remains the prototype client until an explicit, separately scoped framework decision.
- If a future migration resumes, it must preserve the then-current backend semantics, cookies, route access, deep links, API isolation regressions, and local database safety.
- Existing route behavior and server APIs are the baseline; prototype screens are not parity evidence.
- Node's version floor must remain compatible with the installed Vite release; direct dependencies and lockfile must state the chosen versions.
- Update `AGENTS.md`, `QUICKSTART.md`, architecture and role ownership maps only when the matching implementation/cutover is real. Never pre-label target paths as active implementation.

## Acceptance and verification gate

Angular may be removed only when all supported routes/deep links and session/sign-up/sign-in behavior pass on the new client; Workbench and Studio API regression suites plus browser and unit tests pass; strict typecheck and production Vite build pass; cross-organization denials still hold on the server; and no Angular packages remain in the final runtime/build dependency graph. A green frontend build alone is insufficient; report the checks actually run and any remaining gaps.

## Evidence boundary

- `VERIFIED` (historical B14 snapshot): the Angular route table, zoneless bootstrap, shared authorized data service, Express/Better Auth/PostgreSQL/Drizzle implementation, and API regression scripts existed at the time recorded.
- `VERIFIED` (historical additive slice): a Preact/Vite client and its then-current route/tests were present in the B14 implementation snapshot. They are not the active package-script runtime for this delivery.
- `VERIFIED` (current checkout): root scripts run the React/Vite workspace at `apps/workspace/`, with an Express API and SQLite prototype kernel.
- `PLANNED`: any future Preact migration/cutover requires a separate scope and parity evidence.
- `UNKNOWN`: Production deployment topology, full production readiness, and attachment prototype authorization/security guarantees.
