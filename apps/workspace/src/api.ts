import type {
  BootstrapPayload,
  CommunityGraphResponse,
  CommunityResponse,
  CommunityTab,
  IntelligenceResponse,
  UndertakingDossier,
  VerifiableEvidenceBundle,
  VCVerificationResult,
} from '../shared/types';

/**
 * Client-generated UUID v4, used as the idempotency key on every mutating
 * pilot command. The server stores (actorId, endpoint, key, result) and
 * replays the stored result on a repeat call instead of re-running the
 * mutation, making retries and accidental double-clicks safe.
 */
function uuidv4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Fallback for non-secure contexts (plain HTTP on 127.0.0.1).
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  return [
    `${bytes[0].toString(16)}${bytes[1].toString(16)}${bytes[2].toString(16)}${bytes[3].toString(16)}`,
    `${bytes[4].toString(16)}${bytes[5].toString(16)}`,
    `${bytes[6].toString(16)}${bytes[7].toString(16)}`,
    `${bytes[8].toString(16)}${bytes[9].toString(16)}`,
    [
      bytes[10], bytes[11], bytes[12], bytes[13], bytes[14], bytes[15],
    ].map((b) => b.toString(16).padStart(2, '0')).join(''),
  ].join('-');
}

/** Wrap a POST body with a fresh idempotency key. */
function withKey(body: Record<string, unknown>): Record<string, unknown> {
  return { ...body, idempotencyKey: uuidv4() };
}

// Set by sign-in/session. The server requires it on unsafe requests in
// addition to the SameSite session cookie.
let csrfToken: string | null = null;

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init?.headers as Record<string, string>) ?? {}),
  };
  if (csrfToken && init?.method && init.method !== 'GET') {
    headers['X-CSRF-Token'] = csrfToken;
  }
  const res = await fetch(url, { ...init, headers });
  const data = await res.json().catch(() => ({}));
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

