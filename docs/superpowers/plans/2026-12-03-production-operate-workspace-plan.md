# Plan: Production Operate Workspace — Implementation Tasks

**Design doc:** `docs/superpowers/specs/2026-12-03-production-operate-workspace-design.md`
**Approach:** Productionize the current React/Vite/Express app. Do not rewrite. Re-point the four
modules at session-scoped pilot API data, harden the data layer and authorization, refine the
visual system.

Each task below is independently verifiable and commit-ready. A commit point is listed after
every task.

---

## Task 1 — Session-scoped Community endpoint

**Why:** Community module currently has no dedicated pilot endpoint. Without it, the four-module
journey is broken at the Community step.

**Files:**
- `apps/workspace/server/index.ts` — add `GET /api/pilot/community?tab=opportunities|people|knowledge`.
- `apps/workspace/shared/types.ts` — add `CommunityTab` and `CommunityResponse` types.

**Implementation:**
- `tab=opportunities`: return intentions and capability records scoped to the session actor's
  authorized institutions. Filter server-side; do not filter in the client.
- `tab=people`: return people and crews the actor is connected to or authorized to see.
- `tab=knowledge`: return records the actor is authorized to see.
- Each record carries its own evidence label (PROTOTYPE / VERIFIED / etc.). Do not blanket-label
  the response; label each record individually.
- Route requires `requireIdentity`. Reject client-supplied actor ids.

**Commit point:** `feat(server): add session-scoped /api/pilot/community endpoint`

**Verify:**
- `curl http://127.0.0.1:3000/api/pilot/community?tab=opportunities` with a valid session
  returns 200 and records scoped to that actor.
- Without a session, returns 401.
- `npm run build:api` passes.

---

## Task 2 — Two-account tenant isolation test

**Why:** The design doc's release gate requires proof that account A cannot read or write
account B's records. This test is the gate; it must pass before the four modules can claim
production readiness.

**Files:**
- `apps/workspace/server/__tests__/tenant-isolation.test.ts` (new)
- `apps/workspace/server/db.ts` — expose a test fixture that seeds two actors with distinct
  kernelActorIds and distinct undertakings.

**Implementation:**
- Seed two actors: `actor-a` and `actor-b`, each with one undertaking and one work item.
- `actor-a` signs in; `GET /api/pilot/undertakings` must return only `actor-a`'s records.
- `actor-a` attempts `POST /api/pilot/work-items` on `actor-b`'s undertaking → 403.
- `actor-b` signs in; `GET /api/pilot/evidence` must return only `actor-b`'s records.
- Run the same test after the Postgres move; the test file must not change between SQLite and
  Postgres except for the import path.

**Commit point:** `test(server): two-account tenant isolation for pilot domain`

**Verify:**
- `npm test -- --watch=false --include=server/__tests__/tenant-isolation.test.ts` passes.

---

## Task 3 — Idempotency keys on all mutating pilot commands

**Why:** The design doc's §9.2 requires every mutating command to carry an `idempotencyKey`.
A repeated submission must return the original result, not create a duplicate.

**Files:**
- `apps/workspace/server/index.ts` — add idempotency-key handling to all `POST` and `PATCH`
  pilot routes.
- `apps/workspace/shared/types.ts` — add `idempotencyKey` to command request types.
- `apps/workspace/src/api.ts` — generate and send a `idempotencyKey` on every mutating call.

**Implementation:**
- `idempotencyKey` is a UUID v4 generated client-side per command.
- Server stores `(actorId, endpoint, idempotencyKey, result)` in an idempotency table.
- On a repeated key, return the stored result with `200` and a `X-Idempotent: replay` header.
- Do not retry a mutation if the client received a 500; only idempotent replays are safe.

**Commit point:** `feat(server): idempotency keys on all mutating pilot commands`

**Verify:**
- Submit the same work-item creation twice with the same key; second call returns the stored
  result, not a duplicate.
- `npm run build:api` passes.

---

## Task 4 — Re-point Today module at `/api/pilot/today`

**Why:** Today currently shows demo/bootstrap data. Re-pointing it at the real endpoint is the
first step of the four-module journey.

**Files:**
- `apps/workspace/src/components/SublimeDesk.tsx` (or whatever the current Today surface is) —
  replace demo data with a fetch to `GET /api/pilot/today`.
- `apps/workspace/src/api.ts` — add `getToday()` if it doesn't exist.

**Implementation:**
- One next action, an attention queue, in-motion work, one matched opportunity, and two metrics,
  all derived server-side.
- Loading state: show a skeleton, not a spinner.
- Empty state: "No active work yet. Create an undertaking in My Work."
- Error state: "Could not load today. Check your connection."
- Demo records must be visually labelled with a PROTOTYPE badge.

**Commit point:** `feat(workspace): re-point Today module at /api/pilot/today`

**Verify:**
- Sign in with demo credentials; Today shows real session-scoped data, not the hard-coded demo.
- Sign out; Today shows the empty state.
- `npm run build` passes.

---

