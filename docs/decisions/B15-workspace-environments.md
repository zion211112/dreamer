# B15 — Workspace Environments Above the Five Destinations

| Field | Value |
|---|---|
| Decision ID | B15 |
| Date | 2026-11-27 |
| Status | Accepted. Phase 1 Preact shell implemented (`VERIFIED` on Preact routes); Angular unchanged until cutover; Phases 2–7 gated by `docs/design/workspace-plan.md`. |
| Scope | Workspace navigation layer and identity posture only |
| Decision | Add three operating environments — **Operate**, **Studio**, **Connect** — above the five primary destinations. Keep the five destinations (My desk, Commons, Workbench, Network, Records) and their semantics unchanged inside Operate. Keep Better Auth and server-side authorization as the only identity and authority path. |
| Authority | Explicit user direction in the 2026-11-27 workspace shell conversation: "sit an information architecture above the five destinations", "keep Better Auth", "produce a whole plan". |
| Supersedes | B1 "primary destinations" structure, in part: the five destinations stay, but Reference is no longer a footer/command-palette-only item and becomes the Studio environment. B14 point 5 is amended in the same way. |
| Related | B1, B10, B12, B13, B14; charter A5 (access is not evidence quality), A8 (no universal reputation score; no blockchain prerequisite); `docs/decisions/B14-preact-browser-client.md`; `docs/design/workspace-plan.md`; `aptlabs-living-atlas.html` (Operate rail reference). |

## Context

The Preact client (B14) shows five destinations and Reference as a footer link. The living atlas
(`aptlabs-living-atlas.html`) shows a primary spine with three environments, and an Operate rail
holding the five destinations. The atlas draws only the Operate rail. Studio and Connect are named
in the spine, but their rails and screens are not designed. The atlas marks them as design previews.

The current repo has no Studio or Connect navigation. `AGENTS.md` says Studio must not get a
`/workspace/studio` route or nav item. That rule is superseded by this ADR once Phase 1 ships.
Reference material (`/workspace/reference`) already exists and is the seed of Studio.

## Decision details

1. **Environments are navigation contexts, not applications.** Operate, Studio, and Connect read and
   write the same server-authorized records. They do not get separate data stores, roles, identities,
   or permission systems. The environment shown never grants authority.
2. **Operate** is the default environment (`/workspace`). Its secondary rail holds the five B1
   destinations: **My desk** (`/workspace`, formerly labelled Home), Commons, Workbench, Network,
   and Records. Their routes and semantics do not change.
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

- Phase 1 changes the Preact shell only. Angular is untouched until cutover.
- `AGENTS.md` (line on Reference and `/workspace/studio`) and `docs/design/charter.md` B1 must be
  updated in the same change that ships Studio, not before. Until then they stay as they are.
- The Operate rail label "Home" becomes "My desk". The URL `/workspace` does not change.
- Existing Preact tests assert five links in `Workspace destinations` and a Reference heading at
  `/workspace/reference`. Both must keep passing. The rail count stays at five within Operate.
- Option A (ledger, light) and Option B (forest, dark) in `docs/design/workspace-shell/` are both
  compatible with this IA. The choice between them is still open.

## Acceptance and verification gate

- `npm run typecheck`, `npm run build:preact`, `npm run test:preact`, and `npm run test:e2e:preact`
  pass after Phase 1.
- Keyboard-only navigation reaches every environment and destination. Focus is visible.
- At 1440px and 390px there is no horizontal overflow. The environment switch and the five
  destinations remain reachable at 390px.
- Cross-organization denials are unchanged on the server (existing `test:workbench-api` and
  `test:studio-api` suites).
- A fresh-context reviewer, when subagents are authorized, confirms the claims above.

## Evidence boundary

- `VERIFIED`: B1 names five primary destinations; Phase 1 in the Preact shell (`preact/src/shell.tsx`,
  `preact/src/shell.css`, `preact/src/workspace.tsx`) implements the three operating environments
  (Operate, Studio, Connect), `/workspace/studio` with `/workspace/reference` alias, `My desk` label
  in Operate's five-link `Workspace destinations` rail, Connect's `PLANNED` capabilities preview,
  light/dark theme toggle, `G`-prefixed shortcuts, `⌘/Ctrl+K` command palette, and 390px mobile
  layout without horizontal overflow.
- `VERIFIED`: `AGENTS.md` and `docs/design/charter.md` B1/B3 are updated alongside Phase 1.
- `PLANNED`: Studio lenses beyond Object explorer (definitions, workflows, authority, evidence
  standards, connectors) and Connect capabilities (partner portals, outbox/webhooks, evidence bundles,
  verifier).
- `UNKNOWN`: Whether Commons should live in Operate or Connect long term (remains under Operate by
  default unless changed by a superseding ADR).
