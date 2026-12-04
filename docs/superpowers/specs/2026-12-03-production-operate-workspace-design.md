# Production Operate Workspace — Design

**Status:** Implemented (2026-12-04). The four surfaces ship at
`/operate/{today,work,community,records}` over `GET /api/bootstrap`, `GET /api/today` and
`GET /api/undertakings/:id`; writes still go through `POST /api/commands/execute`. The
`/api/pilot/*` routes named below were the draft plan and are not the shipped read layer. See
`docs/architecture.md` for what runs today and what remains unverified.
**Approach chosen:** Productionize the current React/Vite/Express app; do not rewrite. Port the HTML
reference study's four-module information architecture and interaction patterns into the existing
surfaces, then harden authentication, persistence, server-side authorization, and tenant isolation.

This is a project-sized design document. A fresh subagent builder-check has not been available, so I
have read this document myself as the builder before handing it back, per the brainstorming skill.

---

## 1. Intent

Turn the current runnable workspace into a production-grade "Operate" surface: four primary modules
(Today, My Work, Community, Records) that work over real, session-authenticated, persistent data,
rather than an illustrative HTML study or a demo shell.

The two attached HTML files are a design reference, not source. The production build re-implements
the same four-module journey in the existing React app, over the existing kernel and pilot API, so
that the UI and the data layer share one record system and one identity.

## 2. What the HTML reference contributes

- **Module set:** Today, My Work, Community, Records, with Connect represented separately. This
  matches the B18 task-first navigation.
- **Today:** one "next move" with a concrete suggested action and duration; an attention queue; a
  short list of in-motion work; one matched opportunity; two illustrative metrics.
- **My Work:** filterable undertaking list (all / leading / contributing / awaiting / completed)
  with a detail panel showing role, next checkpoint, host, outcome pathway, connected people, and
  recent activity.
- **Community:** search plus tabs (Opportunities / People & crews / Knowledge), with chips,
  status tags, and a "before you commit" caveat panel.
- **Records:** table plus detail, separating record type, maturity, and assurance state; a
  provenance field; and an explicit "maturity vs assurance" distinction box.
- **Interaction grammar:** command palette (⌘K) for jump/switch, toasts for consequence feedback,
  breadcrumbs, and a sticky top bar with search.

What the HTML does **not** give us: real authentication, persistence, server-side authorization,
tenant isolation, validation, or any of the production properties this design requires. We port the
information architecture and interaction patterns, not the implementation.

## 3. What the current app already has

- React 19 + Vite 6 + TypeScript client under `apps/workspace/`; Express 5 API; SQLite prototype
  kernel; session-derived identity (ADR B20).
- A session API (`/api/auth/session`, `/api/pilot/auth/login`) that already returns a `csrfToken`
  and pins writes to the session actor.
- Existing module surfaces: `CommonsModule`, `NetworkModule`, `WorkbenchModule`, `RecordsModule`,
  `SublimeDesk`, `WorkspaceOverview`, plus `CommandPalette` and `RightInspector`.
- A pilot domain API (`/api/pilot/*`) with today, undertakings, commitments, work items, evidence,
  review, invitations, and organisations, all session-scoped for writes.
- Existing design tokens (`workspace.css`, `tokens.css`) already carry a warm monochrome system, an
  epistemic-semantics color language, and the four primary modules.

The gap is not "we have no shell." The gap is that the four modules' content is not yet driven
end-to-end by real, validated, session-scoped data with durable storage and tenant isolation.

## 4. Goals

- One authenticated person signs in and sees exactly their own Today, My Work, Community, and
  Records views over persistent data.
- Every read and every write is authorized server-side; no client-supplied actor id grants
  authority.
- The four modules are the primary navigation; Studio, Connect, and advanced Operate modules stay
  behind the existing lock for a beginner-friendly default.
- The visual language is the warm monochrome editorial system: no Inter, no generic icon library,
  no heavy shadows, no gradients, no pill-shaped large containers, no emoji.
- Loading, empty, error, and "demo data" states are explicit and honest. Demo records are never
  presented as live, real, or verified.

## 5. Non-goals

- No rewrite of the kernel, the pilot domain, or the identity layer.
- No new identity system, no blockchain prerequisite, no universal reputation score.
- No national-scale claims, offline sync, localization, or recovery tooling in this release.
- No new visual theme; we refine the existing warm monochrome system, not replace it.

## 6. Anti-goals (what would make this a failure even if it technically works)

- Presenting synthetic demo records as live or verified.
- A UI that shows data a person is not authorized to see, or that writes with a client-supplied
  actor id.
- A shell that looks polished but whose buttons are dead (no real consequence).
- Introducing a second record system that forks identity, authority, or history from the shared
  kernel.

## 7. Constraints

- Identity and authority remain server-side. The client only ever sends a command and a
  `idempotencyKey`; the actor comes from the session.
- Reads default to the session actor. An explicit "view as" override is read-only and only for a
  platform operator, per the existing bootstrap behavior.
- Durable storage target is PostgreSQL + Drizzle (B12). The SQLite kernel remains the prototype
  reference data and is not a production source of truth.
- The selected primary navigation is B18: Today, My Work, Community, Records.
- Evidence labels must stay distinct: VERIFIED / PROTOTYPE / TARGET / PLANNED / UNKNOWN.

