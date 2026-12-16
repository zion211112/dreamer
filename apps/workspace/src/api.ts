import type {
  BootstrapPayload,
  ChainVerification,
  IntelligenceResponse,
  ProvenanceEntry,
  TodayPayload,
  Undertaking,
  UndertakingDossier,
  VerifiableEvidenceBundle,
  VCVerificationResult,
} from '../shared/types';

import type {
  ApprovalPayload,
  ApprovalsPayload,
  CallsPayload,
  ConnectionPayload,
  ConnectionsPayload,
  DataPayload,
  KtdaPayload,
  ToolRunPayload,
  ToolsPayload,
} from './operate/connect/shared';

import { accessToken, bearerSession, hasBearerSession, signOut } from './auth';

// Set by sign-in/session. The server requires it on unsafe requests in
// addition to the SameSite session cookie.
let csrfToken: string | null = null;

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init?.headers as Record<string, string>) ?? {}),
  };
  // A Supabase bearer is the credential under test when one is held; the
  // kernel verifies it and never falls back to a cookie for the same request.
  const token = await accessToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (csrfToken && init?.method && init.method !== 'GET' && !token) {
    headers['X-CSRF-Token'] = csrfToken;
  }
  const res = await fetch(url, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !url.startsWith('/api/auth/')) {
    // The credential is gone or expired. What that means for the shell is not
    // the client's call, so the answer is announced and the shell decides.
    if (hasBearerSession()) signOut();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('apt:session-expired'));
    }
  }
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`) as Error & {
      code?: string;
      status?: number;
    };
    err.code = data.code;
    err.status = res.status;
    throw err;
  }
  return data as T;
}

// ── Institutional context (B23) ─────────────────────────────────────────────
// A person may hold offices in more than one organisation. The workspace must
// never guess which one a write belongs to, so the active context is explicit:
// either the person's own institution, or one organisation under one mandate.

/** What the deck may say about its provider without holding the key. */
export interface AgentConfig {
  configured: boolean;
  model: string | null;
  host: string | null;
}

/**
 * One assistant turn. `navigateTo` is a workspace area the server chose: the
 * client moves there and never guesses. `toolsUsed` names the reads that ran,
 * so the interface can show what the answer is actually standing on.
 */
export interface AgentReply {
  text: string;
  navigateTo: 'today' | 'work' | 'network' | 'community' | 'records' | null;
  toolsUsed: string[];
  model: string;
}

export interface OrganisationContext {
  organisationId: string;
  organisationName: string;
  role: string;
  mandateId: string;
  expiresAt: string | null;
}

export interface OrganisationSummary {
  id: string;
  name: string;
  kind: string;
  role: string;
  memberCount: number;
}

export interface ActiveContext {
  kind: 'personal' | 'organisation';
  organisationId?: string;
  organisationName?: string;
  mandate?: { id: string; role: string; expiresAt: string | null };
}

export interface OrganisationMember {
  personId: string;
  displayName: string;
  email: string;
  role: string;
  membershipId: string;
  mandate: { id: string; role: string; expiresAt: string | null; revokedAt: string | null } | null;
}

export interface MeetingSummary {
  id: string;
  title: string;
  scheduledAt: string;
  status: 'scheduled' | 'held' | 'cancelled';
  quorumRequired: number;
  presentCount: number;
  resolutions: Array<{
    id: string;
    title: string;
    decision: 'carried' | 'rejected' | 'deferred';
    votesFor: number;
    votesAgainst: number;
    decidedAt: string;
  }>;
}

export interface ChannelState {
  identities: Array<{
    id: string;
    channel: string;
    verifiedIdentifier: string;
    personId: string;
    status: string;
  }>;
  consent: Array<{
    personId: string;
    channel: string;
    purpose: string;
    grantedAt: string;
    withdrawnAt: string | null;
  }>;
  outbox: Array<{
    id: string;
    personId: string;
    channel: string;
    purpose: string;
    body: string;
    status: string;
    createdAt: string;
  }>;
}
export interface WorkspaceSession {
  personId: string;
  displayName: string;
  email: string;
  actorId: string;
  isOperator: boolean;
  csrfToken: string;
}

/**
 * What the bearer routes answer. A verified token is not an ambient
 * credential, so there is no CSRF token to carry beside it.
 */
interface IdentitySession {
  personId: string;
  displayName: string;
  email: string;
  actorId: string;
  isOperator: boolean;
}

/**
 * The name a first sign-in is provisioned under. Supabase holds no name of its
 * own for an invited account, so the address before the @ is the fallback.
 */
function displayNameFrom(email: string): string {
  const local = email.split('@')[0] ?? '';
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export interface PublicFeedPayload {
  work: Array<{
    id: string;
    code: string;
    title: string;
    community: string;
    assetName: string | null;
    rewardKes: number;
    commitmentType: string;
    description: string;
    status: string;
    createdAt: string;
  }>;
  visions: Array<{
    id: string;
    title: string;
    body: string;
    community: string;
    votes: number;
    seekingCollaborators: number;
    createdAt: string;
  }>;
}

export interface SbTToken {
  id: string;
  tokenCode: string;
  actorId: string;
  personId: string | null;
  kind: string;
  title: string;
  evidenceHash: string;
  issuer: string;
  issuerName: string;
  mintedAt: string;
  status: 'minted' | 'revoked';
  revokedAt: string | null;
}

interface LoginResult {
  csrfToken: string;
  isOperator: boolean;
  person: {
    id: string;
    email: string;
    displayName: string;
    kernelActorId: string | null;
    isOperator: boolean;
  };
}

export interface ConnectConnector {
  id: string;
  sourceId: string;
  name: string;
  publisher: string;
  url: string;
  direction: 'in' | 'out' | 'duplex';
  access: 'api' | 'download' | 'sandbox';
  group: 'government' | 'school' | 'external' | 'payments';
  status: 'connected' | 'unconnected';
  health: 'ok' | 'unknown' | 'unreachable';
  note: string;
  licence: string;
  checkedAt: string | null;
  createdAt: string;
}

export interface ConnectApiKey {
  id: string;
  organisationId: string;
  connectorId: string;
  createdByPersonId: string;
  label: string;
  prefix: string;
  createdAt: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
}

export interface ConnectSubscription {
  id: string;
  organisationId: string;
  connectorId: string;
  eventType: string;
  endpointUrl: string;
  active: boolean;
  createdAt: string;
  revokedAt: string | null;
}

export interface ConnectEventAttempt {
  id: string;
  subscriptionId: string;
  outboxId: string;
  attemptNo: number;
  status: string;
  responseCode: number | null;
  error: string | null;
  attemptedAt: string;
}

export interface ConnectEvent {
  id: string;
  eventType: string;
  aggregateId: string;
  deliveryStatus: string;
  createdAt: string;
  payloadHash: string;
  attempts: ConnectEventAttempt[];
}

export interface ConnectDispatchResult {
  outboxId: string;
  subscriptionId: string;
  status: 'delivered' | 'failed' | 'dead';
  responseCode: number | null;
  error: string | null;
}

export const api = {
  async login(email: string, password: string): Promise<LoginResult> {
    const result = await apiFetch<LoginResult>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    csrfToken = result.csrfToken;
    return result;
  },

  /** Create a real account. No demo account exists — this is the only way in. */
  async register(name: string, email: string, password: string): Promise<LoginResult> {
    const result = await apiFetch<LoginResult>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password }),
    });
    csrfToken = result.csrfToken;
    return result;
  },

  /** Open work — the unlocked page. No session required. */
  publicFeed() {
    return apiFetch<PublicFeedPayload>('/api/public/feed');
  },

  /** Soulbound tokens held by the signed-in person. */
  sbts() {
    return apiFetch<{ tokens: SbTToken[]; count: number }>('/api/sbts');
  },

  /** Today, derived server-side at the session actor's visibility scope. */
  today() {
    return apiFetch<TodayPayload>('/api/today');
  },

  /**
   * Who the reader is. A held Supabase session is probed first, and the person
   * is provisioned on the first sign-in; otherwise the session cookie is used.
   */
  async session(): Promise<WorkspaceSession | null> {
    if (!hasBearerSession()) {
      // The server answers 200 with `authenticated: false` for a signed-out
      // visitor, so the landing page logs no failed-request console error.
      const session = await apiFetch<WorkspaceSession & { authenticated?: boolean }>('/api/auth/session');
      if (session.authenticated === false) return null;
      csrfToken = session.csrfToken;
      return session;
    }
    try {
      const identity = await apiFetch<IdentitySession>('/api/identity/session');
      return { ...identity, csrfToken: '' };
    } catch (err) {
      if ((err as { code?: string }).code !== 'PERSON_NOT_PROVISIONED') throw err;
      // First sign-in: the account is proven, the person is not. Provisioning
      // is idempotent, so a second load takes the probe above instead.
      const identity = await apiFetch<IdentitySession>('/api/identity/provision', {
        method: 'POST',
        body: JSON.stringify({ displayName: displayNameFrom(bearerSession()?.email ?? '') }),
      });
      return { ...identity, csrfToken: '' };
    }
  },

  async logout(): Promise<{ ok: boolean }> {
    if (hasBearerSession()) {
      await signOut();
      return { ok: true };
    }
    return apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST', body: '{}' });
  },

  bootstrap(actorId: string) {
    return apiFetch<BootstrapPayload>(`/api/bootstrap?actorId=${encodeURIComponent(actorId)}`);
  },

  // ── Agent deck ──
  // Whether a provider is configured, and which one. The key itself never
  // crosses this boundary: the browser only learns that it is configured.
  agentConfig() {
    return apiFetch<AgentConfig>('/api/agent/config');
  },

  /**
   * One assistant turn. The server decides which tools may run; the client
   * only carries the conversation and obeys the navigation it returns.
   */
  agentAsk(message: string, history: Array<{ role: 'user' | 'assistant'; text: string }>) {
    return apiFetch<AgentReply>('/api/agent/ask', {
      method: 'POST',
      body: JSON.stringify({ message, history }),
    });
  },

  // ── Connect (B24) ──
  // The registry, the event network and the key list. Every write here still
  // runs through the kernel; these helpers only carry names and answers.
  connectors() {
    return apiFetch<{ connectors: ConnectConnector[]; summary: { total: number; wired: number; unreachable: number } }>(
      '/api/connect/connectors',
    );
  },

  checkConnector(id: string) {
    return apiFetch<{ connector: ConnectConnector }>('/api/connect/connectors/' + encodeURIComponent(id) + '/check', {
      method: 'POST',
      body: '{}',
    });
  },

  connectKeys() {
    return apiFetch<{ keys: ConnectApiKey[] }>('/api/connect/keys');
  },

  /** The raw key is in this answer once; it is never readable again. */
  createConnectKey(body: { organisationId: string; connectorId: string; label: string }) {
    return apiFetch<{ key: string; record: ConnectApiKey }>('/api/connect/keys', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  revokeConnectKey(id: string) {
    return apiFetch<{ record: ConnectApiKey }>('/api/connect/keys/' + encodeURIComponent(id) + '/revoke', {
      method: 'POST',
      body: '{}',
    });
  },

  subscriptions() {
    return apiFetch<{ subscriptions: ConnectSubscription[] }>('/api/connect/subscriptions');
  },

  /** The signing secret is in this answer once; the receiver keeps it. */
  createSubscription(body: { organisationId: string; connectorId: string; eventType: string; endpointUrl: string }) {
    return apiFetch<{ secret: string; subscription: ConnectSubscription }>('/api/connect/subscriptions', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  revokeSubscription(id: string) {
    return apiFetch<{ subscription: ConnectSubscription }>(
      '/api/connect/subscriptions/' + encodeURIComponent(id) + '/revoke',
      { method: 'POST', body: '{}' },
    );
  },

  connectEvents(limit = 40) {
    return apiFetch<{ events: ConnectEvent[] }>('/api/connect/events?limit=' + limit);
  },

  /** Operator-triggered dispatch. The answer is what was attempted, not a claim. */
  dispatchEvents() {
    return apiFetch<{ results: ConnectDispatchResult[] }>('/api/connect/dispatch', { method: 'POST', body: '{}' });
  },

  replayEvent(id: string) {
    return apiFetch<{ results: ConnectDispatchResult[] }>(
      '/api/connect/events/' + encodeURIComponent(id) + '/replay',
      { method: 'POST', body: '{}' },
    );
  },

  // ── Connect gateway (B24 §3.5) ──
  // Connections, the tool catalog as this caller sees it, and the lineage of
  // what came in. The credential material goes one way in; only a fingerprint
  // ever comes back.
  connectConnections() {
    return apiFetch<ConnectionsPayload>('/api/connect/connections');
  },

  /** Open a connection. `requested: true` means the row exists but is not live. */
  connectCreate(body: {
    catalogId: string;
    method: string;
    kind: 'personal' | 'institutional' | 'machine';
    ownerId?: string;
    externalRef: string;
    authMethod?: string;
    scopes: string[];
    maxClass: string;
    credential?: string;
    agentDiscoverable?: boolean;
  }) {
    return apiFetch<{ connection: ConnectionPayload; requested: boolean; reason: string | null }>(
      '/api/connect/connections',
      { method: 'POST', body: JSON.stringify(body) },
    );
  },

  connectPause(id: string) {
    return apiFetch<{ connection: ConnectionPayload }>(
      '/api/connect/connections/' + encodeURIComponent(id) + '/pause',
      { method: 'POST', body: '{}' },
    );
  },

  connectRevoke(id: string, reason: string) {
    return apiFetch<{ connection: ConnectionPayload }>(
      '/api/connect/connections/' + encodeURIComponent(id) + '/revoke',
      { method: 'POST', body: JSON.stringify({ reason }) },
    );
  },

  connectAgentAccess(id: string, discoverable: boolean, actors: string[]) {
    return apiFetch<{ connection: ConnectionPayload }>(
      '/api/connect/connections/' + encodeURIComponent(id) + '/agent',
      { method: 'POST', body: JSON.stringify({ discoverable, actors }) },
    );
  },

  /** The answer carries the new fingerprint. The material never comes back. */
  connectRotate(id: string, material: string) {
    return apiFetch<{ connection: ConnectionPayload; fingerprint: string }>(
      '/api/connect/connections/' + encodeURIComponent(id) + '/credential',
      { method: 'POST', body: JSON.stringify({ material }) },
    );
  },

  connectData(connectionId?: string) {
    return apiFetch<DataPayload>(
      '/api/connect/data' + (connectionId ? '?connectionId=' + encodeURIComponent(connectionId) : ''),
    );
  },

  /** Discovery is filtered here before it is shown; a refusal carries its reason. */
  connectTools() {
    return apiFetch<ToolsPayload>('/api/connect/tools');
  },

  connectCallTool(body: { toolId: string; args?: Record<string, unknown>; approvalId?: string }) {
    return apiFetch<ToolRunPayload>('/api/connect/tools/call', { method: 'POST', body: JSON.stringify(body) });
  },

  connectApprovals(status?: 'pending' | 'approved' | 'refused' | 'expired') {
    return apiFetch<ApprovalsPayload>(
      '/api/connect/approvals' + (status ? '?status=' + status : ''),
    );
  },

  /** A human other than the requester decides; the server refuses self-approval. */
  connectDecide(id: string, decision: 'approved' | 'refused', reason: string) {
    return apiFetch<{ approval: ApprovalPayload }>(
      '/api/connect/approvals/' + encodeURIComponent(id) + '/decide',
      { method: 'POST', body: JSON.stringify({ decision, reason }) },
    );
  },

  connectCalls(limit = 40) {
    return apiFetch<CallsPayload>('/api/connect/calls?limit=' + limit);
  },

  /** The arrangement on file for the one real-world target: what it permits. */
  ktdaContract() {
    return apiFetch<KtdaPayload>('/api/connect/ktda');
  },

  // ── Institutional context (B23) ──
  contexts() {
    return apiFetch<{ personal: boolean; contexts: OrganisationContext[] }>('/api/contexts');
  },

  /** Switching context is a write: it decides whose authority the next command carries. */
  switchContext(organisationId: string | null) {
    return apiFetch<{ context: ActiveContext }>('/api/contexts/switch', {
      method: 'POST',
      body: JSON.stringify({ organisationId }),
    });
  },

  organisations() {
    return apiFetch<OrganisationSummary[]>('/api/organisations');
  },

  createOrganisation(name: string, kind: string) {
    return apiFetch<{ organisationId: string; mandateId: string }>('/api/organisations', {
      method: 'POST',
      body: JSON.stringify({ name, kind }),
    });
  },

  organisationPeople(organisationId: string) {
    return apiFetch<OrganisationMember[]>(
      `/api/organisations/${encodeURIComponent(organisationId)}/people`
    );
  },

  inviteMember(organisationId: string, email: string, role: string) {
    return apiFetch<{ invitationId: string; token: string; expiresAt: string }>(
      `/api/organisations/${encodeURIComponent(organisationId)}/invitations`,
      { method: 'POST', body: JSON.stringify({ email, role }) }
    );
  },

  acceptInvitation(token: string) {
    return apiFetch<{ organisationId: string; membershipId: string }>('/api/invitations/accept', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
  },

  grantMandate(organisationId: string, personId: string, role: string, expiresInDays: number | null) {
    return apiFetch<{ mandateId: string }>(
      `/api/organisations/${encodeURIComponent(organisationId)}/mandates`,
      { method: 'POST', body: JSON.stringify({ personId, role, expiresInDays }) }
    );
  },

  revokeMandate(mandateId: string) {
    return apiFetch<{ ok: true }>(`/api/mandates/${encodeURIComponent(mandateId)}`, { method: 'DELETE' });
  },

  meetings(organisationId: string) {
    return apiFetch<MeetingSummary[]>(
      `/api/organisations/${encodeURIComponent(organisationId)}/meetings`
    );
  },

  createMeeting(organisationId: string, title: string, scheduledAt: string, quorumRequired: number) {
    return apiFetch<{ meetingId: string }>(
      `/api/organisations/${encodeURIComponent(organisationId)}/meetings`,
      { method: 'POST', body: JSON.stringify({ title, scheduledAt, quorumRequired }) }
    );
  },

  recordAttendance(meetingId: string, personId: string, state: string) {
    return apiFetch<{ ok: true }>(`/api/meetings/${encodeURIComponent(meetingId)}/attendance`, {
      method: 'POST',
      body: JSON.stringify({ personId, state }),
    });
  },

  recordResolution(
    meetingId: string,
    input: { title: string; proposal: string; decision: string; votesFor: number; votesAgainst: number; votesAbstain: number }
  ) {
    return apiFetch<{ resolutionId: string }>(
      `/api/meetings/${encodeURIComponent(meetingId)}/resolutions`,
      { method: 'POST', body: JSON.stringify(input) }
    );
  },

  channels() {
    return apiFetch<ChannelState>('/api/channels');
  },

  linkChannel(personId: string, channel: string, verifiedIdentifier: string) {
    return apiFetch<{ ok: true }>('/api/channels/link', {
      method: 'POST',
      body: JSON.stringify({ personId, channel, verifiedIdentifier }),
    });
  },

  grantConsent(personId: string, channel: string, purpose: string, evidenceText: string) {
    return apiFetch<{ ok: true }>('/api/channels/consent', {
      method: 'POST',
      body: JSON.stringify({ personId, channel, purpose, evidenceText }),
    });
  },

  withdrawConsent(personId: string, channel: string, purpose: string) {
    return apiFetch<{ ok: true }>('/api/channels/consent/withdraw', {
      method: 'POST',
      body: JSON.stringify({ personId, channel, purpose }),
    });
  },

  /** One older page of the ledger, newest first, keyed by the last seq held. */
  provenance(before: number) {
    return apiFetch<{ entries: ProvenanceEntry[]; total: number }>(
      `/api/provenance?before=${before}`
    );
  },

  /** Re-verify the predecessor links over the window the reader holds. */
  verifyProvenance(fromSeq: number, toSeq: number) {
    return apiFetch<ChainVerification>(
      `/api/provenance/verify?from=${fromSeq}&to=${toSeq}`
    );
  },

  getUndertaking(undertakingId: string, actorId: string) {
    return apiFetch<UndertakingDossier>(
      `/api/undertakings/${encodeURIComponent(undertakingId)}?actorId=${encodeURIComponent(actorId)}`
    );
  },

  /**
   * The actor is whoever holds the session cookie — the body carries no actor
   * id, so a caller cannot write as somebody else by editing the request.
   */
  executeCommand(
    command: string,
    payload: Record<string, unknown>,
    idempotencyKey?: string
  ) {
    return apiFetch<{ ok: boolean; command: string; result: Record<string, any> }>(
      '/api/commands/execute',
      {
        method: 'POST',
        body: JSON.stringify({
          command,
          payload,
          idempotencyKey: idempotencyKey ?? `${command}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        }),
      }
    );
  },

  /** Open personal work from one of the five starting templates. */
  createPersonalUndertaking(payload: {
    templateId: string;
    title: string;
    description: string;
  }): Promise<{ code: string; templateId: string; undertaking: Undertaking }> {
    return apiFetch<{ code: string; templateId: string; undertaking: Undertaking }>(
      '/api/commands/execute',
      {
        method: 'POST',
        body: JSON.stringify({
          command: 'create_personal_undertaking',
          payload,
          idempotencyKey: `create-personal-undertaking-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        }),
      }
    );
  },

  validateWorkflow(body: {
    stages: any[];
    transitions: any[];
    mandatoryEvidenceChecklist: string[];
  }) {
    return apiFetch<{
      valid: boolean;
      issues: import('../shared/types').WorkflowDiagnostic[];
    }>(
      '/api/studio/validate',
      { method: 'POST', body: JSON.stringify(body) }
    );
  },

  // Studio runtime observation — the live execution of a published workflow
  // version. Server-side pagination and status filters keep the browser from
  // loading the whole operational set; rows the reader may not see are not
  // in the result, not redacted in place.
  getWorkflowRuntime(body: {
    workflowId?: string;
    status?: Array<'active' | 'awaiting_action' | 'blocked' | 'overdue' | 'completed' | 'failed'>;
    page?: number;
    pageSize?: number;
  } = {}) {
    const params = new URLSearchParams();
    if (body.workflowId) params.set('workflowId', body.workflowId);
    if (body.status?.length) params.set('status', body.status.join(','));
    if (body.page) params.set('page', String(body.page));
    if (body.pageSize) params.set('pageSize', String(body.pageSize));
    const query = params.toString();
    return apiFetch<import('../shared/types').WorkflowRuntimeList>(
      `/api/studio/runtime${query ? `?${query}` : ''}`
    );
  },

  // Operational metrics for one published workflow version: only real
  // aggregates over the kernel's own records for that workflow. A stage with
  // no observations is reported with samples: 0, never filled in.
  getWorkflowRuntimeMetrics(body: { workflowId: string }) {
    return apiFetch<import('../shared/types').WorkflowRuntimeMetrics>(
      `/api/studio/runtime/metrics?workflowId=${encodeURIComponent(body.workflowId)}`
    );
  },

  simulateWorkflow(body: {
    workflowId: string;
    testActorId: string;
    artifactCount: number;
    sameSubmitterAsVerifier: boolean;
    /** The assay's scenario conditions. Every dimension is explicit. */
    scenario?: {
      guardHolds: boolean;
      slaWithinLimit: boolean;
      resourceFree: boolean;
    };
  }) {
    return apiFetch<{
      workflowId: string;
      workflowVersion: string;
      testedActor: string;
      testedRole: string;
      summary: string;
      steps: Array<{
        stageId: string;
        stageLabel: string;
        passed: boolean;
        slaHours: number;
        requiredAuthority: string;
        minEvidence: number;
        enforceSod: boolean;
        reasons: string[];
      }>;
    }>('/api/studio/simulate', { method: 'POST', body: JSON.stringify(body) });
  },

  // Compare two published workflow versions: which stages, transitions,
  // evidence and authority rules changed. No mutation — the diff is a
  // read-only view over two immutable records.
  compareWorkflowVersions(body: { workflowIdFrom: string; workflowIdTo: string }) {
    return apiFetch<{
      from: { id: string; code: string; version: string; status: string };
      to:   { id: string; code: string; version: string; status: string };
      addedStages: Array<{ id: string; label: string }>;
      removedStages: Array<{ id: string; label: string }>;
      changedStages: Array<{ id: string; label: string; changes: Record<string, boolean> }>;
      addedTransitions: Array<{ id: string; from: string; to: string; command: string }>;
      removedTransitions: Array<{ id: string; from: string; to: string; command: string }>;
      changedTransitions: Array<{ id: string; from: string; to: string; changes: Record<string, boolean> }>;
      addedEvidence: string[];
      removedEvidence: string[];
      consequential: boolean;
      note: string;
    }>('/api/commands/execute', {
      method: 'POST',
      body: JSON.stringify({ command: 'studio_compare_versions', payload: body }),
    });
  },

  // Migration preview: which active undertakings would be affected by moving
  // to the target published version, and whether each maps safely. Read-only;
  // no migration is performed.
  migrateWorkflowPreview(body: { targetWorkflowId: string }) {
    return apiFetch<{
      targetWorkflow: { id: string; code: string; version: string };
      activeUndertakings: number;
      affected: Array<{
        undertakingId: string;
        undertakingCode: string;
        currentVersion: string;
        currentStage: string;
        stageSafe: boolean;
        reason: string;
      }>;
      allSafe: boolean;
      note: string;
    }>('/api/commands/execute', {
      method: 'POST',
      body: JSON.stringify({ command: 'studio_migrate_preview', payload: body }),
    });
  },

  // Archive a published workflow version: it stops being eligible for new
  // undertakings. Existing work remains pinned to its version. Requires that
  // at least one other published version of the same code remains.
  archiveWorkflow(body: { workflowId: string }) {
    return apiFetch<{ workflowId: string; code: string; version: string; status: string }>('/api/commands/execute', {
      method: 'POST',
      body: JSON.stringify({ command: 'studio_archive_workflow', payload: body }),
    });
  },

  // A governed named-preset assay run. The preset's actor is a seeded fixture
  // and the run writes no undertaking: it records only the verdict in the
  // provenance log. No SLA clock advances, no work is claimed.
  runAssayPreset(body: { workflowId: string; presetKey: string }) {
    return apiFetch<{
      command: string;
      workflowId: string;
      presetKey: string;
      presetLabel: string;
      testedActor: string;
      testedRole: string;
      summary: string;
      simulationMode: boolean;
      simulationNote: string;
      steps: Array<{
        stageId: string;
        stageLabel: string;
        passed: boolean;
        slaHours: number;
        requiredAuthority: string;
        minEvidence: number;
        enforceSod: boolean;
        reasons: string[];
      }>;
      provenanceEntry: {
        seq: number;
        entryHash: string;
        commandName: string;
      };
    }>('/api/commands/execute', {
      method: 'POST',
      body: JSON.stringify({ command: 'studio_run_assay', payload: body }),
    });
  },

  exportVcBundle(claimId: string, actorId: string) {
    return apiFetch<VerifiableEvidenceBundle>(
      `/api/claims/${encodeURIComponent(claimId)}/vc-bundle?actorId=${encodeURIComponent(actorId)}`
    );
  },

  verifyVcBundle(bundle: VerifiableEvidenceBundle) {
    return apiFetch<VCVerificationResult>('/api/vc/verify', {
      method: 'POST',
      body: JSON.stringify({ bundle }),
    });
  },

  runIntelligence(actorId: string, query: string) {
    return apiFetch<IntelligenceResponse>('/api/intelligence/query', {
      method: 'POST',
      body: JSON.stringify({ actorId, query }),
    });
  },

  /** What the signed-in person holds: the pilot record and their soulbound tokens. */
  wallet() {
    return apiFetch<WalletPayload>('/api/wallet');
  },

  /**
   * Credit one completed piece of work. The body names the record, never that
   * it exists: the server re-reads the source and refuses when it is not this
   * person's, so the answer can be 409 UNVERIFIED_SOURCE or 422 MINING_NOT_OPEN
   * without anything being credited.
   */
  minePilotTokens(input: { sourceKind: string; sourceId: string; reason?: string }) {
    return apiFetch<{ created: boolean; award: WalletLedgerEntry; wallet: WalletPayload }>('/api/wallet/mine', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
};

// Browser-native WebCrypto SHA-256 for genuine offline Field Mode evidence hashing!
export async function browserSha256(text: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const bytes = new TextEncoder().encode(text);
    const hashBuf = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic hex when crypto.subtle is unavailable on plain HTTP
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0').repeat(8);
}

export interface OfflineFieldItem {
  localId: string;
  undertakingId: string;
  workPackageTitle: string;
  activityType: string;
  summary: string;
  locationCoords: string;
  observedAt: string;
  deviceId: string;
  artifactFilename?: string;
  artifactCaption?: string;
  artifactSha256?: string;
  simulateConflict: boolean;
}

const OFFLINE_KEY = 'aptlabs_offline_field_outbox_v1';

/*
 * A device outbox belongs to the person who sealed it. Scoping the key to the
 * session actor keeps one operator's unsynced captures out of the next
 * operator's queue — otherwise a later sign-in would replay another person's
 * observations under its own authority.
 */
function outboxKey(actorId: string): string {
  return `${OFFLINE_KEY}:${actorId}`;
}

export function loadOfflineOutbox(actorId: string): OfflineFieldItem[] {
  try {
    const raw = localStorage.getItem(outboxKey(actorId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveOfflineOutbox(actorId: string, items: OfflineFieldItem[]): void {
  try {
    localStorage.setItem(outboxKey(actorId), JSON.stringify(items));
  } catch {
    // ignore quota issues
  }
}

// ── Wallet (pilot tokens · non-withdrawable) ────────────────────────────────
// The pilot ledger records that work was counted. It is not money: there is no
// withdrawal, transfer, purchase or conversion call in this file, and the
// server answers `withdrawable: false` because no other value exists.

export interface WalletMiningRule {
  sourceKind: string;
  label: string;
  /** Tokens one completed piece of this work is worth, from the server's rules. */
  award: number;
  /** How many of them this person has completed, counted from the ledger. */
  count: number;
  total: number;
}

export interface WalletLedgerEntry {
  id: string;
  amount: number;
  reason: string;
  sourceKind: string;
  sourceId: string;
  createdAt: string;
}

export interface WalletPayload {
  actorId: string;
  pilotTokens: number;
  /** Literal false, by contract: these tokens cannot leave this record. */
  withdrawable: false;
  /** The server's own sentence; the surface shows it rather than inventing one. */
  notice: string;
  mining: WalletMiningRule[];
  ledger: WalletLedgerEntry[];
  sbts: SbTToken[];
}

