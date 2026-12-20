import { env } from '../config/env.js';

export const REFRESH_COOKIE_NAME = 'lt_refresh';

// The refresh cookie is only sent to auth endpoints, not to every API route.
const REFRESH_COOKIE_PATH = '/api/v1/auth';

const baseCookieOptions = Object.freeze({
  httpOnly: true, // JavaScript cannot read it -> limits damage from XSS
  secure: env.COOKIE_SECURE, // HTTPS only when true
  sameSite: env.COOKIE_SAME_SITE, // 'lax' blocks most cross-site POSTs (CSRF)
  path: REFRESH_COOKIE_PATH,
});

export function setRefreshCookie(res, token) {
  res.cookie(REFRESH_COOKIE_NAME, token, {
    ...baseCookieOptions,
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  });
}

export function clearRefreshCookie(res) {
  // Express requires the same path/domain attributes when clearing a cookie.
  res.clearCookie(REFRESH_COOKIE_NAME, baseCookieOptions);
}
