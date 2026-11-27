# APT-LABS — Constitution and Charter

**Captured and refounded, 2026-11-10.** This document governs APT-LABS design and architecture work. It is organised into four conceptual layers: enduring constitutional principles (A), mutable product and design decisions (B), engineering and working discipline (C), and active assignments (D). Principles endure; decisions evolve; instructions remain scoped.

---

## A. Enduring Constitutional Principles

These are foundational principles, not arbitrary implementation prohibitions. They give APT-LABS its identity and do not change without explicit constitutional amendment.

### A1. Product purpose

APT-LABS is infrastructure for making fragmented productive capacity visible, connectable, governable, locally retained, and cumulative. It makes relationships between people, crews, institutions, assets, skills, needs, opportunities, work, and evidence legible and actionable.

The full thesis, aetiology, and transformation chain live in `docs/ontology.md`.

The underlying progression:

**Reality → structured records → relationships → coordinated work → verified outcomes → reusable intelligence → economic value.**

APT-LABS is not fundamentally a social network, conventional job board, generic marketplace, collection of institutional dashboards, blockchain or SBT product, generic project-management application, or AI chatbot with business-themed screens. Those may describe isolated features or distribution channels. None describes the core.

### A2. Productive cooperation and local capacity

The workspace organises productive cooperation. People must remain agents, not be reduced to assets, scores, or inventory. Local capability should accumulate rather than disappear into an external platform. African productive capacity should become visible without being extracted from its owners.

### A3. Canonical entity distinctions

The foundational entities are Person, Crew, Institution, Venture, Asset, Capability, Opportunity, Work, Evidence, and Economic Instruments. These remain meaningfully distinct:

- **Person ≠ Asset:** a person is an individual with agency, not a resource.
- Relationships do not automatically establish ownership or authority.
- A crew performs work; an institution commissions or authorises work; work requires capabilities and uses assets; evidence substantiates delivery.

### A4. Record integrity and provenance

Records are typed, attributable, time-aware, and correctable. Claims do not automatically become facts. The Roll preserves successful and unsuccessful outcomes, supporting correction, contestability, partial outcomes, failure, and cancellation.

### A5. Evidence versus claims

Evidence matters more than claims, badges, or popularity. Credentials attest to bounded claims under defined issuers and conditions. A hash is evidence of integrity for covered content, not evidence that the underlying claim is true. Public, participant, and restricted refer to access classifications, not levels of evidence quality.

### A6. Authority distinctions

Never silently equate:

- Approval ≠ Authorization ≠ Execution ≠ Acceptance ≠ Settlement
- Recommendation ≠ Approval
- AI suggestion ≠ institutional decision

The system must show who has authority at each stage of the economic flow: Need → discovery → capability matching → work definition → review → authorization → execution → evidence → acceptance → settlement → learning.

### A7. Independently timed flows

Delivery, financial obligation and settlement, and contribution attribution and recognition proceed on independently timed flows. They connect through an undertaking reference but do not inherit one another's statuses. A rejected undertaking may still contain valid contributions. Accepted work may remain unpaid. A payment may occur before final acceptance under agreed terms.

### A8. Participant autonomy, privacy, portability, and fair attribution

Trust is contextual. Never invent a universal reputation score that collapses different forms of trust into one number. Preserve issuer accountability, provenance, consent and permissions, correction and dispute mechanisms, revocation and expiry, portability and interoperability, privacy and data minimization. Never place sensitive personal information on a public blockchain. Never make blockchain ownership a prerequisite for participating in productive work.

### A9. Value plurality

Contribution is distinct from acceptance and compensation. Contribution is distinct from monetary worth. Economic instruments and tokens are conditional, separately governed mechanisms — APT Coin has no assumed purpose or universal-value function.

### A10. Honest representation

Representations must not imply functionality or evidence that does not exist. No fake functionality, no invented data presented as real, no demo disclaimer theater.

---

## B. Mutable Product and Design Decisions

These are reasoned, revisable decisions. Each carries a decision identifier, date, rationale, scope, status, dependencies, and supersession history. A decision may be binding for a particular release but is not an eternal product principle.

### B1. Workspace navigation scope

| Field | Value |
|-------|-------|
| Decision ID | B1 |
| Date | 2026-11-26 |
| Rationale | One workspace and shared graph, with a small set of primary destinations and reference material kept secondary to daily work. |
| Scope | Module structure and navigation |
| Status | Active |
| Dependencies | None |
| Supersedes | B1 six-surface navigation decision (2026-11-13); charter §4 "Hard navigation constraints" (permanent bans converted to revisable decision); prior B1 five-module limit |

