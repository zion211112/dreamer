# B20 — Session identity for the single demo workspace

- Status: Accepted for the demo build
- Date: 2026-12-02
- Supersedes: nothing. Complements B12 (PostgreSQL/Better Auth target).

## Context

The kernel enforced visibility from an `actorId` supplied by the browser. That demonstrates a policy
model but is not authentication: any caller could act as any seeded actor. The workspace also carries
a large, working demo surface that must not be replaced by a second application.

## Decision

1. Add a small identity layer beside the kernel (`server/pilot/`) using the verified SQLite runtime:
   scrypt password hashes, opaque session tokens stored hashed, HttpOnly SameSite=Lax cookies,
   per-session CSRF tokens, same-origin checks and SQLite-backed login rate limiting.
2. Link each demo account to the kernel actor it already appears as (`pilot_persons.kernel_actor_id`),
   so the signed-in person and the workspace persona are the same identity.
3. Bind reads to the session actor. Accept an explicit `actorId` only as a read-only “view as” lens,
   which is part of the sovereignty demonstration.
4. Bind every governed write to the session actor. `actorId` in a request body is ignored.
5. Keep one client: the existing `src/App.tsx`. Its entry gate performs the sign-in. No second UI,
   route or shell is introduced.
6. Keep the operational domain layer (organisations, memberships, invitations, commitments, work,
   evidence, append-only events) server-side and tested; surface it in the workspace incrementally.

## Consequences

- The demo now requires a session; anonymous API reads return 401.
- Demo accounts share a published password, acceptable only for synthetic records.
- PostgreSQL/Drizzle and Better Auth remain the production target (B12). Moving requires replacing
  the session store and password handling, not the domain rules.
- Read-lens impersonation is intentional and must not be mistaken for write authority.
