# APT-LABS — Undertaking State: The Four Axes

**Status:** Specification, revised after ontology review round 1 (REVISE → revisions applied; awaiting round-2 confirmation). Gates `docs/design/workspace-plan.md` §2 (first open item) and the Phase 2 migration.
**Grounding:** every axis value is taken from code that already exists — `libs/ontology/src/evidence.ts`
(`MATURITY`, `EVIDENCE_STANDING`, `AptEvidence.accessLayer`), charter A5
(`docs/design/charter.md`), `libs/domain/src/undertaking-policy.ts`, and the current schema
(`src/server/db/schema.ts`). No new doctrine is introduced here; the only new claim is the
*assembly*: which axes a work record carries, where each is stored, and who may move it.

**Evidence labels used below:** `VERIFIED` = already true in the tree today.
`PLANNED` = proposed by this document, not yet implemented.

---

## 1. Provenance of the four axes

The workspace plan says "four-axis state" without a definition (`workspace-plan.md` §2.1, `UNKNOWN`).
This document resolves it from four independent dimensions that the repo already asserts, plus the
one distinction charter A5 forces to be kept separate:

| # | Axis | Values | Source (existing code) |
|---|------|--------|------------------------|
| 1 | **Lifecycle** | `open`, `active`, `closed` | `undertakings.status` check constraint; `UndertakingStatus`, `statusAfterAcceptance`, `statusAfterClose` in `libs/domain/src/undertaking-policy.ts` — `VERIFIED` |
| 2 | **Maturity** | `planned`, `prototype`, `operational`, `retired` | `MATURITY` in `libs/ontology/src/evidence.ts` — `VERIFIED` as vocabulary, unapplied to undertakings |
| 3 | **Evidence standing** | `unassessed`, `reported`, `supported`, `verified`, `disputed`, `rejected`, `expired` | `EVIDENCE_STANDING` in `libs/ontology/src/evidence.ts`; transition table in `docs/design/evidence-state-transition-spec.md` — `VERIFIED` as vocabulary |
| 4 | **Access classification** | `public`, `participant`, `restricted` | `AptEvidence.accessLayer` in `libs/ontology/src/evidence.ts`; charter A5 — `VERIFIED` as vocabulary |

**The orthogonality claim (the reason these are four axes and not four fields):**
Charter A5 states access classification is *not* evidence quality. By the same reasoning the four
axes answer four different questions and none can be derived from another:

- Lifecycle answers *where is this work in its flow?* (scope published / in delivery / concluded)
- Maturity answers *how real is the delivered work?* (planned / prototype / operational / retired)
- Standing answers *how well is the claim that work was done supported?* (per evidence claim)
- Access answers *who may see this record?* — and is never a proxy for any of the above.

Consequences already visible in the tree today (`VERIFIED`): a `closed` undertaking with a
`disputed` report is still readable (closed stops new writes, history stays readable);
participant reflections are invisible to ordinary members through Records, Studio query, and
Studio graph while the undertaking itself stays `active` (assertions locked in
`scripts/test-workbench-api.mjs:227-241`).

When an undertaking *renders* more than one report standing, the projection must be defined
explicitly at build time — the evidence spec makes `disputed`/`rejected`/`expired` non-comparable
outcomes, so "worst standing" is not a defined ordering. Whatever projection is chosen, standings
are rendered as named states, never averaged or scored (charter A8).

---

## 2. Where each axis lives

Phase 2 changes only the workbench tables on the existing Drizzle/PostgreSQL stack (B12/B14
compliant; no new infrastructure).

| Axis | Storage | Initial value | Movement | Notes |
|------|---------|---------------|----------|-------|
| Lifecycle | `undertakings.status` (exists) | `open` | Existing server transitions (acceptance → `active`, manual close → `closed`, one-way) — `VERIFIED`, unchanged by Phase 2 | — |
| Maturity | **`undertakings.maturity`** (new column, `PLANNED`) | `planned` | Server-set, never client-supplied: see §4.2 | Check constraint like the existing `status` check |
| Standing | **`work_reports.standing`** (new column, `PLANNED`) | `reported` | Deterministic from the appended review event: see §4.3 | Standing attaches to each evidence claim (the report), **not** to the undertaking |
| Access | Not stored in Phase 2 (`PLANNED` deferral) | — | Derived from record type and membership, exactly as today: undertakings/records = participant-or-better via existing authorization; participant reflections = participants only | §6, open point Q2 |

