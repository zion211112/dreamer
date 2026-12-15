# APT-LABS — First Pilot Release Dossier

Date: 2026-12-15
Branch: `release/first-pilot-completion` (from `feat/aptlabs-first-pilot-proof` at `81793c3`)
Decision: **A. PILOT-READY** — first-pilot release candidate with the limitations listed below.
It is not a production-ready system.

## 1. Release ledger

| Task | Files | Expected behaviour | Evidence | Status | Commit |
|---|---|---|---|---|---|
| Mount Operating Pack HTTP routes | `server/index.ts`, `server/packs.ts` | Pack list/export/verify/install reachable under `/api`; 401 without session, 403 without live mandate, 200 with mandate | `routes.test.ts` (3 new pack tests), unit suite 141/141 | Done | `1080b28` |
| Fix pack mandate resolution | `server/packs.ts` | Mandate check resolves the signed-in person, not the kernel actor; HTTP install passes `personId` | Same pack route tests; `packs.test.ts` 12/12 | Done | `1080b28` |
| Unify Connect read transport | `src/api.ts`, `src/operate/connect/shared.ts` | All 9 Connect views use `apiFetch`: bearer, CSRF, 401 session-expired event, abort/timeout | Typecheck + `build` + Connect browser tests | Done | `1080b28` |
| Cookie identity for mounted routers | `server/index.ts` | Cookie sessions attach to `res.locals.identity`; `/api/auth/*` excluded so session shape stays correct | `routes.test.ts` 22/22 | Done | `1080b28`, `fabd841` |
| Guard organisation export | `server/index.ts` | Export requires session + live mandate in that organisation; verifier stays public | 2 new route tests | Done | final slice |
| Guard credential list | `server/index.ts` | Per-person credential list requires session and self-or-operator | 1 new route test | Done | final slice |
| Lazy-load Cytoscape | `src/operate/cytoscape-config.ts`, `src/operate/Network.tsx` | Graph loads on demand; cancelled mounts never destroy a live graph | `build` splits 451 kB chunk; Network E2E passes | Done | `fabd841` |
| Real root typecheck gate | `tsconfig.json` | `npx tsc --noEmit` checks the runnable workspace | gate exit 0 | Done | `fabd841` |
| Browser proof extension | `tests/workspace.spec.ts` | Network graph, Studio validate/assay, Connect events/protocol journeys pass | Playwright 19/19 | Done | `fabd841` |
| Export test script | `package.json` | `npm run test:export` runs export, packs, credentials suites | 30/30 | Done | `1080b28` |
| Command-to-surface matrix | this dossier | 34 kernel commands listed with UI and test evidence | token scan of `engine.ts`, `src`, tests | Done | — |
| Production hosting, backups, monitoring | — | Not built in this release | — | Open | — |

Changed files since `81793c3`: `apps/workspace/server/index.ts`, `apps/workspace/server/packs.ts`, `apps/workspace/server/routes.test.ts`, `apps/workspace/src/api.ts`, `apps/workspace/src/operate/Network.tsx`, `apps/workspace/src/operate/cytoscape-config.ts`, `apps/workspace/src/operate/connect/shared.ts`, `tests/workspace.spec.ts`, `package.json`, `tsconfig.json`, this dossier.

## 2. Release gates (run sequentially from repository root)

| Gate | Command | Exit | Result |
|---|---|---|---|
| 1 | `npm run build` | 0 | Vite build + API function bundle. Chunks: `index-*.js` 548.65 kB (gzip 157.63), `cytoscape.esm-*.js` 451.17 kB (gzip 144.51), CSS 241.46 kB (gzip 37.86). Warns one chunk > 500 kB. |
| 2 | `npm run build:api` | 0 | `tsc --noEmit` in `apps/workspace` clean |
| 3 | `npx tsc --noEmit` | 0 | Root config now checks `apps/workspace/{src,server,shared}` |
| 4 | `npm test` | 0 | 13 files, 138 tests at gate run; 141 after adding 3 guard tests (focused rerun passed) |
| 5 | `npm run test:server` | 0 | Kernel contract suite passed (prototype SQLite) |
| 6 | `npm run test:export` | 0 | 3 files, 30 tests passed |
| 7 | `npm run test:e2e` | 0 | 19 tests passed (1.4 min), own ports 3100/5199, throwaway DB |
| Extra | `npm run demo:golden-path` | 0 | 21/21 steps passed |

