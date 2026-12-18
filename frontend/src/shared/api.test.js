import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('API client', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllGlobals();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('attaches the bearer token and sends cookies for refresh', async () => {
    const apiModule = await import('./api.js');
    const configModule = await import('./config.js');
    apiModule.setAccessToken('token-1');

    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(200, { success: true, data: { orders: [{ id: 'o1' }] } }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const res = await apiModule.api.get('/api/v1/orders?limit=1');

    expect(res.data.orders).toEqual([{ id: 'o1' }]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe(`${configModule.API_URL}/api/v1/orders?limit=1`);
    expect(options.headers.Authorization).toBe('Bearer token-1');
    expect(options.credentials).toBe('include');
  });

  it('single-flights refresh when parallel requests receive 401', async () => {
    const apiModule = await import('./api.js');
    apiModule.setAccessToken('old-token');

    const fetchMock = vi.fn(async (url, options = {}) => {
      if (url.endsWith('/api/v1/auth/refresh')) {
        return jsonResponse(200, {
          success: true,
          data: {
            user: { id: 'u1', role: 'customer' },
            accessToken: 'new-token',
          },
        });
      }

      if (url.endsWith('/api/v1/orders')) {
        if (options.headers?.Authorization === 'Bearer new-token') {
          return jsonResponse(200, { success: true, data: { orders: [{ id: 'o1' }] } });
        }
        return jsonResponse(401, {
          success: false,
          error: { code: 'ACCESS_TOKEN_EXPIRED', message: 'Access token has expired' },
        });
      }

      throw new Error(`Unexpected fetch URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const [first, second] = await Promise.all([
      apiModule.api.get('/api/v1/orders'),
      apiModule.api.get('/api/v1/orders'),
    ]);

    expect(first.data.orders[0].id).toBe('o1');
    expect(second.data.orders[0].id).toBe('o1');
    expect(apiModule.getAccessToken()).toBe('new-token');

    const refreshCalls = fetchMock.mock.calls.filter(([url]) =>
      url.endsWith('/api/v1/auth/refresh'),
    );
    expect(refreshCalls).toHaveLength(1);
    expect(refreshCalls[0][1]).toMatchObject({
      method: 'POST',
      credentials: 'include',
    });

    const orderCalls = fetchMock.mock.calls.filter(([url]) => url.endsWith('/api/v1/orders'));
    expect(orderCalls).toHaveLength(4);
  });

  it('clears the token and notifies the auth failure handler when refresh fails', async () => {
    const apiModule = await import('./api.js');
    apiModule.setAccessToken('old-token');
    const onAuthFailure = vi.fn();
    apiModule.setAuthFailureHandler(onAuthFailure);

    const fetchMock = vi.fn(async (url) => {
      if (url.endsWith('/api/v1/auth/refresh')) {
        return jsonResponse(401, {
          success: false,
          error: { code: 'INVALID_REFRESH_TOKEN', message: 'Refresh token is invalid' },
        });
      }
      return jsonResponse(401, {
        success: false,
        error: { code: 'ACCESS_TOKEN_EXPIRED', message: 'Access token has expired' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const error = await apiModule.api.get('/api/v1/orders').catch((caught) => caught);

    expect(error).toBeInstanceOf(apiModule.ApiError);
    expect(error.status).toBe(401);
    expect(error.code).toBe('INVALID_REFRESH_TOKEN');
    expect(apiModule.getAccessToken()).toBeNull();
    expect(onAuthFailure).toHaveBeenCalledTimes(1);
  });

  it('does not attempt a token refresh for login failures', async () => {
    const apiModule = await import('./api.js');
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(401, {
        success: false,
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      apiModule.loginAccount({ email: 'user@example.com', password: 'wrong-password' }),
    ).rejects.toMatchObject({
      status: 401,
      code: 'INVALID_CREDENTIALS',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/api\/v1\/auth\/login$/);
  });

  it('turns validation details into a readable message', async () => {
    const apiModule = await import('./api.js');

    expect(apiModule.describeApiError(null)).toBe('Something went wrong. Please try again.');
    expect(
      apiModule.describeApiError({
        message: 'Validation failed',
        details: [{ message: 'Email is invalid' }, { message: 'Password is too short' }],
      }),
    ).toBe('Validation failed: Email is invalid Password is too short');
  });
});
