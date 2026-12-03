# B18 — Task-First Workspace Navigation

| Field | Value |
|---|---|
| Decision ID | B18 |
| Date | 2026-11-30 |
| Status | Accepted for the end-to-end workspace implementation; implementation and acceptance gates remain `PLANNED` until verified. |
| Scope | Primary workspace navigation and user journey. Does not change the shared domain model, authorization, identity, or canonical data. |
| Decision | Present four task-first doors: **Today**, **My work**, **Community**, and **Records**. Surface domain capabilities in the context of the work and records they serve. Keep specialized/admin/analysis surfaces secondary until they provide a complete authorized workflow. |
| Authority | User selected layout B (task-first desk) and authorized proceeding with the approved end-to-end workspace design on 2026-11-30. |
| Supersedes | B1's five visible primary destinations and B15's five-item Operate navigation rail as the primary presentation for this implementation. Does not reverse B15's accepted Preact direction, Studio/Connect domain/environment semantics, or B12/B13 architecture. |
| Related | B1, B12, B13, B14, B15; historical design spec removed from the tree (git history: `docs/superpowers/specs/2026-11-30-aptlabs-end-to-end-workspace-design.md`). |

## Context

The prior five-destination navigation names modules rather than the person's immediate job. The chosen design organizes the daily journey around what a person needs to do, while retaining the underlying network, records, workbench, commons, and specialist capabilities. This is a presentation change over one shared network/kernel, not a set of persona-specific products.

## Decision details

1. **Today** is a permission-derived, server-authorized queue of actions the active person can take now.
2. **My work** presents the person's authorized commitments and the lifecycle of delivery, evidence, independent review, and acceptance.
3. **Community** presents needs, offers, people, groups, and collaboration that are explicitly visible to the active membership.
4. **Records** presents source-attributed evidence, outcomes, corrections, and disputes under server-side authorization.
5. Existing Network, Commons, Workbench, and Records capabilities remain; the first three are reached from relevant task/record context rather than retained as equal top-level doors. Specialist surfaces stay secondary until complete and truthful. There are no disabled placeholder destinations.
6. These doors do not create separate identities, roles, authority, tenant boundaries, or canonical stores. Visibility and actions derive from authenticated identity + active membership + mandate/permissions + record state. Navigation is not authorization.
7. Route contract: `/app/today`, `/app/work`, `/app/community`, `/app/records`, plus public/auth routes and `/app/setup` for first use. Routes must survive refresh and auth return safely.
8. This applies to the active React/Vite workspace delivery. B14's incremental Preact migration remains a separate decision; B18 does not authorize framework migration.
9. B15's intended environment/domain model is not silently erased. Its visible primary navigation presentation is superseded only where it conflicts with B18; any later implementation of Studio/Connect must be justified, contextual, complete, and consistent with this task-first entry.

## Consequences

- Navigation labels and URLs differ from the old five-destination rail; contextual deep links preserve access to work.
- Today must reflect real server-side tasks and permissions, not demo personas, fabricated counts, or client-side role inference.
- The active React/Vite workspace is a prototype today. B18 describes the chosen target navigation, not an already-shipped authentication or data-security capability.
- Product acceptance requires an end-to-end real workflow, robust empty/loading/error/denied states, keyboard accessibility, responsive behavior, and isolation tests; see the linked implementation spec.

## Evidence boundary

- `VERIFIED`: User selected B (task-first desk) in the visual companion and authorized the implementation direction.
- `PLANNED`: Four-door navigation, session-based identity, PostgreSQL-backed domain records, and full real-user journey described by the implementation spec.
- `UNKNOWN`: Production deployment, delivery configuration, recovery operations, backup/restore, monitoring, and operational ownership.
