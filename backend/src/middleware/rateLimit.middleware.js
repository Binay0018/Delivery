import { env } from '../config/env.js';
import { consume } from '../services/rateLimit.service.js';
import { ApiError } from '../utils/ApiError.js';
import { idOf } from '../utils/ids.js';

const secondsUntil = (resetAt) => Math.max(1, Math.ceil((resetAt - Date.now()) / 1000));

function setRateLimitHeaders(res, result) {
  res.setHeader('RateLimit-Limit', String(result.limit));
  res.setHeader('RateLimit-Remaining', String(result.remaining));
  res.setHeader('RateLimit-Reset', String(secondsUntil(result.resetAt)));
}

/**
 * Factory so tests can exercise the limiter with low limits without changing
 * the process-wide environment. Production routes use the configured limits.
 */
export function createRateLimiter({
  name,
  windowSeconds,
  max,
  keyGenerator = (req) => req.ip ?? req.socket?.remoteAddress ?? 'unknown',
  message = 'Too many requests. Please try again later.',
}) {
  return async function rateLimiter(req, res, next) {
    try {
      const key = `${name}:${keyGenerator(req)}`;
      const result = await consume(key, { windowSeconds, max });

      setRateLimitHeaders(res, result);

      if (!result.allowed) {
        const retryAfterSeconds = secondsUntil(result.resetAt);
        res.setHeader('Retry-After', String(retryAfterSeconds));
        return next(
          ApiError.tooManyRequests('TOO_MANY_REQUESTS', message, { retryAfterSeconds }),
        );
      }

      return next();
    } catch (error) {
      return next(error);
    }
  };
}

// Brute-force protection for credential endpoints, keyed by client IP.
export const authRateLimiter = createRateLimiter({
  name: 'auth',
  windowSeconds: env.AUTH_RATE_LIMIT_WINDOW_SECONDS,
  max: env.AUTH_RATE_LIMIT_MAX,
  message: 'Too many authentication attempts. Please try again later.',
});

// Separate bucket for silent session-restore refreshes so page reloads across
// the customer, driver, and admin apps do not exhaust the login brute-force limit.
export const refreshRateLimiter = createRateLimiter({
  name: 'auth-refresh',
  windowSeconds: env.AUTH_RATE_LIMIT_WINDOW_SECONDS,
  max: Math.max(env.AUTH_RATE_LIMIT_MAX * 3, 60),
  message: 'Too many session refresh attempts. Please try again later.',
});

// GPS flooding protection, keyed by driver id (shared by REST and Socket.IO).
export const locationRateLimiter = createRateLimiter({
  name: 'location',
  windowSeconds: env.LOCATION_RATE_LIMIT_WINDOW_SECONDS,
  max: env.LOCATION_RATE_LIMIT_MAX,
  keyGenerator: (req) => idOf(req.user) ?? req.ip ?? 'unknown',
  message: 'Too many location updates. Please slow down.',
});
