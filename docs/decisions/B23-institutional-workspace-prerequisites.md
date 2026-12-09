# B23 — Institutional Workspace Prerequisites (first deployment: Kimunye Youth Group)

| Field | Value |
|---|---|
| Decision ID | B23 |
| Date | 2026-12-09 |
| Status | Proposed — prerequisites 1–7 have a prototype implementation (§3a); 8 is NOT built. Accepting this ADR accepts the requirements, not the readiness. |
| Scope | Identity context, institutional authority, governance records, communication channels, agent authority |
| Decision | APT-LABS may not be presented as an operating environment for a real organisation until the eight prerequisites in §4 exist. A pilot may begin before them only as *records capture* — no institutional claim, no binding decision, no money — and the interface must say so. |
| Relates to | B22 (identity and tenant boundary — unchanged by this ADR), B18 (task-first navigation), B20 (session identity for the demo workspace) |

## 1. Audit method and evidence labels

Every claim below is one of: **VERIFIED** (read in source and, where marked ⟨probe⟩, observed on a running
server), **PROTOTYPE** (exists but is not a production path), **TARGET** (decided, not built), or
**ABSENT** (no implementation found). Nothing here asserts functionality that was not located.

The audit was read-only against the tree. Two disposable accounts were registered on a local
SQLite kernel to observe behaviour ⟨probe⟩; no schema, file or seeded record was modified.

## 2. What exists, and what it actually does

### 2.1 Identity has two trees and only one is live

| Layer | Where | State |
|---|---|---|
| Supabase JWT → person → memberships → kernel actor | `server/identity.ts`, `server/provision.ts` | TARGET. Verified at the API. The kernel reads SQLite, so a verified token resolves to an actor the kernel does not know (`ACTOR_NOT_FOUND`). Not an end-to-end path. |
| SQLite door: scrypt, hashed session cookie, CSRF, throttle | `server/auth.ts` | VERIFIED. This is what the browser uses. |
| PostgreSQL schema: persons, organisations, memberships, invitations, actor_memberships | `server/db/schema.ts`, migrations | VERIFIED at the schema. No mandate table, no tenancy column on any domain table. |
| RLS tenant boundary (read-only, denies by default) | `server/db/rls/0001_tenant_boundary.sql` | VERIFIED. Deliberately grants no writes; the server decides writes. |
| `pilot_organisations`, `pilot_memberships` | `server/auth.ts` DDL | ABSENT in practice. The tables are created; **nothing ever writes to them**. `register` creates only a personal institution and actor — no membership row. ⟨probe⟩ a new account's session returns an empty `memberships`. There is therefore no institutional context to switch into. |

### 2.2 Attribution is person-shaped, not representation-shaped

`provenance_log` records `actor_id` and `institution_id` (`server/db.ts`). There is no
`represented_organisation_id`, no `mandate_id`, no `delegation_id`, no `source_channel` and no
`approval_id` anywhere in the kernel. The brief's required event shape has **five of eight fields
missing** — and the two it has identify an actor and their home institution, which is a weaker
claim than “this person represented this organisation under this mandate”.

`canViewScope` and `canViewUndertaking` (`server/engine.ts`) grant visibility to three hard-coded
institution ids — `INST-KRY-EDU`, `INST-APTLABS`, `INST-COMMONS`. A group workspace inheriting that
predicate would be visible to the factory's own institution by construction.

What does hold ⟨probe⟩: another account's dossier is refused with `403 SOVEREIGNTY_BOUNDARY_DENIED`.
An undertaking is scoped by `lead_institution_id` and participation, so records do not merge
merely because two accounts exist. That property is worth keeping; it is not a substitute for
organisation-scoped isolation.

### 2.3 There is no institutional authority object

Authority is a static `permissions_json` array on the `actors` row, seeded at registration
(`['publish_knowledge', 'log_field_activity']`). It has no issuer, no expiry, no revocation, no
scope and no succession. A chairperson. A treasurer. A verifier. All would be indistinguishable
entries in the same array. Constitutional separation of duties is enforced where it was hard-coded
for the factory's own flows, not as a rule a group can configure.

### 2.4 Governance is prose; it is not a record

Searching the kernel for meetings, resolutions, minutes, quorum, voting or attendance returns
nothing. `decisions` exists and holds `decision_type`, `rationale`, `payload_hash` and a
signature — a sound primitive, but it is written by engine commands (`resolve_encumbrance_collision`,
`verify_claim`, `adjudicate_dispute`), not by a group deciding something in a meeting.

The group journey in the brief — convene → decide → initiate → mobilise → commit → execute →
assess → preserve — **begins at stage three**. Stages one and two have no command, no table and no
surface. Likewise member onboarding, contributions and expenditure, and asset custody.

### 2.5 Studio publishes a workflow that does not run

`studio_publish_workflow` stores `stages_json`, `transitions_json` and `guardExpression` strings and
reports success. **No code evaluates a transition or a guard expression at runtime.** Stage
advancement is executed by hard-coded `UPDATE … current_stage` statements inside specific command
bodies (ten of them in `engine.ts`). `validateWorkflowDefinition` checks stage count, dangling
transitions, assurance SoD and evidence count — structural checks only.

