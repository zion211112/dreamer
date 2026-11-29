import { afterEach, describe, expect, it, vi } from 'vitest';
import { BenbenApi, BenbenApiError } from './api';

describe('Benben same-origin API boundary', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reads the data envelope with same-origin cookies', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [{ id: 'learner-1' }] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const api = new BenbenApi();

    await expect(api.get('/learners')).resolves.toEqual([{ id: 'learner-1' }]);
    expect(fetchMock).toHaveBeenCalledWith('/api/benbenos/learners', { method: 'GET', credentials: 'same-origin', headers: {} });
  });

  it('sends typed mutations as same-origin JSON', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: { id: 'learner-1' } }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    const api = new BenbenApi();

    await api.send('POST', '/learners', { admissionNo: 'A-1' });
    expect(fetchMock).toHaveBeenCalledWith('/api/benbenos/learners', {
      method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: '{"admissionNo":"A-1"}',
    });
  });

  it('preserves the server status and code for denied operations', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'school_selection_required' }), { status: 400 })));
    await expect(new BenbenApi().get('/me')).rejects.toMatchObject({ status: 400, code: 'school_selection_required' });
  });

  it('returns undefined for a successful empty response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
    await expect(new BenbenApi().send('DELETE', '/assignments/a1')).resolves.toBeUndefined();
  });

  it('normalizes network and malformed response failures', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    await expect(new BenbenApi().get('/me')).rejects.toMatchObject({ status: 0, code: 'network_error' });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('not json', { status: 200 })));
    await expect(new BenbenApi().get('/me')).rejects.toMatchObject({ status: 200, code: 'invalid_response' });
    expect(new BenbenApiError(400, 'invalid_response')).toBeInstanceOf(Error);
  });
});
