import request from 'supertest';
import app from '../../src/app.js';
import { REFRESH_COOKIE_NAME } from '../../src/utils/authCookies.js';

export const DEFAULT_PASSWORD = 'Password123';

export function api() {
  return request(app);
}

export function registerUser(overrides = {}) {
  return api()
    .post('/api/v1/auth/register')
    .send({
      name: 'Asha Customer',
      email: 'asha@example.com',
      password: DEFAULT_PASSWORD,
      role: 'customer',
      ...overrides,
    });
}

export function getSetCookies(res) {
  const header = res.headers['set-cookie'];
  if (!header) return [];
  return Array.isArray(header) ? header : [header];
}

/**
 * Returns the raw refresh-token value from a Set-Cookie header (or null).
 * Tests need the raw value to simulate a stolen/replayed cookie.
 */
export function getRefreshCookie(res) {
  const cookie = getSetCookies(res).find((entry) =>
    entry.startsWith(`${REFRESH_COOKIE_NAME}=`),
  );

  if (!cookie) return null;

  const firstPart = cookie.split(';')[0];
  return decodeURIComponent(firstPart.slice(REFRESH_COOKIE_NAME.length + 1));
}

export function refreshWithCookie(rawRefreshToken) {
  return api()
    .post('/api/v1/auth/refresh')
    .set('Cookie', `${REFRESH_COOKIE_NAME}=${rawRefreshToken}`);
}

export function logoutWithCookie(rawRefreshToken) {
  return api()
    .post('/api/v1/auth/logout')
    .set('Cookie', `${REFRESH_COOKIE_NAME}=${rawRefreshToken}`);
}