Consequence, stated plainly: Studio today is a **validator and a document store**. A group cannot
configure “a resolution needs two-thirds of a quorum” and have the kernel honour it.

### 2.6 Connect is a government-data catalog with a decorative write

`ConnectSurface` hosts three tabs: Government data (one live read, UNSD SDG for Kenya), School
systems (empty state, correctly), External platforms (equalisation note). No WhatsApp, no channel
credentials, no webhook verification, no inbound normalisation, no consent register and no outbound
queue. `connect_dispatch_webhook` exists as a command that enqueues an outbox event — it is not a
delivery path to Meta and does not pretend to be.

The WhatsApp assessment in the brief is correct and should be adopted without amendment: the
Groups API requires an Official Business Account, API-created groups, and is limited to eight
participants. It cannot carry a 20-member group chat, and unofficial browser automation must not be
used. The conversational business number, with per-member opt-in, is the only viable channel.

### 2.7 The agent is a string matcher in the browser

`replyFromAgent` in `src/App.tsx` is a sequence of regex tests over keywords (`people|team|member`,
`what|who|status`) returning canned strings and navigating the UI. It has no model, no tools, no
kernel access, no persistence and no identity. There is no service account for it, no delegation
object and no draft-vs-execute boundary, because it cannot execute anything.

`agent_proposals` and `agent_autopilot_runs` exist in `humanFlow.ts` and are surfaced in Today as
*“X drafted this for Y. Nothing is written until you approve.”* That is a **compliant draft/approval
pattern with good copy attached to fixture data** — it is not wired to any decision command.

### 2.8 Navigation has no institutional context

`BootstrapPayload` carries a single `currentActor` and a single `currentInstitution`. There is no
organisation, no active context and no switcher. The rail offers Operate, Connect, Studio. Operate
offers Today, My work, Network, Community, Records. There is nothing that says **Acting for** any
organisations, because there is no organisation to act for.

## 3. Gap ledger

| # | Prerequisite | Status | Blocking for Kimunye? |
|---|---|---|---|
| 1 | Organisation as a first-class, independently created tenant (own id, standing, at its own institution) | ABSENT; `pilot_organisations` unused | Yes |
| 2 | Person ↔ organisation membership with invitation and acceptance | Schema VERIFIED, flow ABSENT | Yes |
| 3 | Time-bound mandate (granted, expiring, revocable, transferable) | ABSENT | Yes — without it, “acting for” is a label, not an authority |
| 4 | Session working context: personal vs organisation, carried explicitly per request | ABSENT | Yes |
| 5 | Representation recorded on every consequential write (person, organisation, mandate, approval) | ABSENT (2 of 8 fields) | Yes |
| 6 | Governance: meetings, attendance, quorum, resolutions | ABSENT | Yes for the pilot's core journey |
| 7 | Channel integration with per-person consent | ABSENT | No to start; required before WhatsApp |
| 8 | Agent identity, delegation and three execution levels | ABSENT | Only for agent-driven flows |

### 3a. Implementation status after this change (PROTOTYPE, SQLite kernel only)

Gaps 1–4, 6 and 7 were subsequently implemented against the SQLite prototype kernel. The §3
table above records the state at audit time and is kept as written; this section supersedes its
"Status" column. Each row below is PROTOTYPE unless it says otherwise.

| # | Prerequisite | Status after this change | Evidence |
|---|---|---|---|
| 1 | Organisation creation | PROTOTYPE — `createOrganisation` writes organisation + founding membership + founding mandate together, so a group cannot exist unreachable | `server/organisations.ts`, `POST /api/organisations` |
| 2 | Membership and invitation | PROTOTYPE — hashed single-use token, expiry, role; acceptance attaches a person and reuse answers 409. No group password column exists | `server/auth.ts`, `server/organisations.ts` |
| 3 | Mandate | PROTOTYPE — `pilot_mandates` with `granted_at`, `expires_at`, `revoked_at`, `authority_scope_json`; unique partial index on one active mandate per (organisation, person); revocation is never deletion | `server/mandates.ts` |
| 4 | Working context | PROTOTYPE — `GET /api/contexts`, `POST /api/contexts/switch`; the server resolves (person, organisation, mandate) and answers 403 `MANDATE_REQUIRED` without one. The rail pill states *Acting for <organisation>* only when a mandate backs it | `server/mandates.ts`, `src/operate/ContextStrip.tsx` |
| 5 | Representation on write | **STILL ABSENT.** The provenance entry is unchanged; the five new fields are not written | `server/db.ts` |
| 6 | Meetings and resolutions | PROTOTYPE — meetings, attendance, resolutions. A resolution is refused (409) while the meeting is only scheduled | `server/governance.ts` |
| 7 | Channel and consent | PROTOTYPE — `channel_identity`, `channel_consent`, `channel_outbox`. The queue exists; **nothing delivers to Meta** | `server/channels.ts` |
| 8 | Agent identity | **STILL ABSENT** — see §2.7 | — |

Three corrections to this table are load-bearing:

