# Workspace kernel distillation — standalone prototype → APT-LABS tree

**Source:** `workspace-01a21eb4-7ff2-70e7-98f3-67e9e7b70cf2.zip` — a self-contained
Vite/React/SQLite prototype of the same product (operating kernel + Studio compiler +
Connect dispatch + intelligence). Judged by the owner as *superior in logic and
completeness, but cluttered*. This document is the distillation: what its logic is
worth adopting, stated once, mapped onto our stack, stripped of its instance data.

**Status of claims in this file:** the prototype's behaviours are VERIFIED (its own
assert suite, `server/verify.ts`, passes: 8 scenarios covering redaction, separation
of duties, workflow guards, offline sync, VC tamper detection, intelligence
provenance). Our adoption of them is TARGET — nothing here is implemented in this
tree until a phase gate says so.

## 1. What the prototype actually is

A ~12k-line in-memory kernel: 17 SQLite tables, a single `executeCommand` dispatch
(~20 commands), one `getUndertakingDossier` read model that assembles a
command-gate list, a lineage graph builder, an Ed25519/SHA-256 crypto module, a W3C
VC 2.0 bundle exporter/verifier, and deterministic (rule-based) intelligence. All
domain state lives in plain typed records (`shared/types.ts`, 564 lines) — worth a
read as a *vocabulary reference*, not as our schema.

## 2. Superior logic worth adopting (in priority order)

1. **Command gates.** `computeUndertakingCommands` derives, per actor per
   undertaking, the full list of available commands with `allowed`,
   `reasonIfBlocked`, `requiredAuthority`, `sodStatus`, `consequence`, `targetId`.
   The UI never decides what is possible — it renders gates, including the *blocked
   ones with their reasons*. Our `workActions()` policy has the same shape but
   returns booleans only; extending it to carry a human-readable reason and
   consequence makes "why can't I do this" a first-class read, not a 403 surprise.
   → adopt in Phase 3 (Workbench UX) by extending `workActions()` return type; no
   ADR needed (same single-source-of-policy decision).

2. **Hash-chained provenance.** `appendProvenance` gives every command a
   provenance row with `seq`, `prevLogHash`, `payloadHash`, `entryHash` — a
   tamper-evident chain over the flat audit log. Our `audit_events` is append-only
   but unverifiable. The chain costs one extra hash per row and makes the log
   auditable end-to-end. → adopt as a Phase 6 upgrade to `audit_events` (additive
   columns; `hash_anchor` in `work_reports` is already the per-row seed). Same
   canonical-JSON rules as `docs/design/undertaking-state-axes.md` §5.

3. **Three-dimension trust split on evidence bundles.** `verifyVerifiableBundle`
   returns `cryptographicIntegrity`, `issuerAuthenticity`,
   `factualVerificationStanding` as three separate booleans/fields and warns
   explicitly that "cryptographic validity does NOT imply factual truth". This is
   charter A5 made executable, and the exact shape Connect's verifier UI should
   take. The bundle format is W3C VC 2.0 (`Ed25519Signature2020`, did-style issuer
   ids). → adopt in Phase 6, **gated on the signing-key custody ADR** (the
   prototype stores private keys in the DB — already rejected by B14; we keep the
   verification logic, not the key storage).

4. **Workflow-as-data with a live compiler.** `WorkflowDefinition` = stages +
   transitions + guards (`minEvidenceArtifacts`, `slaHours`,
   `enforceSeparationOfDuties`, `reopenable`) + mandatory evidence checklist.
   Undertakings are **pinned to the workflow version that constituted them**
   (new undertakings compile against the newly published version; existing ones
   keep theirs), and `simulateWorkflow` dry-runs a draft before publish so a bad
   guard cannot be shipped. → adopt in Phase 4 (Studio definition environment).
   This is the strongest idea in the prototype: Studio publishes executable
   policy, Operate runs on pinned versions, migration between versions is an
   explicit audited decision (`migrate_undertaking_workflow`).

5. **Claims with evidence artifacts, challenge, and contradictory accounts.**
   A claim carries `evidenceArtifacts[]` (each with `sha256`), can be
   `challenge`d with a reason, may be typed `contradictory_account`, and review
   can be `challenged` → explicit adjudication. The dossier renders contested
   claims in a split-screen adjudicator (claim vs contradicting account). Our
   `work_reports`/`work_reviews` model is the thin version of this; the artifact
   list and the explicit contradictory-account type are the missing substance.
   → adopt in Phase 5 (evidence maturity): `work_report_artifacts` table +
   `contradictory` claim path, keeping standing transitions from the approved
   four-axis spec unchanged.

6. **Resource encumbrance with collision guards.** Resources (facility/equipment/
   material/funding/crew slot) can be encumbered against an undertaking with
   date windows; a colliding booking *blocks commitment binding* until an explicit
   `resolve_encumbrance_collision` command re-slots it. Nothing in our tree
   reserves resources at all. → adopt in Phase 4/5 (Network + Workbench): new
   `resource_encumbrances` table; the guard becomes a workflow-style transition
   rule, not UI logic.