Notes: E2E ran after commit `fabd841`; the final export/credential guards were verified by `build:api` and focused route/export/credential tests (40/40) because no browser surface calls those two routes. Unit count at final state: 141.

## 3. Browser and journey evidence

Playwright (`tests/workspace.spec.ts`, 19 tests) proves in Chromium:
- Landing door → operator sign-in → Today; four task surfaces visible.
- Connect: Integrations registry, Catalog, Connections create, Tools run, Data lineage, Events, API keys, Protocol.
- My work dossier, hash-address reload, keyboard tab navigation, command palette, account panel, phone navigator at 390 px, publish form inside phone column.
- Community lesson publish; Records ledger filter, verify chain, CSV export, claim dossier; outbox dispatch appends ledger proof.
- Session cleared mid-write returns to sign-in door.
- Network graph opens from navigator and Cytoscape canvases mount.
- Studio opens, lists definitions, renders the stage canvas, validates a workflow (`VALID`), and runs an assay with step results.

Golden path (`scripts/golden-path.ts`) proves: two people/two organisations, undertaking pinned to workflow, agent identity with narrower delegation, refusals `TOOL_NOT_PERMITTED`, `RESOURCE_OUT_OF_SCOPE`, `APPROVAL_REQUIRED`, `AGENT_REVOKED`, `WORK_NOT_FOUND`, `SELF_APPROVAL_DENIED`, verified claim, W3C VC 2.0 credential verify/revoke, organisation export leak=false/verdict=partial, fresh import with 9 relationships, prohibited actions refused.

Screenshots: not stored in the repository. Browser evidence is the Playwright suite above; capture fresh screenshots from a running instance if a visual dossier is required.

## 4. Security and permission evidence

- Cookie door: HttpOnly SameSite=Lax session cookie, per-session CSRF on mutating methods, scrypt password hashes, login throttle (existing tests).
- Bearer door: Supabase JWT verification in `identity.ts`; tested against PostgreSQL by `test:identity` / `test:rls` (not run here; Docker Stack not started).
- All `/api/connect/*` routes require identity; connection creation requires a mandate for institutional owners.
- Operating Pack routes now require session and a live mandate (`x-packs-mandate`); 401/403/200 tested.
- Organisation export download requires session + live mandate in that organisation; verify endpoint stays public; import requires session via CSRF gate.
- Per-person credential list requires session and self-or-operator; credential verification stays public.
- Agent authority is the intersection of mandate, delegation, agent allowlist and tool class; human approval required for consequential writes (agentIdentity tests + golden path).
- Known prototype boundary: the SQLite cookie door is prototype identity, not production tenant isolation. A Supabase bearer resolves a PostgreSQL actor that the SQLite kernel does not hold (`ACTOR_NOT_FOUND`) until the kernel moves to PostgreSQL.

## 5. Command-to-surface matrix

Method: 34 `case` labels extracted from the `executeCommand` switch (`apps/workspace/server/engine.ts` lines ~1590–2910). "UI files" = number of files in `apps/workspace/src` mentioning the literal command name; "test refs" = test files plus golden path mentioning it (0 does not mean untested logic, only no literal reference).

