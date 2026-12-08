# APT-LABS — Current Architecture

This document describes the software that runs today and the boundaries of what has been
proven. It is not an implementation-readiness claim. Design intent lives in
`docs/design/charter.md` and `docs/ontology.md`; binding structural choices live in
`docs/decisions/`.

## Product architecture

APT-LABS is one shared productive network capable of expressing many forms of economic and
institutional activity. Its product architecture is:

1. **Shared network kernel:** stable, typed concepts for Actors, Undertakings, Commitments,
   Claims, Evidence, and Records, crossed by identity, permission, provenance, privacy, and
   explicit economic terms.
2. **Domain protocols:** versioned contracts for lifecycle, evidence, validation, and authority.
   They reuse the kernel rather than creating parallel identities or canonical stores.
3. **Focused experiences:** interfaces over the same authorized records. The primary navigation
   is task-first (B18): **Today, My work, Community, Records**.

The model is graph-shaped, not a linear workflow. One canonical store preserves source provenance
and disagreement; it does not make every claim true or every record globally visible.

## Runtime shape (VERIFIED locally)

```
apps/workspace/src/     React 19 + Vite 6 + TypeScript client
apps/workspace/server/  Express 5 API and the SQLite prototype kernel
apps/workspace/shared/  payload contracts shared by both
apps/workspace/data/    aptlabs.db — the demo database (WAL), snapshot for serverless
api/                    the Vercel function entry and its bundled server
```

- `npm run dev` runs the API (`tsx watch server/index.ts`, port 3000) and Vite (port 5173,
  proxying `/api`) together.
- `npm run build` builds the client, then bundles the Express kernel into `api/_server.mjs` for
  the Vercel function, which runs against `apps/workspace/data/demo-snapshot.db`
  (`APT_DB_PATH`).
- Persistence is `better-sqlite3` with WAL and `foreign_keys = ON`. This is a prototype store:
  B12's PostgreSQL + Better Auth + Drizzle remains the production target, and no domain contract
  may depend on the SQLite driver.

## Identity and the session boundary (B20)

- `apps/workspace/server/auth.ts` owns the door. Passwords are `scrypt` hashes
  (`scrypt$16384$8$1$salt$hash`); sessions are random tokens stored hashed, delivered as an
  `HttpOnly`, `SameSite=Lax` cookie (`apt_pilot_session`), and compared in constant time.
- Sign-in and the demo door are throttled in SQLite: eight failed attempts per identity per
  fifteen minutes.
- Every mutating request carries a per-session CSRF token in `x-csrf-token`. Writes never accept
  an actor id from the client; the session actor is the actor.
- Reads use the session actor by default. The ADR-sanctioned `?actorId=` lens renders the same
  authorized payload from another actor's visible scope; it grants no write authority.
- `POST /api/auth/demo` opens the published demo identity (`nadia@demo.aptlabs.local`,
  `PilotDemo!2026`) and returns 503 `DEMO_UNAVAILABLE` when the demo people are not seeded.
  Seven demo people share that published password; the gate says so plainly.
- Anonymous requests to protected routes receive 401 `UNAUTHENTICATED`. When a session ends
  mid-use, the client sends the reader back to the access door with that reason instead of
  leaving a surface whose every read now fails.

## The Supabase identity door (B22)

`server/identity.ts` is the second door, and the one a deployment uses:

- `verifySupabaseJwt` checks the signature, the algorithm, the expiry, the issuer,
  the audience and the subject type. HS256 uses `SUPABASE_JWT_SECRET`; RS256 and
  ES256 verify against the project's JWKS. `alg: none` is refused.
- `resolveSupabaseIdentity` opens one transaction, sets the claims as
  transaction-local configuration, and reads the person, the actor and the active
  memberships on that same connection. A revocation takes effect on the next
  request because nothing is cached. No person, no membership and no actor each
  fail by name: `PERSON_NOT_PROVISIONED`, `MEMBERSHIP_REQUIRED`,
  `ACTOR_NOT_PROVISIONED`.
- The operator flag is read from `app_metadata`, which only a service-role holder
  can write. A claim of the same name at the top level is ignored.

A request that presents `Authorization: Bearer <token>` is resolved once, before
any route runs, into the same `WorkspaceIdentity` the cookie path produces. A
broken token answers 401/403 instead of falling back to a cookie, so a broken
integration cannot hide behind a working one. Bearer requests skip CSRF: they
carry no ambient credential for a forged request to ride on.

The browser client still signs in through the SQLite door; the bearer path is
proven at the API and not yet wired to a sign-in screen.

## The kernel

`apps/workspace/server/engine.ts` exposes one dispatcher, `executeCommand`. Every governed
action goes through it: one command, one transaction, one provenance entry. The kernel enforces
idempotency keys, separation of duties, per-actor `permissions[]`, and a hash chain in which each
entry names its predecessor. Claims without evidence do not settle; obligations, assurance, and
lifecycle are separate axes rather than one status field.

## Surfaces

