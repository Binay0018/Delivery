import { API_URL } from './config.js';

/**
 * In-memory token store + fetch wrapper.
 *
 * The access token is intentionally kept in memory (never localStorage) so an
 * XSS bug cannot read a long-lived credential. The HttpOnly refresh cookie is
 * sent with `credentials: "include"`, and refresh is single-flighted so
 * parallel 401s do not look like refresh-token replay to the API.
 */
let accessToken = null;
let refreshPromise = null;
let authFailureHandler = null;

export class ApiError extends Error {
  constructor({ status = 0, code = 'REQUEST_FAILED', message = 'Request failed', details, body }) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.body = body;
  }
}

export function describeApiError(error) {
  if (!error?.message) return 'Something went wrong. Please try again.';

  const details = Array.isArray(error.details)
    ? error.details
        .map((detail) => detail?.message)
        .filter(Boolean)
        .join(' ')
    : '';

  return details ? `${error.message}: ${details}` : error.message;
}

export function setAccessToken(token) {
  accessToken = token || null;
}

export function getAccessToken() {
  return accessToken;
}

export function clearAccessToken() {
  accessToken = null;
}

export function setAuthFailureHandler(handler) {
  authFailureHandler = typeof handler === 'function' ? handler : null;
}

async function parseResponse(res) {
  const text = await res.text();
  if (!text) return null;

  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

function errorFromResponse(res, body) {
  return new ApiError({
    status: res.status,
    code: body?.error?.code || `HTTP_${res.status}`,
    message: body?.error?.message || `Request failed with status ${res.status}`,
    details: body?.error?.details,
    body,
  });
}

export async function refreshAccessToken() {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    const res = await fetch(`${API_URL}/api/v1/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
    const body = await parseResponse(res);

    if (!res.ok) {
      clearAccessToken();
      throw errorFromResponse(res, body);
    }

    setAccessToken(body?.data?.accessToken ?? null);
    return body.data;
  })();

  try {
    return await refreshPromise;
  } finally {
    refreshPromise = null;
  }
}

const _idemKeys = new Map();

export function makeIdempotencyKey(prefix = 'action') {
  const rand = (globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36));
  return `${prefix}_${rand}`;
}

export function getOrCreateIdempotencyKey(action, prefix = action) {
  if (!_idemKeys.has(action)) _idemKeys.set(action, makeIdempotencyKey(prefix));
  return _idemKeys.get(action);
}

export function clearIdempotencyKey(action) {
  _idemKeys.delete(action);
}

async function performRequest(path, { method, body, auth, idempotencyKey }) {
  const headers = { Accept: 'application/json' };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (idempotencyKey) {
    headers['Idempotency-Key'] = idempotencyKey;
  }

  const token = getAccessToken();
  if (auth && token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_URL}${path}`, {
    method,
    credentials: 'include',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const parsed = await parseResponse(res);

  return { res, body: parsed };
}

export async function apiRequest(
  path,
  { method = 'GET', body, auth = true, skipAuthRefresh = false, retry = true, idempotencyKey } = {},
) {
  // If the in-memory access token is empty (for example after a hot reload),
  // try restoring the session from the HttpOnly cookie first.
  if (auth && !skipAuthRefresh && !getAccessToken()) {
    try {
      await refreshAccessToken();
    } catch {
      // Continue without a token; the request will return 401 and be handled below.
    }
  }

  const { res, body: parsed } = await performRequest(path, { method, body, auth, idempotencyKey });

  if (
    res.status === 401 &&
    auth &&
    !skipAuthRefresh &&
    retry
  ) {
    try {
      await refreshAccessToken();
    } catch (error) {
      clearAccessToken();
      if (authFailureHandler) authFailureHandler(error);
      throw error;
    }

    return apiRequest(path, {
      method,
      body,
      auth,
      skipAuthRefresh,
      retry: false,
      idempotencyKey,
    });
  }

  if (!res.ok) {
    const error = errorFromResponse(res, parsed);
    if (res.status === 401 && auth && !skipAuthRefresh && authFailureHandler) {
      authFailureHandler(error);
    }
    throw error;
  }

  return parsed;
}

export const api = {
  get: (path, options = {}) => apiRequest(path, { ...options, method: 'GET' }),
  post: (path, body, options = {}) =>
    apiRequest(path, { ...options, method: 'POST', body }),
  put: (path, body, options = {}) =>
    apiRequest(path, { ...options, method: 'PUT', body }),
  patch: (path, body, options = {}) =>
    apiRequest(path, { ...options, method: 'PATCH', body }),
};

function authRequest(path, body, method = 'POST') {
  return apiRequest(path, {
    method,
    body,
    auth: false,
    skipAuthRefresh: true,
  });
}

export async function loginAccount({ email, password }) {
  const res = await authRequest('/api/v1/auth/login', { email, password });
  return res.data;
}

export async function registerAccount({ name, email, password, role }) {
  const res = await authRequest('/api/v1/auth/register', { name, email, password, role });
  return res.data;
}

export async function logoutAccount() {
  try {
    await authRequest('/api/v1/auth/logout', undefined);
  } finally {
    clearAccessToken();
  }
}
