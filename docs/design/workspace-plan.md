# Workspace Plan — Environments, Shell, and Phased Build

Status date: 2026-11-27. Governing decisions: `docs/decisions/B15-workspace-environments.md` (IA and
identity), `docs/decisions/B14-preact-browser-client.md` (client), charter A5 and A8. Evidence labels
follow the repo convention: `VERIFIED`, `PROTOTYPE`, `TARGET`, `PLANNED`, `UNKNOWN`.

## 1. Decided

| Item | Decision | Source |
|---|---|---|
| Information architecture | Three environments (Operate, Studio, Connect) sit above the five B1 destinations. Operate holds the five. | B15, user direction |
| Identity | Keep Better Auth and server-side authorization. No localStorage or persona auth in production. | B15, user direction |
| Client | Preact slice is the shell target (additive, B14). Angular stays until cutover. | B14 |
| Reference | Becomes the Studio environment's first lens. `/workspace/reference` keeps working as an alias. | B15 |
| Destinations | My desk (formerly "Home"), Commons, Workbench, Network, Records. Semantics unchanged. | B1, B15 |

| Shell direction | Option B dark forest rail with light/dark theme toggle, 760px mobile breakpoint | User direction (Phase 1) |
| Commons placement | Operate (default; moving to Connect later requires a superseding ADR) | B15, Phase 1 |
| Plan scope | All proposed phases approved; Phases 2 and 6 remain gated on open ontology/key-custody decisions | User direction |

## 2. Open — needs your decision before dependent phases

1. ~~Four-axis ontology definition~~ **Resolved.** `docs/design/undertaking-state-axes.md` was ontology-reviewed (two rounds; round-2 APPROVE) and is implemented — migration `0006_work-state-axes`, server transitions, hash anchors, and regression cases are in the tree.
2. ~~Signing-key custody~~ **Resolved** — `docs/decisions/B16-signing-key-custody.md`: env-held `APT_SIGNING_KEY_PEM` (secret store in production), dev fallback file gitignored, never in the DB; issuance returns `503 signing_unconfigured` when unconfigured, verification never needs the private key.
3. **Dev personas** (optional for demos). Whether to ship a seeded set of dev accounts through Better Auth for demos. Default: yes, dev-only, never in a production build.

## 3. IA map

| Environment | Rail item | Route | Status today |
|---|---|---|---|
| Operate | My desk | `/workspace` | `VERIFIED` |
| Operate | Commons | `/workspace/commons` | `VERIFIED` |
| Operate | Workbench | `/workspace/workbench`, `/workspace/workbench/:id` | `VERIFIED` (server-backed) |
| Operate | Network | `/workspace/network/{people,institutions,capabilities}` | `VERIFIED` |
| Operate | Records | `/workspace/records/{canon,annals,roll}` | `VERIFIED` (Preact has Roll-type views; check parity) |
| Studio | Object explorer | `/workspace/studio` (alias `/workspace/reference`) | `VERIFIED` |
| Studio | Definitions, workflows, authority, evidence standards, connectors | — | `PLANNED`, shown as non-links |
| Connect | Partner portals, outbox and webhooks, evidence bundles and verifier | — | `PLANNED`, shown as non-links with the planned state |

The living atlas draws only the Operate rail and marks Studio and Connect as design previews. Their
rails are proposed here, not taken from a design file.

## 4. What the prototype zip contributes, and what it does not

The `workspace-01a2…` zip is a single-page Vite/React app with an Express server, SQLite, a 2.8k-line
engine, and a verifier. It is a reference, not a source of truth (B14).

| Area | Take | Reject or defer |
|---|---|---|
| Hashing and signing | Canonical JSON → SHA-256 for evidence fingerprints; Ed25519 claim signing; bundle verifier. Re-implement with tests in `libs/` or `src/server/`. | Plaintext private keys in SQLite (see §2.4). The prototype's `server/crypto.ts` is not imported as-is. |
| Engine | Ideas for commitment, encumbrance and collision checks. | Porting the 2.8k-line engine wholesale. Rules are rebuilt as server transitions with tests against `libs/ontology` (see §6, Phase 2). |
| Data | Shapes of scenarios and seed content. | Its SQLite database and seed as the source of truth. The repo's PostgreSQL/Drizzle schema stays canonical. |
| Persona switching | The idea of showing a record through a role's lens. | Any client-side actor switch in production. Authority comes from the session only. |
| UI | Next.js route groups (assurance, connect, desk, explore, network, studio) as a checklist of surfaces. | Next.js itself. The Preact/Angular client stays. |

