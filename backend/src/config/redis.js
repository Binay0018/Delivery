import { createClient } from 'redis';
import { env } from './env.js';

/**
 * Optional Redis connection.
 *
 * Redis powers three Day 4 features:
 *  - the Socket.IO Redis adapter (cross-instance broadcasts)
 *  - shared rate-limit counters
 *  - a shared cache-aside layer
 *
 * When REDIS_URL is unset (or Redis is unreachable and REDIS_REQUIRED=false),
 * the API keeps working with in-memory fallbacks. That keeps local development
 * and the test suite dependent on MongoDB only.
 */
let client = null;
let status = env.REDIS_URL ? 'idle' : 'disabled';
let lastError = null;

function attachHandlers(redis, label) {
  redis.on('error', (error) => {
    lastError = error?.message ?? String(error);
    if (status !== 'disabled') {
      console.error(`[redis] ${label} error: ${lastError}`);
    }
  });

  redis.on('ready', () => {
    if (client === redis) status = 'ready';
  });

  redis.on('end', () => {
    if (client === redis && status === 'ready') status = 'closed';
  });
}

export async function initRedis() {
  if (!env.REDIS_URL) {
    status = 'disabled';
    return null;
  }

  if (client?.isReady) return client;

  status = 'connecting';

  const candidate = createClient({
    url: env.REDIS_URL,
    socket: {
      connectTimeout: env.REDIS_CONNECT_TIMEOUT_MS,
      // Fail startup quickly instead of retrying forever. Runtime clients
      // (including the adapter duplicates) keep node-redis' default retries.
      reconnectStrategy: false,
    },
  });

  attachHandlers(candidate, 'client');

  try {
    await candidate.connect();
    client = candidate;
    status = 'ready';
    console.log('[redis] Connected');
    return client;
  } catch (error) {
    lastError = error?.message ?? String(error);
    status = 'unavailable';

    try {
      await candidate.destroy();
    } catch {
      // The connection never opened; nothing else to clean up.
    }

    if (env.REDIS_REQUIRED) {
      throw new Error(`Redis is required but unavailable: ${lastError}`);
    }

    console.warn(
      `[redis] Unavailable (${lastError}); using in-memory rate-limit and cache fallbacks`,
    );
    return null;
  }
}

/** Returns the shared client only while it is actually usable. */
export function getRedisClient() {
  return client?.isReady ? client : null;
}

export function getRedisStatus() {
  if (!env.REDIS_URL) return 'disabled';
  if (getRedisClient()) return 'ready';
  return status;
}

export function getRedisLastError() {
  return lastError;
}

export async function disconnectRedis() {
  const current = client;
  client = null;
  status = env.REDIS_URL ? 'closed' : 'disabled';

  if (!current) return;

  try {
    if (current.isOpen) {
      await current.quit();
    } else {
      await current.destroy();
    }
  } catch (error) {
    console.error('[redis] Error while disconnecting:', error.message);
    try {
      await current.destroy();
    } catch {
      // Ignore a second cleanup failure.
    }
  }
}