**Why standing is per-report:** `EVIDENCE_STANDING` qualifies a claim, and a work report is the
claim ("I did this work"). An undertaking with three reports could simultaneously hold
`supported`, `reported`, and `disputed` claims; collapsing them into one undertaking-level value
would destroy exactly the distinction the ontology asserts (`Claim ≠ Evidence ≠ Assessment`).
The undertaking *renders* its worst open standing but does not *store* it.

**Why access is not stored in Phase 2:** every access rule in the tree today is derivable from
record type + membership (`VERIFIED` by the API isolation suites). Adding a column now would
duplicate an authorization fact into a mutable field that could drift from the server's checks.
Revisit only when a genuinely per-record access override is needed (Phase 3+).

---

## 3. Initial states and backfill

Migration `0006_work-state-axes` (drizzle-kit journal numbering; single migration, strict mode,
with the legacy backfill appended to the generated SQL):

1. `ALTER TABLE undertakings ADD COLUMN maturity varchar(24) NOT NULL DEFAULT 'planned'`
   + check `undertakings_maturity_check in ('planned','prototype','operational','retired')`.
2. `ALTER TABLE work_reports ADD COLUMN standing varchar(24) NOT NULL DEFAULT 'reported'`
   + check `work_reports_standing_check in ('unassessed','reported','supported','verified','disputed','rejected','expired')`.
3. `ALTER TABLE work_reports ADD COLUMN hash_anchor text NULL` (nullable; only new and rewritten
   reports are hashed — `PLANNED`, see §5).
