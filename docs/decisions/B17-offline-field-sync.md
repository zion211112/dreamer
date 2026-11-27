# B17 — Offline field capture and explicit sync conflict adjudication

**Status:** Accepted (2026-11-27) · **Gates:** B14 point 7 (offline sync forbidden without a
decision) · **Source logic:** prototype distillation item 7
(`docs/design/workspace-kernel-distillation.md`).

## Decision

1. **Bi-temporal by construction.** Every field-captured record carries `observed_at` (device
   clock, when the work was seen), `device_id` (capture origin), and `synced_at` (server
   receipt). The device capture text is stored verbatim (`device_summary`); the server-visible
   `summary` may differ only through an explicit resolution.
2. **The server never merges silently.** A synced item conflicts when an activity already exists
   for the same undertaking and work package, recorded by a *different* device after the item's
   `observed_at`. Conflicts are a state (`conflict`), not an error: the item lands, flagged.
3. **Explicit adjudication.** A managing role resolves each conflict exactly once with
   `adopt_field` or `adopt_server` plus a note; the choice, actor, and note are audited. The
   device capture is never destroyed in either outcome.
4. **Batch endpoint.** `POST /api/undertakings/:id/field-sync` accepts a batch of offline items
   from an accepted participant; per-item results (`synced | conflict | duplicate`) are returned
   so the client can clear its outbox selectively. Duplicates (same device, same observed_at,
   same summary) are idempotent no-ops.
5. **No offline auth.** Offline capture queues locally on the device; nothing is authorized
   offline. Every sync call runs the normal server session + participation checks.

## Consequences

- Conflicts surface in the undertaking detail as an explicit adjudication queue for managing
  roles — same visual grammar as the review queue, not a hidden merge.
- `field_activities` is a new table; it does not overload `work_reports` (a field observation is
  not a delivery claim and carries no evidence standing).
- The client outbox format is `[{ summary, workPackageTitle, observedAt, deviceId }]` —
  append-only, replayable.
