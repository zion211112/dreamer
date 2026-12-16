import { useEffect, useRef, useState } from 'react';
import { apiFetch, type OrganisationContext } from '../../api';

/**
 * What every Connect view shares: one read hook and the payload shapes it
 * returns. Each view owns its own reads, so a view can be finished, tested and
 * changed without touching the others.
 */

export type Live<T> =
  | { state: 'reading' }
  | { state: 'ok'; data: T; at: number }
  | { state: 'error'; message: string };

/**
 * One read with the three states a view may show. The timeout is a guard: a
 * source that hangs must not hold a section open. `reload` re-runs the read.
 */
export function useRead<T>(
  path: string,
  options: { timeoutMs?: number; enabled?: boolean } = {},
): [Live<T>, () => void] {
  const { timeoutMs = 10_000, enabled = true } = options;
  const [live, setLive] = useState<Live<T>>({ state: 'reading' });
  const [round, setRound] = useState(0);
  const lastGood = useRef<{ path: string; data: T; at: number } | null>(null);
  const lastRun = useRef(0);

  useEffect(() => {
    if (!enabled) {
      setLive({ state: 'reading' });
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    let active = true;
    lastRun.current = Date.now();
    // A refresh keeps the last good payload on screen; only a first read (or
    // a changed path) shows the skeleton. No blank flash between polls.
    const held = lastGood.current;
    if (held && held.path === path) {
      setLive({ state: 'ok', data: held.data, at: held.at });
    } else {
      lastGood.current = null;
      setLive({ state: 'reading' });
    }
    // One transport for every view: bearer token, CSRF, abort and the shared
    // 401 session-expired event all come from apiFetch, never a raw fetch.
    apiFetch<T>(path, { signal: controller.signal })
      .then((data) => {
        if (!active) return;
        const at = Date.now();
        lastGood.current = { path, data, at };
        setLive({ state: 'ok', data, at });
      })
      .catch((err: unknown) => {
        if (!active) return;
        const aborted = err instanceof DOMException && err.name === 'AbortError';
        setLive({
          state: 'error',
          message: aborted ? 'no answer in time' : err instanceof Error ? err.message : 'no answer',
        });
      })
      .finally(() => window.clearTimeout(timer));
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [path, round, timeoutMs, enabled]);

  // Liveness: re-read on focus and every 30s while the tab is visible.
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastRun.current < 10_000) return;
      setRound((n) => n + 1);
    };
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [enabled]);

  return [live, () => setRound((n) => n + 1)];
}

export function plural(n: number, one: string): string {
  return n + ' ' + one + (n === 1 ? '' : 's');
}