4. Backfill (per review round 1, Q4 ruling):
   - legacy `undertakings` with `status = 'open'` → maturity `planned` (still a plan);
   - legacy `undertakings` with `status = 'active'` or `'closed'` → maturity `prototype`
     (work became real — offer acceptance is a recorded lifecycle event that `status = 'active'`
     already certifies, see `statusAfterAcceptance` — but was never assessed). This replays a
     recorded event; it asserts no assessment.
   - no legacy row reaches `operational` or `retired`: `operational` requires a `supported`
     standing no legacy row has been assessed into, and `retired` means superseded
     (no legacy row has a supersession record).
   - legacy `work_reports.standing` → `reported` (a legacy report is a recorded attestation;
     per the evidence spec §2, records entering from elsewhere start at `reported`).
   - **No backfill may invent history**: no assessment or supersession facts are created for
     legacy rows (`VERIFIED` constraint: backfilling facts without evidence records would violate
     charter A5's "no invented evidence").

---

## 4. Transitions and authorization

### 4.1 General rules (`VERIFIED` in policy, extended `PLANNED`)

- Every transition writes an append-only `audit_events` row (`VERIFIED` — the audit trail already
  records each transition; Phase 2 adds `subjectType` values for the axis moves, not a new table).
- Actions are derived, never stored (`workActions()` remains the single authority answer).
- A `closed` undertaking accepts no new interest, offer, report, or review (`TARGET` at the time
  of writing: reports were already guarded, but the review route gained its explicit closed guard
  only during Phase 2 implementation, together with the `canReviewReport` status term and a
  post-close regression case — the spec's earlier `VERIFIED` label for this line was inaccurate).

### 4.2 Undertaking maturity (server-set, event-driven)

| From → To | Trigger (existing event) | Authorized actor | Rationale |
|-----------|--------------------------|------------------|-----------|
| `planned` → `prototype` | First participant accepts an offer (work becomes real but unverified) | Server, on the existing acceptance transition | A scope with someone accountable on both ends is more than a plan |
| `prototype` → `operational` | A report on the undertaking reaches standing `supported` (review accepted) | Server, on the existing review transition | Operational = the work demonstrably functions; support comes from the accepted review, per `evidence-state-transition-spec.md` §3.1 `reported → supported` |
| Any → same | No other transitions | — | Direct `planned → operational` is forbidden (skips assessment), mirroring `unassessed → verified` in the evidence spec |

**No maturity transition fires on close.** Close is *conclusion*, not supersession: a well-reviewed
concluded undertaking's work remains real and `operational` with its supported standing intact.
`retired` means *superseded* in every source (`evidence.ts` labels, evidence spec §3.3 "Superseded",
§5.2 corrective-event lineage) and becomes reachable only via an explicit supersession decision
with its own audit event — `PLANNED` for Phase 3+, mirroring the evidence spec's corrective-event
pattern. Review round 1 rejected the earlier draft's close-triggered retirement: it would have
demoted every successfully closed undertaking (asserting reality the record does not support) and
made maturity derivable from lifecycle + standing, contradicting §1's orthogonality claim.

Maturity never moves backward in Phase 2. Disputes surface through standing, not by demoting
maturity — an `operational` undertaking with a `disputed` report shows both, without silently
overwriting either (the evidence spec's §4.3 visibility rule).

### 4.3 Report standing (deterministic from the review event)

| From → To | Trigger | Actor | Notes |
|-----------|---------|-------|-------|
| (create) → `reported` | Participant posts a work report | Server | Attestation recorded, not yet supported |
| `reported` → `supported` | Review decision `accepted` | Managing role, **never the report's author** | Existing `canReviewReport` guard (`VERIFIED`) |
| `reported` → `disputed` | Review decision `disputed` | Managing role, never the author | The report and its review both remain visible |
| `reported` → `reported` | Review decision `needs_revision` | Managing role, never the author | Standing unchanged; the review is the record of what must change |
| `supported` → anything further (verified / disputed / expired / re-opened) | — | — | **Out of Phase 2 scope**: requires the dispute-resolution and expiry machinery of the evidence spec (§3.1 rows beyond first review) and, for `verified`, the formal-verification criteria. `PLANNED` for Phase 3+ |

Two scoping notes (review round 1):

- **Participant-initiated dispute is deferred.** The evidence spec's §4.1 lets *any authenticated*
  actor raise a dispute; Phase 2 narrows dispute initiation to the managing-role review decision
  only. This is a legitimate protocol-level specialization (ontology §5 permits protocols to
  define initiating actors), stated here so the evidence spec is not seen as silently violated.
  Broadening dispute initiation is its own decision (Phase 3+).
- **`unassessed` is intentionally unreachable in Phase 2.** Report creation writes standing
  `reported` directly, collapsing the evidence spec's §3.1 row 1 (`unassessed → reported`) with
  the initial-recording step. The column check still admits the full seven-value union (exact
  ontology vocabulary, avoids a widening migration later); the *reachable* set
  `{reported, supported, disputed}` is enforced by the server transition layer, not by the DB
  check alone.

The one-review-per-report uniqueness (`work_reviews_report_unique`, `VERIFIED`) stays: Phase 2
does not add re-review, so each standing transition fires at most once per report.

### 4.4 Separation of duties (`VERIFIED` today; denial audit row `PLANNED`)

The server already refuses a review whose reviewer is the report's author — `canReviewReport`
(`libs/domain/src/undertaking-policy.ts:66-72`) enforced in the review route, regression-locked by
the same-person denial assertion in `scripts/test-workbench-api.mjs:132-135`. Phase 2 adds only
what is missing: an audit row on the *denied* path (no audit event is written for a refused
review today), and the explicit negative case in the API suite. The client already renders review
affordances from the same policy.

---

## 5. Hash anchor (write-time integrity, not truth)

- On every work-report create, the server computes a SHA-256 hash over the canonical report JSON
  (`{undertakingId, authorPersonId, report, createdAt}` with sorted keys, stable serialization)
  and stores it in `work_reports.hash_anchor`. `PLANNED`.
- Hash recomputation and comparison ship with the Connect verifier (Phase 6). Phase 2 only makes
  the hash exist at write time so later verification has an anchor.
- Charter A5 governs the meaning: a verified hash proves the content was not altered since
  recording; it is **not** evidence that the underlying claim is true. Standing carries truth
  assessment; the hash carries integrity. The UI, when it later shows the anchor, must show it
  as integrity, never as quality.
- Canonical-JSON/SHA-256 is a re-implementation on the current stack with tests, per
  `workspace-plan.md` §4 ("re-implement with tests in `libs/` or `src/server/`") and the Phase 2
  gate ("Hash evidence with canonical JSON and SHA-256 at write time"); no prototype hash code is
  reused (`src/lib/db/roll-hash.ts` does not exist in this tree), and no private keys are involved
  (this is a plain digest, not a signature — Ed25519 signing is Phase 6 and gated on key custody).
- **Canonical serialization is pinned.** The hashed payload is
  `{undertakingId, authorPersonId, report, createdAt}` with sorted keys and `createdAt`
  serialized as the server-generated ISO-8601 UTC string fixed at insert (e.g.
  `2026-11-27T20:15:00.000Z`). The timestamp format is fixed in the hashing module and reused by
  the Phase 6 verifier, so timezone or precision drift can never cause a recomputation mismatch.

---

## 6. Access classification (axis 4, derived for now)

Phase 2 changes nothing about access. The rules that already hold (`VERIFIED`):

- Undertakings, records, Studio objects, and the graph show only what the signed-in person's
  session authorizes (server-side filtering; cross-account denial tested).
- Participant reflections are participant-only across Records, Studio query, and Studio graph.
- The environment shown (Operate/Studio/Connect) never grants authority (B15).

If a future need requires per-record access overrides (e.g., a restricted undertaking inside an
open organization), that is a new decision with a migration of its own — it must not be smuggled
in through the maturity/standing migration.

---

## 7. Open points — ruled by ontology review round 1 (2026-11-27)

- **Q1 — Close vs. retirement: REJECTED the draft's recommendation.** No maturity transition
  fires on close; `retired` is reachable only via explicit supersession (Phase 3+). Rationale and
  the corrected §4.2 rule are in the body.
- **Q2 — Access storage: ACCEPTED as drafted.** Access stays derived; no column until a per-record
  override is genuinely needed (then its own decision + migration).
- **Q3 — Standing union size: ACCEPTED with a condition.** Column check admits the full
  seven-value union; the server transition layer alone enforces the Phase 2 reachable set
  `{reported, supported, disputed}` (now stated in §4.3, with `unassessed`'s intentional
  unreachability documented).
- **Q4 — Legacy backfill: ACCEPTED in principle, rule revised.** `open → planned`,
  `active`/`closed → prototype`, reports → `reported`; no row reaches `operational`/`retired`
  (now §3 item 4). The original "all legacy rows `planned`" would have rendered concluded work as
  "Planned" — a false statement (A10) — while `prototype` replays only a recorded lifecycle event.

## 7a. Review log

| Round | Reviewer | Verdict | Outcome |
|-------|----------|---------|---------|
| 1 | Fresh-context ontology review (delegated, GLM 5.3 Flash) | REVISE | 5 required revisions: Q1 retirement trigger removed; Q4 backfill rule revised; B14-point-6 citation corrected to workspace-plan §4; "evidence point 16" phantom citation replaced with test assertions; §4.3 scoping notes added. All applied. The review also confirmed: no invented vocabulary, orthogonality sound, transitions consistent with the evidence spec, no silent overwrites (`work_reviews_report_unique` + 409), append-only audit compliant with ontology §6, hash rules consistent with A5/B14, migration slot correct (generated as `0006_work-state-axes` by journal idx), no B13/B15/A7 violations. |
| 2 | Fresh-context ontology review (delegated, GLM 5.3 Flash) | APPROVE | All five round-1 revisions resolved; no new contradictions. Backfill confirmed to assert no assessments; no orphan close-retirement references; pinned ISO-8601 UTC serialization confirmed implementable (note: the insert path must supply the canonical timestamp itself rather than relying on `defaultNow()`); scoping notes verified against the evidence spec. All round-1 citations re-verified against ground truth. |
| 3 | Fresh-context implementation review (delegated, GLM 5.3 Flash) | REVISE → fixed | One required fix: the review route had no closed-undertaking guard (pre-existing gap that Phase 2's axis mutations made live) — added the route guard (409 `undertaking_closed`), the `canReviewReport` status term, and a post-close review regression case; the §4.1 `VERIFIED` label corrected to reflect this. Cosmetic: schema comments pointed at the wrong migration number. Everything else passed: schema/migration/backfill, transition functions vs §4, hash-anchor timestamptz round-trip, no payload leaks (standing/hashAnchor are member-or-participant reads only; Studio report set exposes neither), UI copy does not overstate hash or standing. |

---

## 8. Phase 2 acceptance gate (mirrors `workspace-plan.md` §6 Phase 2)

- `npm run db:migrate` applies `0006_work-state-axes` cleanly on the local Postgres; `test:workbench-api` and
  `test:studio-api` still pass.
- New API cases: same-person review denial (§4.4), report standing observed through the detail
  payload, undertaking maturity transitions after acceptance and after an accepted review,
  hash anchor present and stable for identical content, cross-organization reads unchanged.
- Two-account browser check: the second account sees the accepted review and the moving standing;
  the reporter never sees a review affordance on their own report.
- Audit trail records each axis transition (`audit_events` rows with the new `subjectType`).
- Fresh-context review confirms the claims before the phase closes.

---

**Evidence summary:** axes vocabulary and existing enforcement are `VERIFIED` against
`libs/ontology/src/evidence.ts`, `libs/domain/src/undertaking-policy.ts`,
`src/server/db/schema.ts`, and the API suites. Storage columns, transitions, hashing, and the
migration are `PLANNED` pending the review of §7.
