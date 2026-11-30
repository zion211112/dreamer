# B15 — Workspace Environments Above the Five Destinations

| Field | Value |
|---|---|
| Decision ID | B15 |
| Date | 2026-11-27 |
| Status | Navigation presentation superseded by B18 for the selected end-to-end workspace; the Preact/Studio/Connect historical implementation and evidence remain as built. Any future environment presentation must serve B18's task-first entry. |
| Scope | Workspace navigation layer and identity posture only |
| Decision | B15's historical shell added three operating environments — **Operate**, **Studio**, **Connect** — above five destinations. B18 now supersedes that equal-weight five-destination primary presentation with Today, My work, Community, and Records. B15's domain/environment ideas and Studio/Connect implementation evidence are not deleted, but must remain secondary/contextual until they support a complete task-first journey. Keep Better Auth and server-side authorization as the only identity and authority path. |
| Authority | Explicit user direction in the 2026-11-27 workspace shell conversation: "sit an information architecture above the five destinations", "keep Better Auth", "produce a whole plan". |
| Supersedes | B1 "primary destinations" structure in part; B14 point 5 was amended by B15 and is now narrowed by B18. B18 supersedes B15 only as to the visible primary navigation presentation. |
| Related | B1, B10, B12, B13, B14; charter A5 (access is not evidence quality), A8 (no universal reputation score; no blockchain prerequisite); `docs/decisions/B14-preact-browser-client.md`; `docs/design/workspace-plan.md`; `aptlabs-living-atlas.html` (Operate rail reference). |

## Context

At the time B15 was recorded, the Preact client (B14) showed five destinations and Reference as a footer link. The living atlas (`aptlabs-living-atlas.html`) showed three environments and an Operate rail. The atlas drew only the Operate rail. Studio and Connect were design previews. B18 later selected a task-first primary journey; this history is retained as evidence of the earlier direction, not the current primary navigation.

At the time B15 was recorded, the current repo had no Studio or Connect navigation. The B15 Preact
slice later implemented those environment previews. The current runnable workspace has since changed
to `apps/workspace/` and does not currently ship the `/workspace/studio` route. B18 governs the
selected task-first navigation; Studio remains a typed record capability, not a primary destination.

## Decision details

1. **Environments are navigation contexts, not applications.** Operate, Studio, and Connect read and
   write the same server-authorized records. They do not get separate data stores, roles, identities,
   or permission systems. The environment shown never grants authority.
2. **Historical Operate presentation:** Operate was the default environment (`/workspace`) with a secondary rail for five B1 destinations: **My desk** (`/workspace`), Commons, Workbench, Network, and Records. B18 supersedes this equal-weight rail for the task-first implementation; those capabilities remain contextual.
3. **Studio** is the typed record and definition environment. Phase 1 hosts the existing Reference
   explorer at `/workspace/studio`. `/workspace/reference` remains a working alias until cutover.
   Studio lenses (definitions, workflows, authority, evidence standards, connectors) are listed as
   `PLANNED` and are not links until built.
4. **Connect** is the outward exchange environment: partner portals, outbox and webhooks, evidence
   bundles and verification. Nothing in Connect is built. Its rail items show `PLANNED` states with
   no dead controls.
5. **Commons placement is an open point, not decided here.** The atlas places Commons under Operate.
   It could later move to Connect if it proves to be public-facing discovery. Moving it requires a
   superseding ADR.
6. **Identity: keep Better Auth.** Sessions, sign-up, sign-in, and sign-out remain the Better Auth
   path on the existing Express server. No second identity service, no client-side persona switcher
   in production builds, and no localStorage fallback. Seeded personas, if any, are dev-only accounts
   created through Better Auth.
7. **Scope boundary.** This ADR changes navigation and naming only. It does not add an AI runtime,
   offline sync, a graph backend, a workflow engine, or a new database. Those remain gated by their
   own ADRs (B14 point 7).

## Consequences

- The historical B15 Phase 1 changed the Preact shell only. It did not establish full session/workflow parity or replace the current runnable workspace.
- B18 updates the current navigation target and `AGENTS.md`/charter language. The historical Preact paths remain evidence only until separately verified and migrated.
- The earlier Preact slice labelled the Operate rail's "Home" as "My desk" and retained `/workspace`.
- Existing Preact tests document that historical slice (five `Workspace destinations` links and a
  Reference heading). If that client is used again, tests must be deliberately migrated to the B18
  task-first contract rather than treated as a reason to preserve five primary doors.
- Option A (ledger, light) and Option B (forest, dark) in `docs/design/workspace-shell/` are both
  compatible with this IA. The choice between them is still open.

## Acceptance and verification gate

- These were the historical B15 Phase 1 gates, not acceptance evidence for B18 or the current runtime.
- Any future Preact/environment continuation must be measured against B18 task routes, authenticated behavior, current security boundaries, and responsive/accessibility requirements.

## Evidence boundary

- `VERIFIED` (historical B15 slice): the Preact shell implemented three environments
  (Operate, Studio, Connect), `/workspace/studio` with `/workspace/reference` alias, the five-link
  Operate rail, Connect's `PLANNED` capabilities preview, theme toggle, keyboard shortcuts, command
  palette, and 390px layout. This evidence describes that code, not the B18 primary navigation or a
  complete end-to-end authenticated workflow.
- `VERIFIED`: `AGENTS.md` and `docs/design/charter.md` B1/B3 are updated alongside Phase 1.
- `PLANNED`: Studio lenses beyond Object explorer (definitions, workflows, authority, evidence
  standards, connectors) and Connect capabilities (partner portals, outbox/webhooks, evidence bundles,
  verifier).
- `SUPERSEDED`: Equal-weight five-destination Operate rail as the primary presentation (B18).
- `UNKNOWN`: Which secondary/contextual environment surfaces should remain or be rebuilt to serve
  B18's complete task-first user journey.
