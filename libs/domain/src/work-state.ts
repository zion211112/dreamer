/**
 * @apt-labs/domain — four-axis work state (Phase 2)
 *
 * Axis transitions for the four-axis undertaking model defined in
 * `docs/design/undertaking-state-axes.md`:
 *   1. Lifecycle  (open | active | closed) — stored on undertakings, moved by
 *      `statusAfterAcceptance` / `statusAfterClose` in `./undertaking-policy.ts`.
 *   2. Maturity   (planned | prototype | operational | retired) — stored on
 *      undertakings, server-set only, moved by the functions below.
 *   3. Evidence standing (unassessed | reported | supported | verified |
 *      disputed | rejected | expired) — stored per work report; Phase 2
 *      reachable set is { reported, supported, disputed }, moved
 *      deterministically by the appended review decision.
 *   4. Access classification — derived from record type and membership, never
 *      stored in Phase 2.
 *
 * Vocabulary comes from `@apt-labs/ontology` (MATURITY, EVIDENCE_STANDING).
 * Transitions here are pure and server-side: clients render them, never drive
 * them. Every applied transition must be paired with an append-only audit
 * event by the caller. No transition fires on close: close is conclusion, not
 * supersession (review round 1, Q1).
 */

import { EVIDENCE_STANDING, MATURITY, type EvidenceStanding, type Maturity } from '@apt-labs/ontology';
import type { ReviewDecision } from './undertaking-policy';

export type UndertakingMaturity = Maturity;
export type WorkReportStanding = EvidenceStanding;

export const WORK_MATURITY = MATURITY;
export const WORK_STANDING = EVIDENCE_STANDING;

/**
 * First accepted offer makes the work real but unverified. `planned` is the
 * only value that may advance to `prototype`; an already-real undertaking
 * keeps its maturity (idempotent replay of the same acceptance event).
 */
export function maturityAfterAcceptance(current: UndertakingMaturity): UndertakingMaturity {
  return current === WORK_MATURITY.PLANNED ? WORK_MATURITY.PROTOTYPE : current;
}

/**
 * An accepted review makes one report's claim supported; that is the first
 * assessment that shows the delivered work functioning. Only `prototype`
 * advances to `operational` — `planned → operational` is forbidden (skips
 * assessment, mirroring the evidence spec's `unassessed → verified` ban).
 */
export function maturityAfterSupportedReport(current: UndertakingMaturity): UndertakingMaturity {
  return current === WORK_MATURITY.PROTOTYPE ? WORK_MATURITY.OPERATIONAL : current;
}

/**
 * The report standing is a deterministic function of the appended review
 * decision (`needs_revision` leaves the report at `reported`: the review row
 * itself is the record of what must change). One review per report, so each
 * transition fires at most once. `verified` requires the formal-verification
 * machinery and is out of Phase 2 scope.
 */
export function standingAfterReview(decision: ReviewDecision): WorkReportStanding {
  switch (decision) {
    case 'accepted': return WORK_STANDING.SUPPORTED;
    case 'disputed': return WORK_STANDING.DISPUTED;
    case 'needs_revision': return WORK_STANDING.REPORTED;
  }
}
