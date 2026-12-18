import { env } from '../config/env.js';
import { getRedisClient } from '../config/redis.js';

/**
 * Cache-aside helpers with a Redis backend and an in-memory fallback.
 *
 * Keys are namespaced by NODE_ENV so tests and local development can share a
 * Redis instance without stepping on each other.
 *
 * Caching is deliberately best-effort: a cache failure must never fail the
 * request. Callers always retain the database path.
 */
const PREFIX = `livetrack:${env.NODE_ENV}:cache:`;
const MEMORY_SWEEP_THRESHOLD = 1000;

const memory = new Map();

const fullKey = (key) => `${PREFIX}${key}`;

function readMemory(key) {
  const entry = memory.get(key);
  if (!entry) return null;

  if (entry.expiresAt <= Date.now()) {
    memory.delete(key);
    return null;
  }

  return entry.value;
}

function writeMemory(key, value, ttlSeconds) {
  memory.set(key, {
    value,
    expiresAt: Date.now() + ttlSeconds * 1000,
  });

  if (memory.size >= MEMORY_SWEEP_THRESHOLD) {
    const now = Date.now();
    for (const [entryKey, entry] of memory) {
      if (entry.expiresAt <= now) memory.delete(entryKey);
    }
  }
}

async function deleteRedisPattern(redis, pattern) {
  let cursor = '0';

  do {
    const reply = await redis.scan(cursor, { MATCH: pattern, COUNT: 100 });
    cursor = String(reply.cursor);
    if (reply.keys.length > 0) {
      await redis.del(reply.keys);
    }
  } while (cursor !== '0');
}

export async function getJson(key) {
  const redis = getRedisClient();

  if (redis) {
    try {
      const raw = await redis.get(fullKey(key));
      if (raw !== null) return JSON.parse(raw);
    } catch (error) {
      console.error('[cache] Redis get failed; falling back to memory:', error.message);
    }
  }

  return readMemory(key);
}

export async function setJson(key, value, ttlSeconds) {
  if (!ttlSeconds || ttlSeconds <= 0) return;

  let serialized;
  try {
    serialized = JSON.stringify(value);
  } catch (error) {
    console.error('[cache] Could not serialize value:', error.message);
    return;
  }

  const redis = getRedisClient();

  if (redis) {
    try {
      await redis.set(fullKey(key), serialized, { EX: ttlSeconds });
      return;
    } catch (error) {
      console.error('[cache] Redis set failed; using memory:', error.message);
    }
  }

  writeMemory(key, JSON.parse(serialized), ttlSeconds);
}

export async function deleteKey(key) {
  memory.delete(key);

  const redis = getRedisClient();
  if (!redis) return;

  try {
    await redis.del(fullKey(key));
  } catch (error) {
    console.error('[cache] Redis delete failed:', error.message);
  }
}

export async function deleteByPrefix(prefix) {
  for (const key of memory.keys()) {
    if (key.startsWith(prefix)) memory.delete(key);
  }

  const redis = getRedisClient();
  if (!redis) return;

  try {
    await deleteRedisPattern(redis, `${fullKey(prefix)}*`);
  } catch (error) {
    console.error('[cache] Redis prefix delete failed:', error.message);
  }
}

/** Test/ops helper: clear every cache entry for the current NODE_ENV. */
export async function clearCache() {
  memory.clear();

  const redis = getRedisClient();
  if (!redis) return;

  try {
    await deleteRedisPattern(redis, `${PREFIX}*`);
  } catch (error) {
    console.error('[cache] Redis clear failed:', error.message);
  }
}
