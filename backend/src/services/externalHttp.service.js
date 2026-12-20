/**
 * Resilient external HTTP client used by every third-party provider.
 *
 * One place for:
 *  - request timeout (AbortController)
 *  - bounded retries with exponential backoff (network errors, 429, 5xx)
 *  - per-host minimum interval rate limiting (Nominatim: 1 req/sec)
 *  - optional in-memory response caching (cache-aside for external reads)
 *  - an optional fallback callback so provider outages degrade instead of
 *    taking the API down.
 *
 * Non-2xx 4xx responses (except 429) are treated as contract/auth errors and
 * are not retried.
 */
const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_RETRIES = 2;
const DEFAULT_RETRY_DELAY_MS = 300;

const responseCache = new Map();
const hostChains = new Map();
const lastRequestStartedAt = new Map();

export class ExternalServiceError extends Error {
  constructor(message, { service = 'external service', status = null, cause } = {}) {
    super(message);
    this.name = 'ExternalServiceError';
    this.service = service;
    this.status = status;
    if (cause !== undefined) this.cause = cause;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForRateLimitSlot(rateLimitKey, minIntervalMs) {
  if (!rateLimitKey || !minIntervalMs || minIntervalMs <= 0) return;

  // Serialize callers for the same host so the spacing is measured between
  // actual request starts rather than between queued entries.
  const previous = hostChains.get(rateLimitKey) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => {
    release = resolve;
  });
  const chain = previous.then(() => current);
  hostChains.set(rateLimitKey, chain);

  await previous;

  try {
    const last = lastRequestStartedAt.get(rateLimitKey) || 0;
    const remaining = minIntervalMs - (Date.now() - last);
    if (remaining > 0) await sleep(remaining);
    lastRequestStartedAt.set(rateLimitKey, Date.now());
  } finally {
    release();
    if (hostChains.get(rateLimitKey) === chain) {
      hostChains.delete(rateLimitKey);
    }
  }
}

function errorDetail(text) {
  const compact = String(text || '').replace(/\s+/g, ' ').trim();
  return compact ? `: ${compact.slice(0, 240)}` : '';
}

/**
 * Perform an external HTTP request with timeout, retry/backoff, optional
 * caching, optional rate limiting, and optional fallback.
 *
 * Returns `{ status, ok, headers, text, json() }`; `json()` parses lazily and
 * throws ExternalServiceError on malformed JSON.
 */
export async function requestExternal(url, options = {}) {
  const {
    method = 'GET',
    headers = {},
    body,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    retries = DEFAULT_RETRIES,
    retryDelayMs = DEFAULT_RETRY_DELAY_MS,
    rateLimitKey = null,
    minIntervalMs = 0,
    cacheKey = null,
    cacheTtlMs = 0,
    serviceName = 'external service',
    fallback = null,
    binary = false,
  } = options;

  if (cacheKey && cacheTtlMs > 0) {
    const hit = responseCache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      return hit.value;
    }
    if (hit) responseCache.delete(cacheKey);
  }

  let lastError = null;
  const maxAttempts = Math.max(1, Number(retries) + 1);

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    await waitForRateLimitSlot(rateLimitKey, minIntervalMs);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    let response;

    try {
      response = await fetch(url, {
        method,
        headers,
        body,
        signal: controller.signal,
      });
    } catch (error) {
      clearTimeout(timeoutId);
      lastError =
        error?.name === 'AbortError'
          ? new ExternalServiceError(`${serviceName} timed out after ${timeoutMs} ms`, {
              service: serviceName,
              cause: error,
            })
          : new ExternalServiceError(
              `${serviceName} request failed: ${error?.message || error}`,
              { service: serviceName, cause: error },
            );

      if (attempt < maxAttempts) {
        await sleep(retryDelayMs * 2 ** (attempt - 1));
        continue;
      }
      break;
    }

    clearTimeout(timeoutId);

    if (response.status === 429 || response.status >= 500) {
      const text = binary
        ? await response.arrayBuffer().then((buffer) => Buffer.from(buffer).toString('utf8')).catch(() => '')
        : await response.text().catch(() => '');
      lastError = new ExternalServiceError(
        `${serviceName} returned HTTP ${response.status}${errorDetail(text)}`,
        { service: serviceName, status: response.status },
      );

      if (attempt < maxAttempts) {
        const retryAfter = Number(response.headers.get('retry-after'));
        const backoff = retryDelayMs * 2 ** (attempt - 1);
        await sleep(
          Number.isFinite(retryAfter) && retryAfter > 0
            ? Math.min(retryAfter * 1000, 10000)
            : backoff,
        );
        continue;
      }
      break;
    }

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      const error = new ExternalServiceError(
        `${serviceName} returned HTTP ${response.status}${errorDetail(text)}`,
        { service: serviceName, status: response.status },
      );
      if (typeof fallback === 'function') return fallback(error);
      throw error;
    }

    const text = binary ? '' : await response.text();
    const buffer = binary
      ? Buffer.from(await response.arrayBuffer())
      : null;
    const value = {
      status: response.status,
      ok: response.ok,
      headers: response.headers,
      text,
      ...(binary ? { buffer } : {}),
      json() {
        try {
          return JSON.parse(binary ? buffer.toString('utf8') : text);
        } catch (error) {
          throw new ExternalServiceError(`${serviceName} returned invalid JSON`, {
            service: serviceName,
            status: response.status,
            cause: error,
          });
        }
      },
    };

    if (cacheKey && cacheTtlMs > 0) {
      responseCache.set(cacheKey, {
        expiresAt: Date.now() + cacheTtlMs,
        value,
      });
    }

    return value;
  }

  if (typeof fallback === 'function') return fallback(lastError);
  throw lastError;
}

export function clearExternalHttpCache() {
  responseCache.clear();
  hostChains.clear();
  lastRequestStartedAt.clear();
}