export function calm(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/* ---------- payload shapes ---------- */

export type ConnectorGroup = 'government' | 'school' | 'external' | 'payments';
export type ConnectorDirection = 'in' | 'out' | 'duplex';
export type ConnectorHealth = 'ok' | 'unknown' | 'unreachable';

export interface ContextsPayload {
  personal: boolean;
  contexts: OrganisationContext[];
}

export interface SdgPayload {
  status: 'connected' | 'unreachable';
  area: string;
  fetchedAt: string;
  observations: { indicatorId: string }[];
  error: string | null;
}

export interface ConnectorsPayload {
  connectors: import('../../api').ConnectConnector[];
  summary: { total: number; wired: number; unreachable: number };
}

export interface EventsPayload {
  events: import('../../api').ConnectEvent[];
}

export interface SubscriptionsPayload {
  subscriptions: import('../../api').ConnectSubscription[];
}

export interface KeysPayload {
  keys: import('../../api').ConnectApiKey[];
}

/* ---------- the words a view puts on a machine fact ---------- */

export const GROUP_LABEL: Record<ConnectorGroup, string> = {
  government: 'Government data',
  school: 'School systems',
  external: 'External platforms',
  payments: 'Payments',
};

export const DIRECTION_LABEL: Record<ConnectorDirection, string> = {
  in: 'reads in',
  out: 'sends out',
  duplex: 'both ways',
};

export const HEALTH_LABEL: Record<ConnectorHealth, string> = {
  ok: 'ok',
  unknown: 'not tested',
  unreachable: 'unreachable',
};

export const ACCESS_LABEL: Record<import('../../api').ConnectConnector['access'], string> = {
  api: 'API',
  download: 'Download',
  sandbox: 'Sandbox',
};

/* ---------- the gateway payloads ---------- */

export type ToolClass = 'read' | 'draft' | 'write' | 'consequential';
export type OwnerKind = 'personal' | 'institutional' | 'machine';
export type Evidence = 'prototype' | 'documented' | 'requested';
export type LifecycleStatus = 'requested' | 'provisioned' | 'active' | 'paused' | 'revoked';

export interface CatalogToolPayload {
  id: string;
  label: string;
  class: ToolClass;
  scopes: string[];
  confirmation: 'none' | 'human';
  wired: boolean;
  note: string;
}

export interface CatalogEntryPayload {
  id: string;
  provider: string;
  methods: string[];
  capabilities: string[];
  auth: string[];
  data: string[];
  reads: boolean;
  writes: boolean;
  permissions: string[];
  ownerKinds: OwnerKind[];
  evidence: Evidence;
  status: 'wired' | 'not wired' | 'awaiting arrangement';
  endpoint: string;
  limitations: string[];
  tools: CatalogToolPayload[];
}

export interface AdapterPayload {
  method: string;
  label: string;
  wired: boolean;
  auth: string[];
  reads: boolean;
  writes: boolean;
  contract: string;
  limits: string[];
}

export interface CatalogPayload {
  entries: CatalogEntryPayload[];
  adapters: AdapterPayload[];
  summary: { total: number; wired: number; documented: number; requested: number; adaptersWired: number };
}

export interface ConnectionPayload {
  id: string;
  catalogId: string;
  provider: string;
  method: string;
  kind: OwnerKind;
  ownerId: string;
  ownerLabel: string;
  externalRef: string;
  authMethod: string;
  credentialRef: string | null;
  credentialFingerprint: string | null;
  scopes: string[];
  maxClass: ToolClass;
  mappingVersion: number;
  syncMode: string;
  syncCursor: string | null;
  syncIntervalMin: number | null;
  lastSyncAt: string | null;
  lastSyncStatus: string | null;
  agentDiscoverable: boolean;
  agentActors: string[];
  status: LifecycleStatus;
  createdByPersonId: string;
  approvedByPersonId: string | null;
  createdAt: string;
  updatedAt: string;
  revokedAt: string | null;
  freshnessMinutes: number | null;
}

export interface AuditPayload {
  id: string;
  connectionId: string;
  action: string;
  actorPersonId: string | null;
  detail: string;
  at: string;
}

export interface ConnectionsPayload {
  connections: ConnectionPayload[];
  audit: AuditPayload[];
}

export interface SyncRunPayload {
  id: string;
  connectionId: string;
  toolId: string | null;
  status: string;
  rowsRead: number;
  rowsNew: number;
  rowsDuplicate: number;
  rowsConflict: number;
  cursorBefore: string | null;
  cursorAfter: string | null;
  schemaVersion: number;
  transformVersion: string;
  note: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface MappingPayload {
  id: string;
  connectionId: string;
  externalRef: string;
  externalTs: string | null;
  internalEntity: string;
  internalRef: string;
  retrievedAt: string;
  mappedAt: string;
  transformVersion: string;
}

export interface DataPayload {
  runs: SyncRunPayload[];
  mappings: MappingPayload[];
  connections: ConnectionPayload[];
}

export interface ToolPayload extends CatalogToolPayload {
  connectionId: string;
  provider: string;
  heldScopes: string[];
  maxClass: ToolClass;
  available: boolean;
  refusal: string | null;
  freshnessMinutes: number | null;
}

export interface ToolsPayload {
  tools: ToolPayload[];
  refused: Array<{ connectionId: string; provider: string; reason: string }>;
  connections: number;
}

export interface ApprovalPayload {
  id: string;
  toolId: string;
  connectionId: string;
  requestedByPersonId: string;
  payloadHash: string;
  status: 'pending' | 'approved' | 'refused' | 'expired';
  decidedByPersonId: string | null;
  decisionReason: string | null;
  expiresAt: string;
  createdAt: string;
  decidedAt: string | null;
}

export interface ToolCallPayload {
  id: string;
  toolId: string;
  connectionId: string;
  toolClass: string;
  actorPersonId: string | null;
  actorKind: string;
  status: string;
  code: string | null;
  message: string | null;
  approvalId: string | null;
  resultRef: string | null;
  durationMs: number | null;
  createdAt: string;
}

/** What one run of a tool answered. `result` stays unnamed: the shape is the
 *  executor's, and a view shows what it can cite, never invents fields. */
export interface ToolRunPayload {
  status: 'executed' | 'awaiting_approval' | 'refused';
  callId: string;
  toolId: string;
  toolClass: ToolClass;
  code: string | null;
  message: string | null;
  approvalId: string | null;
  result: unknown;
  durationMs: number;
}

export interface CallsPayload {
  calls: ToolCallPayload[];
}

export interface ApprovalsPayload {
  approvals: ApprovalPayload[];
}

export interface KtdaDomainPayload {
  id: string;
  label: string;
  fields: string[];
  personal: boolean;
  inSample: boolean;
}

export interface KtdaPayload {
  contract: {
    provider: string;
    publicApi: boolean;
    arrangement: string;
    transports: string[];
    writeBack: boolean;
    domains: KtdaDomainPayload[];
  };
}

/* ---------- labels ---------- */

export const CLASS_LABEL: Record<ToolClass, string> = {
  read: 'read',
  draft: 'draft',
  write: 'write',
  consequential: 'consequential',
};

export const EVIDENCE_LABEL: Record<Evidence, string> = {
  prototype: 'prototype',
  documented: 'documented',
  requested: 'requested',
};

export const KIND_LABEL: Record<OwnerKind, string> = {
  personal: 'personal',
  institutional: 'institutional',
  machine: 'machine',
};

export const STATUS_LABEL: Record<LifecycleStatus, string> = {
  requested: 'requested',
  provisioned: 'provisioned',
  active: 'active',
  paused: 'paused',
  revoked: 'revoked',
};