## 8. Approaches considered

- **A. Productionize current app (chosen).** Keep the existing React shell, the existing kernel and
  pilot API, and the existing lock. Re-point the four modules at real session-scoped data, harden
  the data layer and authorization, and refine the visual system. Lowest risk; preserves working
  code; one record system.
- **B. Clean four-surface rebuild.** Rebuild Today / My Work / Community / Records from the HTML,
  then connect them to the API. Cleaner visual reset, but more work and a second UI to maintain;
  discards the working kernel and module code.
- **C. Static HTML only.** Use the reference files as static prototypes. Fastest, but not
  production-ready and not a workspace over real data.

Approach A was selected by the user.

## 9. How it gets built

### 9.1 Module re-pointing

Each of the four modules is re-pointed from demo/bootstrap data to the pilot domain API where it
exists, and to a new session-scoped endpoint where it does not.

- **Today** — `GET /api/pilot/today` becomes the source. One next action, an attention queue,
  in-motion work, one matched opportunity, and two metrics, all derived server-side from the
  session actor's undertakings, commitments, work items, and evidence.
- **My Work** — `GET /api/pilot/undertakings` plus `GET /api/pilot/undertakings/:id` drive the
  list and detail. Filters (all / leading / contributing / awaiting / completed) are computed from
  the session actor's role on each undertaking.
- **Community** — a new session-scoped endpoint, `GET /api/pilot/community?tab=opportunities|people|knowledge`,
  derived from the network/intentions and capability records scoped to the session actor's authorized
  institutions. It returns only what the actor may see. Ships labelled PROTOTYPE; it is not verified
  until the two-account isolation test passes against it.
- **Records** — `GET /api/pilot/evidence` plus the existing claims/provenance records drive the
  table and detail. Maturity and assurance remain separate fields; never collapse them.

### 9.2 Data layer

- The four modules are re-pointed at the existing session-scoped pilot API on the SQLite kernel. This
  release does **not** require the PostgreSQL/Drizzle move (B12 target); it is a separate, later
  step and is listed in §11 as a release gate, not a blocker for the module re-pointing.
- Every read and write query is scoped by the session actor's `kernelActorId` (or their authorized
  institutions) in the query, not by filtering in the client.
- A two-account isolation test must show that account A cannot read or write account B's
  undertakings, commitments, work items, or evidence. This test runs against the current SQLite
  kernel now, and again after the Postgres move; it is the same test, not two different ones.
- Idempotent writes: every mutating command carries an `idempotencyKey`; a repeated submission
  returns the original result rather than creating a duplicate.

### 9.3 Authorization

- Sign-in, session, and sign-out are all server-side. No localStorage auth fallback.
- `requireIdentity` on every route; writes additionally verify the CSRF token.
- The "view as" read-only override is operator-only and never grants write authority.

### 9.4 Visual system

- Use the existing warm monochrome tokens; do not introduce Inter, Lucide, heavy drop shadows,
  gradients, glassmorphism, pill-shaped large containers, or emoji.
- Typographic contrast with an editorial serif for record/page names and a precise sans/mono for
  interface and readouts. Body text is off-black on warm bone, never absolute black.
- Cards: `1px solid #EAEAEA`, `8px` or `12px` radius, generous internal padding.
- Status uses the muted pastel set; a single warm spot or grain adds depth, never a bright hero.
- Motion is quiet: fade + 12px translateY on entry, subtle hover shadow shift, staggered reveals;
  all gated behind `prefers-reduced-motion`.
- Icons come from Phosphor (already installed), with a standard stroke weight.

### 9.5 Interaction

- Keep the existing command palette and contextual inspector; re-point them to the four modules and
  to real records.
- Replace hand-rolled toasts with a single consistent toast system so every consequential action
  has one feedback pattern.
- Loading, empty, and error states are first-class on every module, not just on the shell.

## 10. What is left to the builder

- The exact per-endpoint query shapes and their Drizzle schema mappings, once the pilot domain is
  moved to PostgreSQL.
- The precise "next move" derivation rule for Today (which undertaking/action is picked first).
- Whether Community discovery is served from the existing intentions/capability records or needs a
  new session-scoped endpoint; if new, it ships labelled PROTOTYPE.
- The concrete list of idempotency keys each mutating command must accept.
- Two-account and operator "view as" test cases.

## 11. Release gates (honest evidence labels)

**For this release (four modules over session-scoped pilot API on SQLite):**

- [ ] Build and tests pass from the repository root.
- [ ] Two-account tenant isolation is proven by a test against the current kernel, not by review.
- [ ] A real sign-in → session → data flow is exercised end-to-end for all four modules, not just a redirect.
- [ ] Demo records are visibly labelled as such and never presented as live.
- [ ] No route grants authority from a client-supplied actor id.
- [ ] Community endpoint ships labelled PROTOTYPE.

**For the B12 Postgres target (separate, later step; not a blocker for this release):**

- [ ] Migrations checked into the repo, run via `npm run db:migrate`.
- [ ] Two-account isolation test re-run against Postgres and passing.
- [ ] No SQLite kernel query in the hot path.

Anything not checked above must not be described as delivered production capability.