## 5. Repo facts that shape the plan

- `libs/ontology` contains evidence (`MATURITY`, evidence standing), events, actions, and workflow
  modules. **The server does not import it.** Only the Angular reference component does (`VERIFIED`).
- Undertaking status is one column, `open | active | closed` (`src/server/db/schema.ts`). The
  multi-axis state in the spec is therefore not yet stored or enforced (`VERIFIED` gap).
- No SHA-256, canonical JSON, or signature code exists in `src/server`, `libs`, or `preact/src`
  (`VERIFIED`).
- The Preact client (`preact/src`) has 11 source files and 3 passing unit tests. Build passes in
  about 35s on this host (`VERIFIED`).
- `tests/preact` exists and includes shell-level and destination specs (`VERIFIED`).

## 6. Phases

Each phase ends with a gate: its tests pass, a browser check at 1440px and 390px is recorded, and a
fresh-context reviewer confirms the claims (when subagents are authorized). No phase starts until the
previous gate is met.

### Phase 0 — Decisions (this document and B15)
- Done when the ADR is accepted and the Phase 1 choices are set.
- Status: Complete for Phase 1.

### Phase 1 — Preact environment shell
- Add a 68px environment spine (Operate, Studio, Connect) with `aria-pressed` and visible focus. The
  environment follows the URL.
- Operate secondary rail = five destinations, labelled "My desk" for the home route. Its nav keeps
  the aria-label "Workspace destinations" and exactly five links.
- Studio secondary rail = object explorer (live) plus planned lenses (non-links). `/workspace/studio`
  renders the existing Reference view. `/workspace/reference` remains an alias.
- Connect page = planned state with the list of planned capabilities. No buttons that do nothing.
- Mobile (at the 760px breakpoint): environment switch becomes a segmented control above the content, and the five
  destinations become a horizontal scroll strip. No horizontal page overflow.
- Keyboard: `G`-prefixed shortcuts for destinations; `⌘/Ctrl+K` command palette lists environments
  and destinations.
- Statusbar shows environment · destination and that visibility follows the session.
- Gate: `npm run typecheck`, `npm run build:preact`, `npm run test:preact`, `npm run test:e2e:preact`
  pass. Tests added for: environment derived from URL, Studio alias, five-link count, Connect
  planned state, and the 390px no-overflow check. `AGENTS.md` and charter B1 are updated in the same
  change.
- Status: Implemented in Preact (`preact/src/shell.tsx`, `preact/src/shell.css`, `preact/src/workspace.tsx`);
  verified against the Phase 1 gate.

### Phase 2 — Undertaking core with real state (IMPLEMENTED)
- State axes live in the server schema (`0006_work-state-axes`: `undertakings.maturity`,
  `work_reports.standing` + `hash_anchor`), derived from `libs/ontology` via
  `libs/domain/src/work-state.ts`; the definition was ontology-reviewed before code (§2 item 1).
- Hash evidence with canonical JSON and SHA-256 at write time (`src/server/report-hash.ts`;
  canonical `{authorPersonId, createdAt, report, undertakingId}`, server-generated ISO-8601 UTC).
- Separation of duties enforced on the server; the member self-review denial is itself audited
  (`undertaking.review_denied_self_review`). `test:workbench-api` covers standing/maturity
  transitions, the denial path, and anchor recomputation.
- Gate: API regression suites pass; the audit trail records each transition. A distillation of
  the standalone prototype's superior kernel logic is at `docs/design/workspace-kernel-distillation.md`
  (its obligation/execution axes need their own ontology review — do not fold them in silently).

### Phase 3 — Studio publishes, Operate enforces (IMPLEMENTED, compressed)
- Executable policy lives in data and Operate enforces it: command gates with reasons
  (`workActions()` → `{ allowed, reason }`, single source in `libs/domain`), and the
  `evidence_required` guard set by a managing role (`PATCH …/evidence-required`, audited) is
  enforced server-side on report submission (409 `evidence_guard` with the refusal audited).
