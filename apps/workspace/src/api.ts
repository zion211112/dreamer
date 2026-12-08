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
  if (res.status === 401 && !url.startsWith('/api/auth/')) {
    // The session cookie is gone or expired. What that means for the shell is
    // not the client's call, so the answer is announced and the shell decides.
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

export interface WorkspaceSession {
  personId: string;
  displayName: string;
  email: string;
  actorId: string;
  isOperator: boolean;
  csrfToken: string;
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

  async session(): Promise<WorkspaceSession> {
    const session = await apiFetch<WorkspaceSession>('/api/auth/session');
    csrfToken = session.csrfToken;
    return session;
  },

  logout() {
    return apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST', body: '{}' });
  },

  bootstrap(actorId: string) {
    return apiFetch<BootstrapPayload>(`/api/bootstrap?actorId=${encodeURIComponent(actorId)}`);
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