- **Prerequisite 4 is met at the API, not in the UI.** The switcher exists and is backed by a
  mandate, but there is no People, Governance or Channel screen. Those flows are callable and
  nothing more. §5's warning is satisfied; its spirit is only partly satisfied.
- **Prerequisite 5 is the one that still blocks an honest pilot.** Without it every write is
  attributed to a person, not to a person *representing an organisation under a mandate*. Any
  institutional claim remains unproven while it is absent, and no amount of UI fixes it.
- **None of this is a tenancy boundary.** The rows live in the SQLite prototype kernel with no
  tenancy column and no RLS. `npm run test:rls` remains the only proven tenant boundary, and it
  covers PostgreSQL, not these tables. Do not read §3a as production readiness.

Two further constraints are not gaps but must shape the pilot:

- **Version truth.** A published workflow's `current_stage` transitions are hard-coded, so a group's
  Studio configuration cannot change behaviour until transitions are evaluated from the published
  definition. Until then, Studio must be presented as *documentation of intent*, not governance.
- **Tenant boundary before tenancy.** Domain tables have no tenancy column. Isolation today rests
  entirely on institution scoping in `canViewUndertaking`, which also whitelists three internal
  institution ids. A second group arriving must not inherit the first group's visibility, and
  the whitelist must not widen.

## 4. Decision

**Prerequisites, in order. Each is independently shippable; none depends on WhatsApp.**

1. **Organisation creation** — a governed command that creates an organisation, its institution and
   the founding membership atomically, and writes the creator's first mandate.
2. **Membership and invitation** — `pilot_memberships` written for real; invitation carries a hashed
   single-use token, an expiry, a role and the inviting mandate; acceptance attaches a *person*,
   never a group credential. A shared group login is forbidden by construction (no group password
   column exists, and none may be added).
3. **Mandate** — `mandate(id, organisation_id, person_id, role, granted_by_mandate_id, granted_at,
   expires_at, revoked_at, revoked_by_mandate_id, authority_scope_json)`. Authority derives from an
   active mandate, never from the actor row. Succession is a new mandate; the old one is revoked, not
   deleted, so history survives leadership change.
4. **Working context** — every workspace request carries an explicit context. The server resolves
   `(person, organisation, active mandate)` and rejects a request whose context the person does not
   hold. The client shows **Acting for <organisation>** whenever context is institutional, and
   offers no switcher entry for organisations the person has no active membership in.
5. **Representation on write** — extend the provenance entry with `represented_organisation_id`,
   `mandate_id`, `delegation_id`, `source_channel`, `source_message_id`, `approval_id`. Additive;
   existing rows keep their meaning.
6. **Meetings and resolutions** — `meeting`, `attendance`, `resolution` (proposal, discussion,
   quorum met, vote tally, resolution text) with a command that constitutes a resolution into an
   undertaking. A poll or a chat message is not a resolution; only the recorded resolution command
   creates one.
7. **Channel and consent** — `channel_identity(person_id, channel, verified_identifier, verified_at)`
   and `channel_consent(person_id, channel, purpose, granted_at, withdrawn_at)`. No business-initiated
   message may be sent without an active consent row for that purpose.
8. **Agent identity** — a service actor with its own id, a `delegation` object naming what it may
   do on whose behalf, and three levels enforced at the kernel: READ, DRAFT (writes only to a
   proposal table), EXECUTE (only commands on an explicit allow-list). Financial entries, official
   resolutions, membership changes and verification stay human-approved.

## 5. What may ship before the prerequisites

A pilot is permitted on the present kernel **only** with these limits, stated in the interface:

- Kimunye's records are captured as one institution's undertakings; every screen that would imply
  group authority says *records capture, not institutional authority*.
- No financial entry, no resolution, no membership change is recorded through APT-LABS. The
  existing WhatsApp group and paper minutes remain the authority.
- No WhatsApp channel connects, and no agent acts. The agent rail stays explicitly a navigator.
- The 20-member roster is never bulk-imported. Members are invited individually, or not yet.

Do not build the “Kimunye Youth Group · Chairperson” switcher before prerequisite 4. A switcher
without a mandate behind it is the exact failure the brief warns against: a label that looks like
authority.

## 6. Consequences

- B22's tenant boundary is *sufficient* for identity but not for tenancy: RLS reads are granted per
  organisation membership, and that is already the right shape. This ADR adds the missing tables,
  not a new boundary mechanism.
- Studio's staging model is reusable for the group's six workflows as documents; it becomes
  executable only once transition and guard evaluation is implemented. That is a separate decision.
- The agent's existing draft/approve copy and `agent_proposals` table are the right precedent to
  build on rather than replace.
- Three engine predicates hard-code internal institution ids. They must be narrowed when a second
  organisation exists, and must not be widened to accommodate Kimunye.

## 7. Open questions for Kimunye (not engineering)

These determine configuration, not code, and should be answered before any workflow is authored:
what the group currently does together; whether it is registered and under what category; who
holds each office and for how long; what quorum and voting rule its constitution states; who may
approve expenditure and borrowing; whether every member is an adult; which language members read;
and which single productive result the 20 members want within 90 days.