| Command | UI files | Test refs | Note |
|---|---|---|---|
| add_wallet_funds | 0 | 0 | mandate-gated; backend only |
| adjudicate_dispute | 1 | 1 | Records/dossier |
| authorise_and_constitute_undertaking | 0 | 1 | golden path / tests |
| bind_commitment | 0 | 1 | backend only |
| challenge_claim | 1 | 1 | Records |
| claim_work_opportunity | 2 | 1 | My work/Community |
| connect_dispatch_webhook | 1 | 0 | outbox dispatch |
| create_personal_undertaking | 1 | 0 | My work |
| declare_baseline | 1 | 0 | dossier |
| form_production_cell | 0 | 0 | backend only |
| invest_in_asset | 0 | 0 | mandate-gated; backend only |
| issue_capital_packet | 0 | 0 | mandate-gated; backend only |
| join_asset_collaborator | 0 | 0 | backend only |
| link_erp_reference | 0 | 0 | backend only |
| log_field_activity | 2 | 2 | Network/dossier |
| migrate_undertaking_workflow | 0 | 0 | backend only |
| post_commons_idea | 0 | 0 | backend only |
| publish_knowledge_record | 4 | 1 | Community/Network |
| push_asset_commit | 0 | 0 | backend only |
| record_value_entry | 0 | 0 | backend only |
| resolve_encumbrance_collision | 0 | 0 | backend only |
| resolve_sync_conflict | 1 | 0 | data/sync surface |
| settle_wallet_movement | 0 | 0 | mandate-gated; backend only |
| spawn_multiplier_signal | 0 | 0 | backend only |
| studio_publish_workflow | 1 | 0 | Studio |
| studio_save_draft | 1 | 0 | Studio |
| studio_save_extension | 0 | 0 | no UI yet |
| submit_completion_claim | 1 | 1 | dossier |
| submit_contradictory_claim | 1 | 0 | Records |
| submit_intention | 1 | 1 | Network |
| submit_offer | 2 | 0 | Network |
| sync_field_batch | 0 | 0 | backend only |
| verify_claim | 4 | 1 | Records/dossier |
| vote_commons_idea | 0 | 0 | backend only |

## 6. Database and migrations

- Prototype runtime: SQLite at `APT_DB_PATH` (default under `data/`), additive `init*Schema` functions on boot.
- PostgreSQL target: Drizzle schema/migrations and kernel `schema.sql` exist; RLS/identity integration tests need local Docker stack (`npm run db:test:up`).
- E2E and route tests use throwaway temp databases; the developer database was not used.
- No destructive migration was added. New route tests changed no schema.

## 7. Known gaps and blockers

1. Production hosting, monitoring, backup/restore rehearsal, and disaster recovery are not configured or rehearsed.
2. Browser still uses the SQLite cookie door; the Supabase bearer path is API-only and resolves a PostgreSQL actor the SQLite kernel cannot serve end to end.
3. 16 kernel commands have no browser affordance (see matrix), including wallet/value, asset cell, ERP reference and `studio_save_extension`.
4. Operating Pack HTTP routes are mounted and tested for list/mandate; no Studio UI yet for installing/exporting packs.
5. Connect event delivery is prototype dispatch to configured endpoints; no real external acknowledgements, retry worker or dead-letter queue are claimed. No live WhatsApp/KTDA/government connections are claimed.
6. Network permission filtering is enforced by the session-scoped bootstrap, but no dedicated cross-tenant graph leak test exists.
7. Studio validate/assay/publish work; a visual edit-and-save browser test is not yet automated.
8. Main JS chunk is 548 kB (gzip 158 kB); further route-level code splitting is not done.
9. Root `tsconfig.json` no longer describes the legacy Angular tree; that legacy tree is not part of the runnable build.
10. Integration tests requiring PostgreSQL/Supabase Docker were not run in this pass.

## 8. Deployment and rollback

Deploy (pilot):
1. Set environment: `PORT`, `HOST=127.0.0.1` (reverse proxy in front), `APT_DB_PATH` on persistent storage, and for bearer identity `SUPABASE_URL`, `SUPABASE_ANON_KEY`, service credentials used by `identity.ts`.
2. `npm ci` then `npm run build`.
3. Start from `apps/workspace`: `npm run start` (serves API and built client from `dist/`).
4. Back up the SQLite file (`npm run backup`) before upgrades; WAL keeps the file consistent on hard stop.
5. Verify: `GET /api/auth/config`, sign in at the door, run Today/My work/Records/Connect/Network/Studio smoke.

Rollback:
- Application: `git revert` the release commits or check out `81793c3` and rebuild; no schema change needs reversal.
- Data: restore the pre-upgrade SQLite backup; stop the API first so WAL is checkpointed.

## 9. Pilot limitations

Use the pilot for a small, named group on a trusted host with operator supervision. Treat SQLite cookie identity as prototype access control. Do not store real secrets in connection records; confirm external provider arrangements before enabling connector checks. Export bundles are organisation-scoped and honestly mark partial provenance, not a genesis-to-tip chain.