The five primary workspace destinations are My desk (labelled Home in the Angular shell, `/workspace`), Commons, Workbench, Network, and Records. In the Angular shell, Reference (`/workspace/reference`) remains supporting material reached from the shell footer and command palette. Per B15 (`docs/decisions/B15-workspace-environments.md`), the Preact shell (`preact/src/`) sits three operating environments — Operate, Studio, and Connect — above those destinations: Operate holds the five destinations unchanged, and Reference becomes Studio's first live lens at `/workspace/studio` (`/workspace/reference` redirects there). Intelligence is not a primary destination in this navigation; its earlier distinct route redirects to the Records Annals lens, without asserting that intelligence analysis itself is implemented there. This is a navigation decision, not a claim that those five destinations exhaust APT-LABS experiences: B13 permits justified role-, task-, and domain-focused experiences over the same authorized records, without separate identities, authority systems, or canonical stores.

### B2. Main/Branch prohibition

| Field | Value |
|-------|-------|
| Decision ID | B2 |
| Date | 2026-11-10 |
| Rationale | A branch is a change-set or proposed state, not a separate workspace |
| Scope | Shell navigation |
| Status | Active |
| Dependencies | None |
| Supersedes | User ruling #1 on v1 memo (2026-11-05) |

No Main/Branch workspace modes. The fork glyph (└─) may remain as an identity element in proposed-state contexts only.

### B3. Shell pane ownership

| Field | Value |
|-------|-------|
| Decision ID | B3 |
| Date | 2026-11-10 |
| Rationale | Each shell pane has one job; no duplicate navigation systems |
| Scope | Workspace shell regions and navigation |
| Status | Active |
| Dependencies | None |
| Supersedes | Fixed panel and shell assumptions from prior direction memos |

Current shell ownership: topbar shows working context; in the Preact shell (B15), a 68px environment spine switches among Operate, Studio, and Connect while the secondary rail holds the active environment's destinations (the five Operate modules, Studio's Object explorer plus planned lenses, or Connect's planned capabilities); in the Angular shell, the primary rail switches among Home, Commons, Workbench, Network, and Records and the footer links to Reference; main is the work surface; the footer identifies the current context and communicates that content is the viewer’s authorized view. The former empty dock and unused shell-level selection inspector are retired; object-level inspection remains within the Object Explorer. This layout does not force future focused experiences into five fixed modules (B13).

### B4. Visual design direction

| Field | Value |
|-------|-------|
| Decision ID | B4 |
| Date | 2026-11-11 |
| Rationale | Structural Emergence Design Constitution supersedes Signature Dark Instrument |
| Scope | Visual system (tokens, typography, layout, devices) |
| Status | Active |
| Dependencies | None |
| Supersedes | Prior B4 "Signature Dark Instrument" (2026-11-10); Light Luxury default in APT-LABS-SYSTEM.md §7 |

Active design language: **Structural Emergence** — warm ivory base, earthy neutrals, restrained sage, deep forest/ink, selective lilac/peach accents. Editorial serif for record names; precise operational sans/mono for interface and readouts. Six emergence operations guide visual hierarchy and interaction:

1. **Indeterminacy** — clean, spacious field.
2. **Differentiation** — clear boundaries and hierarchy.
3. **Polarity** — meaningful relationships exposed.
4. **Recursion** — feedback, iteration, self-reference.
5. **Identity** — persistent, coherent structures.
6. **Emergence** — whole system greater than individual components.

Hard anti-patterns (design tests, not bans): generic SaaS dashboards, endless card grids, decorative gradients/glows, unnecessary glassmorphism, arbitrary rounded corners, fake spatial depth, unexplained visual metaphors, excessive animation, decorative graphs without operational meaning, beautiful screens with incomplete functionality. Use a pattern when it serves a structural or experiential reason; skip it when it doesn't.

Quality standard: every visual decision must have a structural or experiential reason. Every interaction must have a clear consequence. Every complex workflow must have an understandable entry point, progression, feedback, and completion state. The finished product should feel precise, warm, intelligent, quietly monumental, and unmistakably original.

### B5. Anti-slop converted to design tests

| Field | Value |
|-------|-------|
| Decision ID | B5 |
| Date | 2026-11-10 |
| Rationale | Do not ban a component merely because it can be misused. Do not use it without a clear semantic or interaction purpose. |
| Scope | Visual design and component selection |
| Status | Active |
| Dependencies | B4 |
| Supersedes | charter §8 "Anti-slop rules" (permanent bans) |