## Task 5 — Re-point My Work module at undertakings + work items

**Why:** My Work currently shows a mix of demo and real data. Re-pointing it at the pilot
domain makes it a real surface.

**Files:**
- `apps/workspace/src/components/` — whichever component renders My Work (likely
  `WorkbenchModule` or a dedicated `MyWorkModule` if one exists).
- `apps/workspace/src/api.ts` — add `getUndertakings(filter)` and `getUndertakingDetail(id)`.

**Implementation:**
- Filter tabs: All / Leading / Contributing / Awaiting / Completed.
  - "Leading" = actor is the primary owner.
  - "Contributing" = actor is a secondary participant.
  - "Awaiting" = actor has an open commitment on the undertaking.
  - "Completed" = undertaking status is `completed`.
- Detail panel shows role, next checkpoint, host, outcome pathway, connected people, recent
  activity — all from the API, not from local state.
- Empty state per filter: "No [filter] undertakings yet."
- Error state: retry button, not a silent failure.

**Commit point:** `feat(workspace): re-point My Work at undertakings and work items`

**Verify:**
- Sign in; My Work shows the actor's real undertakings.
- Switch filters; list updates correctly.
- Open a detail panel; data matches the API response.
- `npm run build` passes.

---

## Task 6 — Re-point Community module at `/api/pilot/community`

**Why:** Community module now has a dedicated endpoint (Task 1). Re-point the module at it.

**Files:**
- `apps/workspace/src/components/` — whichever component renders Community (likely
  `CommonsModule` or a dedicated `CommunityModule`).
- `apps/workspace/src/api.ts` — add `getCommunity(tab)`.

**Implementation:**
- Three tabs: Opportunities / People & crews / Knowledge.
  - Each tab calls `GET /api/pilot/community?tab=…` with the appropriate value.
- Chips, status tags, and the "before you commit" caveat panel are driven by the API response.
- Each record carries its own evidence label; PROTOTYPE records are visually badged.
- Empty state per tab: "No [tab] records yet. Check back soon."
- Error state: retry button.

**Commit point:** `feat(workspace): re-point Community at /api/pilot/community`

**Verify:**
- Sign in; Community shows real session-scoped data for all three tabs.
- PROTOTYPE records are visibly labelled.
- `npm run build` passes.

---

## Task 7 — Re-point Records module at evidence + claims + provenance

**Why:** Records currently shows a mix of demo and real data. Re-pointing it at the pilot domain
makes it a real surface.

**Files:**
- `apps/workspace/src/components/RecordsModule.tsx` (or equivalent).
- `apps/workspace/src/api.ts` — add `getEvidence()` and `getClaims()`.

**Implementation:**
- Table shows records with columns: record type, maturity, assurance state, provenance.
  - Maturity and assurance are separate fields; never collapse them into a single "confidence"
    score.
- Detail panel shows provenance (who asserted, when, with what evidence).
- The "maturity vs assurance" distinction box from the HTML reference is re-implemented here.
- Empty state: "No records yet. Records appear when work produces evidence."
- Error state: retry button.

**Commit point:** `feat(workspace): re-point Records at evidence, claims, and provenance`

**Verify:**
- Sign in; Records shows the actor's real evidence and claims.
- Maturity and assurance are shown as separate columns.
- `npm run build` passes.

---

## Task 8 — Loading, empty, and error states on all four modules

**Why:** The design doc's §9.5 requires loading, empty, and error states to be first-class on
every module, not just the shell.

**Files:**
- All four module components.
- A shared `ModuleState` component if one doesn't exist.

**Implementation:**
- **Loading:** skeleton or a quiet pulse, not a spinner.
- **Empty:** one line of copy + a single action ("Create an undertaking", "Check Community", etc.).
- **Error:** one line of copy + a retry button. No silent failures.
- All three states are styled consistently across the four modules.
- Gated behind `prefers-reduced-motion` where any animation is involved.

**Commit point:** `feat(workspace): first-class loading, empty, and error states on all four modules`

**Verify:**
- Disconnect the network; each module shows its error state with a retry button.
- Sign in with a fresh account that has no data; each module shows its empty state.
- `npm run build` passes.

---

## Task 9 — Replace hand-rolled toasts with a single consistent toast system

**Why:** The design doc's §9.5 requires one consistent toast pattern so every consequential
action has the same feedback.

**Files:**
- A new `apps/workspace/src/components/ToastProvider.tsx` (or use `sonner` if already installed).
- All four module components — replace any `alert()` or hand-rolled toast calls.
- `App.tsx` — wrap the app in the toast provider.

**Implementation:**
- One toast primitive: `showToast(message, tone?: "info" | "success" | "error")`.
- Tones map to the warm monochrome system: `info` = neutral, `success` = muted green,
  `error` = muted red. No bright hero colors.
- Toasts auto-dismiss after 4s; can be dismissed early by clicking.
- Stacking: max 3 visible; older ones are queued.
- Gated behind `prefers-reduced-motion`.

**Commit point:** `feat(workspace): single consistent toast system across all modules`

