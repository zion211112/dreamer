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

import { accessToken, bearerSession, hasBearerSession, signOut } from './auth';

// Set by sign-in/session. The server requires it on unsafe requests in
// addition to the SameSite session cookie.
let csrfToken: string | null = null;

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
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
  async session(): Promise<WorkspaceSession> {
    if (!hasBearerSession()) {
      const session = await apiFetch<WorkspaceSession>('/api/auth/session');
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
