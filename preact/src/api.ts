export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
    this.name = 'ApiError';
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { ...init, credentials: 'same-origin' });
  const body = await response.json().catch(() => ({})) as { data?: T; error?: string };
  if (!response.ok) throw new ApiError(response.status, body.error ?? `request_failed_${response.status}`);
  if (!('data' in body)) throw new ApiError(response.status, 'invalid_response');
  return body.data as T;
}

export const api = {
  get: <T,>(path: string) => request<T>(path),
  post: <T,>(path: string, body: unknown) => request<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }),
};

export function describeApiError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Session expired. Sign in again.';
    if (error.status === 403) return 'Not authorized for this action.';
    if (error.status === 404) return 'Record no longer available.';
    if (error.status === 409 && error.code === 'evidence_guard') return 'Evidence below the required count.';
    if (error.status === 409) return 'Record changed. Refresh and retry.';
    if (error.code === 'signing_unconfigured') return 'Signing not configured.';
    if (error.status >= 500) return 'Service unavailable. Try again shortly.';
    return error.code.replaceAll('_', ' ');
  }
  return 'Service unavailable. Check the connection and retry.';
}