7. **Bi-temporal field capture with explicit conflict adjudication.** Offline
   activities carry `observedAt` (device) vs `recordedAt`/`syncedAt` (server) and
   `deviceId`; a conflicting sync produces a `SyncConflict` that is resolved by an
   explicit `resolve_sync_conflict` choice (`adopt_field` | `adopt_server`) —
   the device capture is never destroyed. Directly relevant to the Connect field
   story. → adopt when Connect becomes real (post-Phase-6); note it now so the
   `activities` table design leaves `observed_at`/`device_id` room.

8. **Intelligence as cited, tiered, auditable output.** Every intelligence
   response carries an `aiActorId`, a `tier` (`interpret`/`recommend`/
   `controlled_command`/`restricted`), per-finding `citations` into real records,
   `uncertaintyDisclosures`, suggested actions each marked
   `humanAuthorityRequired`, and a `provenanceEntryHash` — the AI's own output is
   appended to the provenance chain. The prototype's *findings are hardcoded*;
   adopt the **shape** (tiers, citations, disclosures, self-provenance), never the
   hardcoded content. → Phase 7.

9. **Sovereignty redaction as a read-model concern.** `applyUndertakingRedaction`
   nulls budget/financial fields for actors outside the visibility scope and sets
   `budgetRedacted: true`, and the dossier returns a `redactedCount` so the UI can
   say *how much was withheld*. We already enforce deny-by-default reads; the
   adoptable nuance is *partial redaction with an explicit count*, which makes
   "you are not seeing everything" honest (A10). → Phase 3, read-model only.

10. **Outbox with idempotency keys.** Integration dispatch events
    (`enqueueOutbox`) carry `idempotencyKey`, `payloadHash`, delivery status
    (`pending/delivered/retried/dead_letter`). Useful when Connect dispatches to
    external systems. → Phase 7+.

## 3. Epistemic state vocabulary — reconcile, don't stack

The prototype's per-undertaking axes are `lifecycleState × obligationState ×
executionState × assuranceState`. Our approved four-axis spec is `status(lifecycle)
× maturity × standing(per report) × access(derived)`. They are not the same four
axes and must not be merged blindly:

- `assuranceState` (unverified → corroborated → independently_verified →
  contested/rejected/revoked/expired) ≈ our `EVIDENCE_STANDING` union — same
  union, richer reachable set. Our Phase 2 reachable set `{reported, supported,
  disputed}` is a deliberate subset; the prototype confirms the wider union is
  reachable later without a schema change. **No action.**
- `obligationState` (proposed → bound → partial/fulfilled/breached → discharged)
  and `executionState` (unscheduled → mobilising → in_progress/obstructed →
  delivered → reopened) are **axes our spec does not have**. They model the
  delivery middle (between acceptance and reporting) that our lifecycle skips.
  If adopted, they need their own ontology review like the four-axis doc — do not
  smuggle them into Phase 2. → candidate Phase 3 decision.

## 4. Discard (the clutter)

- Kenya-specific instance data: KES amounts, county departments, named persons,
  hardcoded intelligence narratives. (The engine hardcoding findings inside
  `runIntelligenceQuery` is exactly what not to ship.)
- SQLite / in-memory `:memory:` db, React/Vite app, its CSS system, its fictional
  institution registry. Our stack decisions (Postgres/Drizzle, Better Auth,
  Preact shell + Angular tree) stand.
- Plaintext private keys in the institution table (B14 rejection stands).
- Code-style shortcuts: `any`-typed row mappers, no indexes on hot paths.

## 5. Adoption map

| # | Idea | Lands in | Gate | Status |
|---|------|----------|------|--------|
| 1 | Command gates with reasons | Phase 3, `workActions()` | none (policy extension) | IMPLEMENTED |
| 2 | Hash-chained provenance | Phase 6, `audit_events` | canonical-JSON spec reuse | IMPLEMENTED |
| 3 | VC 2.0 bundle + 3-dimension verify | Phase 6, Connect | signing-key custody ADR (B16) | IMPLEMENTED |
| 4 | Workflow-as-data, version pinning, simulation | Phase 4, Studio | new ADR (executable policy) | PLANNED (compressed `evidence_required` guard shipped) |
| 5 | Evidence artifacts + contradictory claims | Phase 5 | extends approved standing spec | IMPLEMENTED |
| 6 | Resource encumbrance + collision guard | Phase 4/5 | ontology review (resources) | PLANNED |
| 7 | Bi-temporal field sync | Connect phase | new decision (B17) | IMPLEMENTED (server side) |
| 8 | Intelligence tiers/citations/self-provenance | Phase 7 | charter A8-compatible (no score) | IMPLEMENTED (rule-based core) |
| 9 | Redaction with redactedCount | Phase 3 read models | none | PLANNED |
| 10 | Outbox idempotent dispatch | Phase 7+ | new decision | PLANNED |
| — | obligation/execution axes | Phase 3 candidate | **own ontology review first** | PLANNED |

The prototype stays in Downloads as reference; nothing from it is vendored into
the tree. This document is the single record of its ideas.
