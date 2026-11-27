import { canonicalJson, sha256Hex } from './canonical';

/**
 * Canonical work-report hash anchor (docs/design/undertaking-state-axes.md §5).
 *
 * The hash proves integrity of the covered content — that the report has not
 * been altered since recording. It is never evidence that the underlying claim
 * is true (charter A5): truth assessment lives in the report's evidence
 * standing, carried by the review decision.
 *
 * The payload is serialized canonically — keys sorted, no incidental
 * whitespace — so the Phase 6 verifier can recompute the same digest from the
 * stored row alone. `createdAt` MUST be the server-generated instant passed in
 * as a fixed ISO-8601 UTC string (e.g. `2026-11-27T20:15:00.000Z`); the caller
 * supplies it explicitly rather than relying on the database `defaultNow()`,
 * so the hashed value round-trips exactly through the timestamptz column.
 */
export interface CanonicalReportPayload {
  undertakingId: string;
  authorPersonId: string;
  report: string;
  /** ISO-8601 UTC string fixed at insert. */
  createdAt: string;
}

const KEY_ORDER = ['authorPersonId', 'createdAt', 'report', 'undertakingId'] as const;

export function canonicalReportJson(payload: CanonicalReportPayload): string {
  return canonicalJson(Object.fromEntries(KEY_ORDER.map((key) => [key, payload[key]])));
}

export function computeReportHash(payload: CanonicalReportPayload): string {
  return sha256Hex(canonicalReportJson(payload));
}

/** Evidence artifact digest (Phase 5): sha256 over the canonical artifact content. */
export function computeArtifactHash(input: { label: string; kind: string; summary: string; capturedAt: string }): string {
  return sha256Hex({ capturedAt: input.capturedAt, kind: input.kind, label: input.label, summary: input.summary });
}