export interface WorkspaceSession {
  personId: string;
  displayName: string;
  email: string;
  actorId: string;
  isOperator: boolean;
  csrfToken: string;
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

export interface PilotAsset {
  id: string;
  code: string;
  name: string;
  assetType: string;
  location: string;
  availability: string;
  condition: string;
  permittedUse: string;
}

export interface PilotAllocation {
  id: string;
  assetId: string;
  undertakingId: string;
  undertakingCode: string;
  undertakingTitle: string;
  fromDate: string;
  toDate: string;
  status: string;
}

export interface PilotOrganisationDetail {
  organisation: { id: string; code: string; name: string; kind: string; jurisdiction: string; status: string };
  myRole: string;
  members: Array<{ id: string; personId: string; displayName: string; email: string; role: string; status: string }>;
  invitations: Array<{ id: string; email: string; role: string; expiresAt: string; acceptedAt: string | null }>;
  assets: PilotAsset[];
  allocations: PilotAllocation[];
}

/** The real, session-backed productive domain. No actor id is ever sent: the
 * server derives identity from the session cookie. */
export const pilot = {
  organisations() {
    return apiFetch<Array<{ id: string; code: string; name: string; kind: string; myRole: string }>>(
      '/api/pilot/organisations'
    );
  },

  organisation(id: string) {
    return apiFetch<PilotOrganisationDetail>(`/api/pilot/organisations/${encodeURIComponent(id)}`);
  },

  createOrganisation(body: { name: string; kind: string; jurisdiction: string }) {
    return apiFetch<PilotOrganisationDetail>('/api/pilot/organisations', {
      method: 'POST',
      body: JSON.stringify(withKey(body)),
    });
  },

  createAsset(organisationId: string, body: { name: string; assetType: string; location: string; permittedUse: string }) {
    return apiFetch<PilotOrganisationDetail>(
      `/api/pilot/organisations/${encodeURIComponent(organisationId)}/assets`,
      { method: 'POST', body: JSON.stringify(withKey(body)) }
    );
  },

  allocateAsset(organisationId: string, assetId: string, body: { undertakingId: string; fromDate: string; toDate: string }) {
    return apiFetch<PilotOrganisationDetail>(
      `/api/pilot/organisations/${encodeURIComponent(organisationId)}/assets/${encodeURIComponent(assetId)}/allocate`,
      { method: 'POST', body: JSON.stringify(withKey(body)) }
    );
  },

  invite(organisationId: string, body: { email: string; role: string; note: string; undertakingId?: string }) {
    return apiFetch<{ id: string; token: string; invitePath: string; expiresAt: string }>(
      `/api/pilot/organisations/${encodeURIComponent(organisationId)}/invitations`,
      { method: 'POST', body: JSON.stringify(withKey(body)) }
    );
  },

  acceptInvitation(token: string) {
    return apiFetch<Record<string, unknown>>('/api/pilot/invitations/accept', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
  },

  undertakings() {
    return apiFetch<any[]>('/api/pilot/undertakings');
  },

  undertaking(id: string) {
    return apiFetch<any>(`/api/pilot/undertakings/${encodeURIComponent(id)}`);
  },

  createUndertaking(body: Record<string, unknown>) {
    return apiFetch<any>('/api/pilot/undertakings', { method: 'POST', body: JSON.stringify(withKey(body)) });
  },

  transitionUndertaking(id: string, body: Record<string, unknown>) {
    return apiFetch<any>(`/api/pilot/undertakings/${encodeURIComponent(id)}/transition`, {
      method: 'POST',
      body: JSON.stringify(withKey(body)),
    });
  },

  addParticipant(id: string, body: { organisationId: string; role: string }) {
    return apiFetch<any>(`/api/pilot/undertakings/${encodeURIComponent(id)}/participants`, {
      method: 'POST',
      body: JSON.stringify(withKey(body)),
    });
  },

  createCommitment(id: string, body: Record<string, unknown>) {
    return apiFetch<any>(`/api/pilot/undertakings/${encodeURIComponent(id)}/commitments`, {
      method: 'POST',
      body: JSON.stringify(withKey(body)),
    });
  },

  transitionCommitment(id: string, to: string) {
    return apiFetch<any>(`/api/pilot/commitments/${encodeURIComponent(id)}/transition`, {
      method: 'POST',
      body: JSON.stringify(withKey({ to })),
    });
  },

  createWorkItem(id: string, body: Record<string, unknown>) {
    return apiFetch<any>(`/api/pilot/undertakings/${encodeURIComponent(id)}/work-items`, {
      method: 'POST',
      body: JSON.stringify(withKey(body)),
    });
  },

  transitionWorkItem(id: string, body: { to: string; blockedReason?: string }) {
    return apiFetch<any>(`/api/pilot/work-items/${encodeURIComponent(id)}/transition`, {
      method: 'POST',
      body: JSON.stringify(withKey(body)),
    });
  },

  submitEvidence(id: string, body: Record<string, unknown>) {
    return apiFetch<any>(`/api/pilot/undertakings/${encodeURIComponent(id)}/evidence`, {
      method: 'POST',
      body: JSON.stringify(withKey(body)),
    });
  },

  reviewEvidence(id: string, body: { decision: string; notes: string }) {
    return apiFetch<any>(`/api/pilot/evidence/${encodeURIComponent(id)}/review`, {
      method: 'POST',
      body: JSON.stringify(withKey(body)),
    });
  },

  today() {
    return apiFetch<any>('/api/pilot/today');
  },

  community(tab: CommunityTab) {
    return apiFetch<CommunityResponse>(`/api/pilot/community?tab=${encodeURIComponent(tab)}`);
  },

  communityGraph(maxNodes?: number) {
    const qs = maxNodes ? `?maxNodes=${encodeURIComponent(String(maxNodes))}` : '';
    return apiFetch<CommunityGraphResponse>(`/api/pilot/community/graph${qs}`);
  },

  knowledge(organisationId?: string) {
    const qs = organisationId ? `?organisationId=${encodeURIComponent(organisationId)}` : '';
    return apiFetch<import('../shared/types').PilotKnowledgeRecord[]>(`/api/pilot/knowledge${qs}`);
  },

  createKnowledge(organisationId: string, body: Record<string, unknown>) {
    return apiFetch<any[]>('/api/pilot/knowledge', {
      method: 'POST',
      body: JSON.stringify(withKey({ organisationId, ...body })),
    });
  },
};

export const api = {
  async login(email: string, password: string): Promise<LoginResult> {
    const result = await apiFetch<LoginResult>('/api/pilot/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    csrfToken = result.csrfToken;
    return result;
  },

  async guest(): Promise<LoginResult> {
    const result = await apiFetch<LoginResult>('/api/pilot/auth/guest', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    csrfToken = result.csrfToken;
    return result;
  },

  async session(): Promise<WorkspaceSession> {
    const session = await apiFetch<WorkspaceSession>('/api/auth/session');
    csrfToken = session.csrfToken;
    return session;
  },

  logout() {
    return apiFetch<{ ok: boolean }>('/api/pilot/auth/logout', { method: 'POST', body: '{}' });
  },

  bootstrap(actorId: string) {
    return apiFetch<BootstrapPayload>(`/api/bootstrap?actorId=${encodeURIComponent(actorId)}`);
  },

  getUndertaking(undertakingId: string, actorId: string) {
    return apiFetch<UndertakingDossier>(
      `/api/undertakings/${encodeURIComponent(undertakingId)}?actorId=${encodeURIComponent(actorId)}`
    );
  },

  executeCommand(
    actorId: string,
    command: string,
    payload: Record<string, unknown>,
    idempotencyKey?: string
  ) {
    return apiFetch<{ ok: boolean; command: string; result: Record<string, any> }>(
      '/api/commands/execute',
      {
        method: 'POST',
        body: JSON.stringify({
          actorId,
          command,
          payload,
          idempotencyKey: idempotencyKey ?? `${command}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        }),
      }
    );
  },

  queryNetworkReadiness(params: { capability?: string; startDate?: string; endDate?: string }) {
    const sp = new URLSearchParams();
    if (params.capability) sp.set('capability', params.capability);
    if (params.startDate) sp.set('startDate', params.startDate);
    if (params.endDate) sp.set('endDate', params.endDate);
    return apiFetch<{
      actors: any[];
      resources: any[];
      queryWindow: { start: string; end: string; capability: string };
    }>(`/api/network/readiness?${sp.toString()}`);
  },

  validateWorkflow(body: {
    stages: any[];
    transitions: any[];
    mandatoryEvidenceChecklist: string[];
  }) {
    return apiFetch<{ valid: boolean; issues: Array<{ severity: 'error' | 'warning'; message: string }> }>(
      '/api/studio/validate',
      { method: 'POST', body: JSON.stringify(body) }
    );
  },

  simulateWorkflow(body: {
    workflowId: string;
    testActorId: string;
    artifactCount: number;
    sameSubmitterAsVerifier: boolean;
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
        reasons: string[];
      }>;
    }>('/api/studio/simulate', { method: 'POST', body: JSON.stringify(body) });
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

export function loadOfflineOutbox(): OfflineFieldItem[] {
  try {
    const raw = localStorage.getItem(OFFLINE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveOfflineOutbox(items: OfflineFieldItem[]): void {
  try {
    localStorage.setItem(OFFLINE_KEY, JSON.stringify(items));
  } catch {
    // ignore quota issues
  }
}
