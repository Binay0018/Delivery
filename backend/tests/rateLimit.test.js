import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import { env } from '../src/config/env.js';
import { errorHandler } from '../src/middleware/error.middleware.js';
import { createRateLimiter } from '../src/middleware/rateLimit.middleware.js';
import { clearRateLimits } from '../src/services/rateLimit.service.js';
import { clearTestDb, connectTestDb, disconnectTestDb } from './helpers/db.js';
import { api } from './helpers/http.js';

jest.setTimeout(10000);

function buildLimitedApp(limiter) {
  const app = express();
  app.set('trust proxy', true);
  app.get('/limited', limiter, (req, res) => res.json({ ok: true }));
  app.use(errorHandler);
  return app;
}

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
afterEach(async () => {
  await clearTestDb();
  await clearRateLimits();
});

describe('Rate limiting', () => {
  test('allows up to the limit, then returns 429 with standard headers', async () => {
    const app = buildLimitedApp(
      createRateLimiter({ name: 'unit-basic', windowSeconds: 60, max: 2 }),
    );

    const first = await request(app).get('/limited').set('X-Forwarded-For', '203.0.113.10');
    const second = await request(app).get('/limited').set('X-Forwarded-For', '203.0.113.10');
    const third = await request(app).get('/limited').set('X-Forwarded-For', '203.0.113.10');

    expect(first.status).toBe(200);
    expect(first.headers['ratelimit-limit']).toBe('2');
    expect(first.headers['ratelimit-remaining']).toBe('1');
    expect(first.headers['ratelimit-reset']).toEqual(expect.any(String));

    expect(second.status).toBe(200);
    expect(second.headers['ratelimit-remaining']).toBe('0');

    expect(third.status).toBe(429);
    expect(third.headers['retry-after']).toEqual(expect.any(String));
    expect(Number(third.headers['retry-after'])).toBeGreaterThan(0);
    expect(third.body).toEqual({
      success: false,
      error: {
        code: 'TOO_MANY_REQUESTS',
        message: 'Too many requests. Please try again later.',
        details: { retryAfterSeconds: expect.any(Number) },
      },
    });

    // Counters are scoped by key: another client IP is unaffected.
    const otherClient = await request(app).get('/limited').set('X-Forwarded-For', '203.0.113.11');
    expect(otherClient.status).toBe(200);
    expect(otherClient.headers['ratelimit-remaining']).toBe('1');
  });

  test('resets the counter after the window elapses', async () => {
    const app = buildLimitedApp(
      createRateLimiter({ name: 'unit-window', windowSeconds: 1, max: 1 }),
    );

    const first = await request(app).get('/limited').set('X-Forwarded-For', '203.0.113.20');
    const blocked = await request(app).get('/limited').set('X-Forwarded-For', '203.0.113.20');
    expect(first.status).toBe(200);
    expect(blocked.status).toBe(429);

    await new Promise((resolve) => setTimeout(resolve, 1100));

    const afterWindow = await request(app)
      .get('/limited')
      .set('X-Forwarded-For', '203.0.113.20');
    expect(afterWindow.status).toBe(200);
  });

  test('credential endpoints are wired to the configured auth limiter', async () => {
    const res = await api()
      .post('/api/v1/auth/login')
      .send({ email: 'nobody@example.com', password: 'WrongPassword123' });

    expect(res.status).toBe(401);
    expect(res.headers['ratelimit-limit']).toBe(String(env.AUTH_RATE_LIMIT_MAX));
    expect(res.headers['ratelimit-remaining']).toEqual(expect.any(String));
    expect(res.headers['ratelimit-reset']).toEqual(expect.any(String));
  });
});