- Full workflow-as-data (versioned definitions, pinning, simulation) remains `PLANNED` —
  distillation item 4, needs its own decision.

### Phase 4 — Field mode (offline outbox and conflicts) (IMPLEMENTED)
- B17 accepted (`docs/decisions/B17-offline-field-sync.md`): bi-temporal capture
  (`observed_at`/`synced_at`/`device_id`, verbatim `device_summary`), batch
  `POST /api/undertakings/:id/field-sync` with per-item `synced | conflict | duplicate`,
  conflicts flagged (never merged), explicit managing-role resolution
  (`adopt_field`/`adopt_server` + required note, audited), idempotent replay, closed work
  refuses sync.
- Client offline outbox (device-local queueing) is a device concern, `PLANNED`.

### Phase 5 — Governed intelligence (IMPLEMENTED, rule-based)
- `GET /api/intelligence`: deterministic findings (disputed, contradictions, unreviewed >24h,
  closed-never-assessed) derived only from records the caller may read, every finding citing
  `undertakingId`/`reportId`, response carrying `generatedAt` + `provenanceHash`, one audited
  query event, hard cap 10. No AI runtime involved, so no ADR was required; any future model
  runtime still needs one.

### Phase 6 — Connect: evidence bundles, verifier (IMPLEMENTED), portals/outbox (`PLANNED`)
- B16 accepted (`docs/decisions/B16-signing-key-custody.md`): env-held `APT_SIGNING_KEY_PEM`,
  dev fallback file gitignored, never in the DB.
- VC 2.0 bundle export (managing role, 503 when unconfigured) and a verifier that returns three
  separate dimensions — `cryptographicIntegrity`, `issuerKnown`, `factualStanding` — plus the
  audit log is now hash-chained (`seq`/`prev_log_hash`/`entry_hash`, all inserts via
  `appendAudit`, legacy rows chained by backfill).
- Tampered bundle fails integrity (regression-tested). Partner portals and webhook outbox remain
  `PLANNED` (prototype distillation item 10).

### Phase 7 — Domain pack seed and five workflows end to end (`PLANNED`)
- Compressed pass covered the kernel capabilities (gates, evidence, chain, VC, intelligence,
  field sync) across the existing undertaking journey; the five vertical workflows seeded
  through Studio definitions remain the open build-out.

## 7. What "sublime, beyond Palantir and tron.network" must mean here

These are design targets. They are not claims we have verified. Competitor interfaces were not
reviewed in this pass (`UNKNOWN`).

- **Attribution on every record.** Who reported, who reviewed, who holds the mandate, shown together.
  Reported work is never presented as settled.
- **No invented evidence.** The inspector shows only what the server authorized. Empty is labelled
  empty, not filled with a placeholder score.
- **Evidence labels in the product.** Records state their evidence standing in plain words, mapped
  to the ontology, not to decoration.
- **No reputation score** (A8) and **no token or chain prerequisite** (A8). These are product
  constraints, not styling choices.
- **Keyboard first and quiet.** Command palette, `G` shortcuts, visible focus, reduced motion,
  WCAG AA contrast on the daylight palette.
- **Honest states.** Planned capabilities are labelled `PLANNED`. Nothing looks live when it is not.

## 8. Risks

- **Scope size.** Phases 2–7 are large. The gates are how the plan stays honest. Stop at a gate rather
  than stacking phases.
- **Two frontends.** Angular and Preact coexist until cutover (B14). Keep the Preact shell additive;
  do not change Angular routes in Phase 1.
- **Key custody.** Plaintext keys (as in the prototype) would make the verifier worthless. Decide §2.4
  before Phase 6.
- **Better Auth in production.** DB-backed registration, session behavior, recovery, and email are
  `UNKNOWN` (`AGENTS.md`). Keeping Better Auth does not verify them. Verification is a Phase 1 check.
- **Documentation drift.** `AGENTS.md` and the charter describe the five destinations. They are
  updated in the same change that ships Phase 1, not before.
- **Prototype overreach.** The zip has a 2.8k-line engine and seeded data. Adopting it wholesale would
  replace the repo's semantics. Rules are rebuilt against `libs/ontology`, with tests.

## 9. Next step

Answer §2 (shell direction, Commons placement, plan scope, key custody, dev personas). Then Phase 1 is
the next build.