**Verify:**
- Trigger a successful write; one toast appears with the correct tone.
- Trigger an error; one toast appears with the error tone.
- `npm run build` passes.

---

## Task 10 — Visual refinement pass on the four modules

**Why:** The design doc's §9.4 requires the warm monochrome editorial system. Some modules may
still carry demo-era styling (bright colors, heavy shadows, Inter).

**Files:**
- All four module components and their CSS.

**Implementation:**
- Replace any Inter with the existing warm serif/sans/mono type system.
- Replace any bright hero colors with the muted pastel set.
- Replace any heavy drop shadows with a quiet `0 1px 3px rgba(0,0,0,0.04)` on hover only.
- Replace any pill-shaped large containers with `8px` or `12px` radius.
- Replace any emoji with Phosphor icons at a consistent stroke weight.
- Cards: `1px solid #EAEAEA`, generous internal padding.
- No gradients, no glassmorphism.

**Commit point:** `style(workspace): warm monochrome editorial pass on all four modules`

**Verify:**
- Visual inspection: no Inter, no bright hero colors, no heavy shadows, no gradients, no emoji.
- `npm run build` passes.

---

## Task 11 — Command palette and inspector re-point

**Why:** The existing command palette and inspector may still point at demo/bootstrap data.
Re-pointing them at the four modules and real records makes them useful.

**Files:**
- `apps/workspace/src/components/InspectorAndPalette.tsx` (or equivalent).
- `apps/workspace/src/api.ts` — add any missing search endpoints.

**Implementation:**
- ⌘K palette: jump to any of the four modules, or open a specific record by name.
  - Search is scoped to the session actor's authorized records.
  - No client-side filter on data the actor can't see.
- Inspector: shows the selected record's details, including evidence label and provenance.
- Both are gated behind `advancedMode` if the user is in beginner mode.

**Commit point:** `feat(workspace): re-point command palette and inspector at four modules and real records`

**Verify:**
- Press ⌘K; palette shows the four modules and a few real records.
- Select a record; inspector shows its details and evidence label.
- `npm run build` passes.

---

## Task 12 — Beginner lock on Studio, Connect, and advanced Operate modules

**Why:** The design doc's §4 requires Studio, Connect, and advanced Operate modules to be
locked by default for a beginner-friendly experience.

**Files:**
- `apps/workspace/src/App.tsx` — lock the advanced modules behind `advancedMode`.
- `apps/workspace/src/components/` — add a "Locked" state to any advanced module that is
  visible in the navigation.

**Implementation:**
- `advancedMode` is a boolean in `localStorage` (the only localStorage key allowed).
- Default: `false`.
- When `false`, Studio, Connect, and any advanced Operate modules are either hidden from the
  navigation or shown with a lock icon and a "Enable in Settings" CTA.
- When `true`, they appear normally.
- The lock state is not an authorization mechanism; it is a UX affordance only.

**Commit point:** `feat(workspace): lock Studio, Connect, and advanced Operate modules by default`

**Verify:**
- Fresh browser: Studio and Connect are locked or hidden.
- Enable `advancedMode`; they appear.
- `npm run build` passes.

---

## Task 13 — B12 Postgres move (separate, later step)

**Why:** The design doc's §11 lists the B12 Postgres move as a separate, later step, not a
blocker for this release. This task is here for completeness; it is not part of the current
release.

**Files:**
- `apps/workspace/server/db.ts` — replace SQLite with Drizzle + PostgreSQL.
- `apps/workspace/server/migrations/` — new.
- `package.json` — add `drizzle-kit`, `postgres`, `@vercel/postgres` (or equivalent).

**Implementation:**
- Write the Drizzle schema for the pilot domain tables.
- Run migrations via `npm run db:migrate`.
- Re-run the two-account isolation test (Task 2) against Postgres.
- Re-run the full test suite.
- No SQLite kernel query in the hot path after this task.

**Commit point:** `feat(server): B12 Postgres/Drizzle migration for pilot domain`

**Verify:**
- `npm run db:migrate` creates the tables.
- `npm test` passes against Postgres.
- `npm run build` passes.

---

## Execution order

1. Task 1 (Community endpoint)
2. Task 2 (Tenant isolation test)
3. Task 3 (Idempotency keys)
4. Task 4 (Today re-point)
5. Task 5 (My Work re-point)
6. Task 6 (Community re-point)
7. Task 7 (Records re-point)
8. Task 8 (Loading/empty/error states)
9. Task 9 (Toast system)
10. Task 10 (Visual refinement)
11. Task 11 (Command palette re-point)
12. Task 12 (Beginner lock)
13. Task 13 (B12 Postgres move — separate release)

Tasks 1–12 are the current release. Task 13 is a separate, later step.

**Before shipping the current release, run:**
- `npm run build`
- `npm test`
- `npm run build:api`
- `npm run test:server`

All four must pass. If any fails, report the failure honestly; do not claim production readiness
until all four pass and the release gates in §11 of the design doc are checked.
