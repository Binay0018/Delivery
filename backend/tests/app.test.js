import { env } from '../src/config/env.js';
import { connectTestDb, disconnectTestDb } from './helpers/db.js';
import { api } from './helpers/http.js';

beforeAll(connectTestDb);
afterAll(disconnectTestDb);

describe('App foundation', () => {
  test('GET /api/v1/health reports ok when MongoDB is connected', async () => {
    const res = await api().get('/api/v1/health');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      success: true,
      data: {
        status: 'ok',
        db: 'connected',
      },
    });
    expect(res.body.data.uptimeSeconds).toEqual(expect.any(Number));
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  test('unknown routes return 404 in the standard error format', async () => {
    const res = await api().get('/api/v1/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      success: false,
      error: {
        code: 'ROUTE_NOT_FOUND',
        message: expect.stringContaining('/api/v1/does-not-exist'),
      },
    });
  });

  test('malformed JSON returns 400 INVALID_JSON', async () => {
    const res = await api()
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": "broken"');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });

  test('oversized JSON bodies return 413 PAYLOAD_TOO_LARGE', async () => {
    const res = await api()
      .post('/api/v1/auth/login')
      .send({ email: 'a@example.com', password: 'x'.repeat(11 * 1024) });

    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  test('CORS allows configured origins and rejects unknown origins', async () => {
    const allowedOrigin = env.CORS_ORIGINS[0];

    const allowed = await api().get('/api/v1/health').set('Origin', allowedOrigin);
    expect(allowed.status).toBe(200);
    expect(allowed.headers['access-control-allow-origin']).toBe(allowedOrigin);
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');

    const denied = await api()
      .get('/api/v1/health')
      .set('Origin', 'https://evil.example.com');
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('CORS_ORIGIN_DENIED');
  });
});