Former anti-slop items are design tests: each pattern must achieve a clear semantic or interaction purpose, communicate meaning rather than decorate, and pass WCAG AA.

### B6. Page-head hierarchy

| Field | Value |
|-------|-------|
| Decision ID | B6 |
| Date | 2026-11-10 |
| Rationale | Let information determine how much appears; consistency must not become ceremony |
| Scope | Page layout and heading structure |
| Status | Active |
| Dependencies | None |
| Supersedes | Fixed four-metric header ritual from prior direction memos |

Pattern: eyebrow (module/context, mono 8px) → h1 (record/page name, serif) → subtitle (one sentence, operational) → primary action → quiet actions → L3 metrics (only when they drive the current decision, max 3, 2px left border, first in teal).

### B7. Canon, Annals, and Roll as lenses

| Field | Value |
|-------|-------|
| Decision ID | B7 |
| Date | 2026-11-10 |
| Rationale | Canon, Annals and Roll are temporal and institutional-memory concepts, not automatically additional navigation modules |
| Scope | Records module structure |
| Status | Active |
| Dependencies | None |
| Supersedes | Separate Annals/Roll/Canon page assumptions from prior direction memos |

Canon (what is structurally recorded), Annals (what happened over time), Roll (why a claim can be substantiated) remain conceptually distinct and navigable together, presented as lenses within the Records module, not as independent navigation modules.

### B8. Build and test gates

| Field | Value |
|-------|-------|
| Decision ID | B8 |
| Date | 2026-11-10 |
| Rationale | Ship working code; run build/tests before shipping |
| Scope | Engineering practice |
| Status | Active |
| Dependencies | None |
| Supersedes | None |

Run `npm run build` and `npm run test:unit -- --run` before shipping. Not a gate that blocks every edit.

### B13. Shared network kernel, domain protocols, and focused experiences

| Field | Value |
|-------|-------|
| Decision ID | B13 |
| Date | 2026-11-25 |
| Rationale | One connected productive network must support diverse activity without forcing one workflow or fragmenting identity, authority, and records into isolated apps. |
| Scope | Product architecture, network ontology, domain extension, and experience composition |
| Status | Active |
| Dependencies | A1–A10; B1–B7; B11–B12 |
| Supersedes | None; refines B1 so today's six workspace surfaces are not a permanent interface ceiling. |

APT-LABS is one shared productive network: a typed, graph-shaped record reality over a shared kernel; versioned domain protocols define their own bounded lifecycle and evidence rules; focused experiences reveal relevant tools and views over the same authorized records. No domain owns a parallel identity, authority system, or disconnected canonical store. PostgreSQL + Better Auth + Drizzle (B12) are current technical infrastructure—not this product architecture. “Canonical record” does not erase source provenance, disagreement, correction, or privacy boundaries. See `docs/decisions/B13-shared-network-and-domain-protocols.md` and `docs/architecture/network-kernel-and-domain-protocols.md`.

---

## C. Engineering and Working Discipline

Retained and modernised:

- Read the file before changing it.
- Preserve user-owned and unrelated changes.
- Report failures honestly; do not claim integration without verification.

### Rewritten authorisation rule

An explicit user instruction authorises work within its stated scope. Do not ask for duplicate permission to perform clearly authorised work.

If a proposed action is destructive, discards existing work, or changes an unrelated product boundary, stop and obtain the necessary authority.

---

## D. Active Assignments

Empty. Current tasks, temporary no-edit instructions, branch-specific limitations, and implementation handoff notes belong in separate task briefs. They expire when the task closes or is superseded. No active assignment restrictions are embedded in this constitution.

---

## Document Authority Hierarchy

1. **Explicit current user decisions and approved decision records** — highest authority.
2. **APT-LABS Constitution** (this document) — enduring principles + mutable decisions.
3. **Current approved Product Direction** — active design direction.
4. **Approved domain specifications** — domain model details.
5. **Implementation references** (code, AGENTS.md, APT-LABS-SYSTEM.md) — describe what exists; do not automatically define what should exist.
6. **Design studies, experiments, archived proposals** — reference only; no authority.

Where two governing sources conflict, record the conflict and obtain or apply the most recent explicit approved decision. Do not silently choose whichever document is easiest to follow. A superseded document must not be cited as current authority without identifying the superseding decision.

---

*End of charter. Original content preserved at `docs/archive/charter.md.pre-refoundation.bak`. Git history intact.*
