# Benbenos Animation Work Workflow

## Goal

Prepare Commons and Workbench for a Benbenos biology-animation pilot with 50 independently scoped deliverables. Commons explains the project and exposes only validated, published work. Workbench guides an adult animator from a confirmed claim through versioned delivery, independent review, and authorized Benbenos acceptance.

## Approved product decisions

- Commons is context-led: project purpose and participation terms precede the list of available work; it is not a popularity-ranked social feed.
- Workbench is a guided, action-first workroom with a clear next step and durable review history.
- Learners remain off-platform. Claiming is adults-only in v1.
- Each item has one accountable animator. A claim is exclusive and is not silently expired; the owner may explicitly release it.
- Animators may use external creation tools. Deliveries are versioned; review and final acceptance are separate decisions made by different authorized people.
- Reward handling is a deterministic local prototype only. It has no cash value, withdrawal, or real-chain transaction.
- No autonomous agents participate in v1.

## Current-tree constraints

The active client is `apps/workspace` (React/Vite) and the API is Express with SQLite under `src/server`. The current database has one actor, two unrelated undertakings, and no Benbenos animation briefs. The current generic command handler is not persistence for this workflow. The new workflow must use explicit persistent operations and must not report a simulated command response as a completed claim, submission, review, or acceptance.

The current API does not establish authenticated, multi-account identity or authorization. The workflow must not present actor IDs supplied by the browser as secure authorization, and it must not be described as ready for public Kenyan participation until identity, role enforcement, and tenant isolation are verified.

## Product behavior

### Commons

- Show the project purpose, the 50-deliverable target, participation terms, and the work lifecycle.
- List only work items with a complete brief and explicit published/available state.
- Do not create fabricated animation briefs or present draft placeholders as claimable work.
- If no validated briefs are published, show a clear preparation state rather than a fake feed or empty metric cards.

### Workbench

- Show the animator's claimed items, current state, latest version, review feedback, and next permitted action.
- Permit claim only when the server confirms the item is available and unclaimed.
- Permit explicit release before delivery; do not silently reassign work.
- Append each delivery as a version with its external artifact reference and a short change note; preserve prior versions.
- Require a reviewer different from the animator. A passed review moves the item to Benbenos acceptance; it does not itself mark the work accepted.
- Require a separately authorized Benbenos representative for final acceptance.
- Display simulated reward information only after acceptance and label it as non-monetary prototype data.

## Workflow and persistence

Use explicit persisted states: `draft`, `available`, `claimed`, `submitted`, `revision_requested`, `review_passed`, and `accepted`. Explicit release returns a claimed item to `available`. Invalid transitions, stale claims, unauthorized actions, and duplicate concurrent claims return errors and leave records unchanged.

Persist item scope and acceptance criteria, exclusive owner, append-only delivery versions, reviewer decisions, final acceptance, timestamps, and an audit trail. Each state-changing operation must be atomic. Authorization must be checked server-side against a trusted identity and distinct permissions; client-supplied actor IDs are not trusted.

V1 records an external artifact URL rather than hosting animation files. Validate that the reference is an HTTPS URL and make clear that access to the linked artifact must be granted to the reviewer and Benbenos approver. A first-party upload service is out of scope until storage and file-size/retention requirements are selected.

## Data readiness and launch boundary

The number 50 is a project target, not 50 known briefs. Do not seed invented titles, criteria, grades, or deliverables. Work remains unavailable until an authorized publisher supplies and publishes its complete scope. Until trusted identity and role enforcement exist, do not enable real claim, review, or acceptance actions for public users. This slice is a local prototype, not a launch authorization.

## Accessibility and visual direction

Use the existing APT-LABS visual language: warm neutral surfaces, restrained forest/sage accents, editorial headings, and clear operational sans-serif text. Prioritize task hierarchy, scanability, readable instructions, keyboard access, visible focus, semantic controls, responsive layouts, and reduced-motion preferences. Keep project context concise and move detailed criteria into the relevant work item.

## Error behavior

Show explicit loading, empty, success, and error states. A failed request must not appear successful or silently fall back to local mutation. Explain when an item is unavailable, already claimed, missing a published brief, or blocked by permissions without exposing private data.

## Verification

- Persistence tests cover exclusive claims under concurrency, explicit release, append-only versions, valid/invalid transitions, and atomic failure behavior.
- Permission tests prove an animator cannot review or accept their own work and that only a separately authorized Benbenos representative can accept.
- API tests prove missing identity/permissions and invalid artifact references are rejected without mutation.
- UI tests cover Commons preparation and available-work states, Workbench empty/claimed/review states, errors, keyboard-accessible actions, and disabled actions when the server cannot authorize them.
- Build and browser verification cover the current React/Vite app.

## Out of scope

Creating the 50 educational briefs; learner accounts or learner-facing delivery; production identity, payments, or tenant isolation; first-party animation-file hosting; autonomous agents; and public launch certification.
