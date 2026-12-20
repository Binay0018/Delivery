import { env } from '../config/env.js';
import { getRedisClient } from '../config/redis.js';
import { idOf } from '../utils/ids.js';

/**
 * Fixed-window rate-limit counter store.
 *
 * Redis uses one atomic Lua script (INCR + first-hit PEXPIRE) so concurrent
 * requests cannot create a counter without a TTL. When Redis is unavailable,
 * the same contract is implemented with an in-memory Map.
 */
const PREFIX = `bhejodost:${env.NODE_ENV}:ratelimit:`;
const MEMORY_SWEEP_THRESHOLD = 5000;

const memory = new Map();

// Returns { count, ttlMs } and guarantees the TTL is set on the first hit.
const CONSUME_SCRIPT = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
return {current, ttl}
`;

function sweepMemory(now) {
  for (const [key, entry] of memory) {
    if (entry.resetAt <= now) memory.delete(key);
  }
}

function consumeMemory(key, windowMs) {
  const now = Date.now();
  let entry = memory.get(key);

  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + windowMs };
    memory.set(key, entry);
  }

  entry.count += 1;

  if (memory.size >= MEMORY_SWEEP_THRESHOLD) {
    sweepMemory(now);
  }

  return { count: entry.count, ttlMs: entry.resetAt - now };
}

export async function consume(key, { windowSeconds, max }) {
  const windowMs = windowSeconds * 1000;
  const redis = getRedisClient();
  let result;

  if (redis) {
    try {
      const reply = await redis.eval(CONSUME_SCRIPT, {
        keys: [`${PREFIX}${key}`],
        arguments: [String(windowMs)],
      });

      result = {
        count: Number(reply[0]),
        ttlMs: Number(reply[1]),
      };
    } catch (error) {
      console.error('[ratelimit] Redis failed; using memory:', error.message);
    }
  }

  if (!result) {
    result = consumeMemory(key, windowMs);
  }

  const ttlMs = Number.isFinite(result.ttlMs) && result.ttlMs >= 0 ? result.ttlMs : windowMs;

  return {
    allowed: result.count <= max,
    count: result.count,
    remaining: Math.max(0, max - result.count),
    resetAt: Date.now() + ttlMs,
    limit: max,
  };
}

export function consumeLocationRateLimit(userId) {
  return consume(`location:${idOf(userId)}`, {
    windowSeconds: env.LOCATION_RATE_LIMIT_WINDOW_SECONDS,
    max: env.LOCATION_RATE_LIMIT_MAX,
  });
}

export async function resetRateLimit(key) {
  memory.delete(key);

  const redis = getRedisClient();
  if (!redis) return;

  try {
    await redis.del(`${PREFIX}${key}`);
  } catch (error) {
    console.error('[ratelimit] Redis reset failed:', error.message);
  }
}

/** Test/ops helper: clear every limiter counter for the current NODE_ENV. */
export async function clearRateLimits() {
  memory.clear();

  const redis = getRedisClient();
  if (!redis) return;

  let cursor = '0';
  try {
    do {
      const reply = await redis.scan(cursor, { MATCH: `${PREFIX}*`, COUNT: 100 });
      cursor = String(reply.cursor);
      if (reply.keys.length > 0) await redis.del(reply.keys);
    } while (cursor !== '0');
  } catch (error) {
    console.error('[ratelimit] Redis clear failed:', error.message);
  }
}
