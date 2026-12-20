import { describe, expect, it, vi, beforeEach } from 'vitest';
import { ApiError, describeApiError, setAccessToken, clearAccessToken, apiRequest } from './api.js';

describe('describeApiError', () => {
  it('maps 401 to server message', () => {
    expect(describeApiError(new ApiError({ status: 401, code: 'UNAUTHORIZED', message: 'Session expired' }))).toBe('Session expired');
  });
  it('maps 403 to server message', () => {
    expect(describeApiError(new ApiError({ status: 403, code: 'FORBIDDEN', message: 'Admins only' }))).toBe('Admins only');
  });
  it('maps 422 to server message', () => {
    expect(describeApiError(new ApiError({ status: 422, code: 'VALIDATION_ERROR', message: 'Invalid body' }))).toBe('Invalid body');
  });
  it('maps 409 to server message', () => {
    expect(describeApiError(new ApiError({ status: 409, code: 'CONFLICT', message: 'Driver already assigned' }))).toBe('Driver already assigned');
  });
});

describe('apiRequest auth header', () => {
  beforeEach(() => { clearAccessToken(); vi.restoreAllMocks(); });
  it('adds Authorization header when token is set', async () => {
    setAccessToken('test-token');
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true, status: 200,
      text: async () => JSON.stringify({ success: true, data: { ok: true } }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const body = await apiRequest('/api/v1/admin/orders', { method: 'GET', auth: true, skipAuthRefresh: true });
    expect(body.success).toBe(true);
    const [, options] = fetchMock.mock.calls[0];
    expect(options.headers.Authorization).toBe('Bearer test-token');
  });
});