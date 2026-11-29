export class BenbenApiError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
    this.name = 'BenbenApiError';
  }
}

export class BenbenApi {
  get<T>(path: string): Promise<T> {
    return this.request<T>('GET', path);
  }

  send<T>(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
    return this.request<T>(method, path, body);
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    let response: Response;
    try {
      const init: RequestInit = { method, credentials: 'same-origin', headers: body === undefined ? {} : { 'content-type': 'application/json' } };
      if (body !== undefined) init.body = JSON.stringify(body);
      response = await fetch(`/api/benbenos${path}`, init);
    } catch {
      throw new BenbenApiError(0, 'network_error');
    }
    const text = await response.text();
    let payload: { data?: T; error?: string } = {};
    if (text) {
      try { payload = JSON.parse(text) as typeof payload; }
      catch { throw new BenbenApiError(response.status, 'invalid_response'); }
    }
    if (!response.ok) throw new BenbenApiError(response.status, payload.error ?? 'internal_error');
    if (response.status === 204) return undefined as T;
    if (!('data' in payload)) throw new BenbenApiError(response.status, 'invalid_response');
    return payload.data as T;
  }
}

export const benbenApi = new BenbenApi();