| Surface | Address | Reads | Writes |
| --- | --- | --- | --- |
| Today | `#/today` | `GET /api/today` | — |
| My work | `#/work` | `GET /api/bootstrap` | — |
| Dossier | `#/work/:id` | `GET /api/undertakings/:id` | `executeCommand` (gated per permission) |
| Community | `#/community` | `GET /api/bootstrap` | `publish_knowledge_record` |
| Records | `#/records` | `GET /api/bootstrap` | `connect_dispatch_webhook` (gated by `connect_dispatch`) |

Today is derived, not stored: `server/today.ts` turns the redacted bootstrap payload into
critical, attention, and context items, so the surface inherits every visibility rule the read
layer applies. A claim item names who filed it, because two accounts of one dispute can share a
title and the reader adjudicating them needs to know whose account they are reading. Each item names the action the session actor can actually take — "Adjudicate
account" only for an actor holding `adjudicate_dispute`, "Open the account" otherwise, because the
queue should not offer authority the reader does not have. The four surfaces live in `apps/workspace/src/operate/` and share one stylesheet
and one set of primitives (`ui.tsx`), which is what keeps them looking like one workspace.

The surface is in the address, so a reload restores it and a dossier can be pasted into a message:
`#/work/UND-2026-0418`. The shell reads the hash once on entry and on `hashchange`, then replaces it as
the reader moves (closing a dossier drops the id); addresses that name no surface are ignored. Entry
itself is never addressed — the door is session-bound, so a shared dossier link still meets the door
first and lands on the dossier once the session exists.

Records can leave the workspace two ways: the ledger's **Export CSV** writes exactly the filtered
rows on screen, including the payload, predecessor, and entry hashes; and a print stylesheet turns
any surface into paper — chrome and controls leave, ink stays dark in either theme, and the ledger
keeps its column map at A4 width.

**Verify chain** rechecks the entries in view: sequence numbers must be consecutive and each entry's
`prev_log_hash` must equal the entry hash of the one before it, back to genesis. The answer is a
receipt on the surface — "Chain intact · 60 entries checked · seq 0133–0192 of 192" — or the seq where
the link breaks. It proves order and continuity; payloads are stored only as hashes, so the check
cannot re-prove what an action said, and the surface says so.

The bootstrap carries the newest window of the ledger (60 entries) plus the ledger's total, and
**Older entries** reads the page before the last seq the reader holds. The section states what is
loaded ("120 of 192 entries") rather than implying the window is the canon; search and export act on
what is loaded, so the CSV is a page, not a claim of completeness. The same window is a deliberate
first-paint budget, not a visibility boundary: the ledger is network-wide and identical for every
actor, which is why paging needs no scope filter.

## API surface

- `GET /api/health` — liveness.
- `GET /api/auth/session`, `POST /api/auth/demo`, `POST /api/auth/logout` — the identity door.
- `GET /api/bootstrap` — the authorized workspace payload for the session actor (or the lens).
- `GET /api/today` — the derived decision queue.
- `GET /api/provenance?before=<seq>&limit=<n>` — one older page of the ledger, newest first, with the
  ledger total.
- `GET /api/provenance/verify?from=<seq>&to=<seq>` — recompute the predecessor links over a window (or
  the newest page when unspecified) and name the seq where the chain stops matching.
- `GET /api/undertakings/:id` — one dossier, redacted by scope.
- `POST /api/commands/execute` — `{ command, payload, idempotencyKey? }` into the kernel.
- `GET /api/network/readiness`, `GET /api/claims/:id/vc-bundle`, `POST /api/vc/verify`,
  `POST /api/studio/validate`, `POST /api/studio/simulate`, `POST /api/intelligence/query` —
  the specialist reads an operator may reach from a dossier.

When the client build exists, the server also serves it and falls back to `index.html` for
client routes.

## Tests

- `npm run test:server` — the kernel contract suite (`apps/workspace/server/verify.ts`): domain,
  sovereignty, studio, workflows A–E, crypto VC, intelligence, PPE, human flow.
- `npm test` — workspace Vitest: route-level identity contracts over real HTTP against a
  throwaway SQLite file (anonymous refusal, CSRF, throttle, wrong password, lens scope) plus
  unit suites.
- `npm run test:e2e` — Playwright: the landing door, the demo sign-in, Today, My work into a
  dossier, Community's governed publish, Records' ledger filter, dispatching a queued outbox
  event into a ledger entry, and opening a claim's dossier from Records and returning to the
  Claims lens. It boots its own server against a per-run temporary database, so a run cannot
  inherit the previous run's writes.

## Boundaries (not verified)

- SQLite is a prototype store; multi-tenant isolation, production identity, recovery, email
  delivery, backups, and production operations are not implemented. B12 remains the target.
- `GET /api/bootstrap` seeds empty reference data on read. That is known debt: a read should not
  write.
- The demo password is published on purpose. It is a demonstration identity, never an authority.
- The legacy Angular tree at the repository root is not the running client. Inspect package
  scripts and `apps/workspace/src/App.tsx` before treating any older path as active.
