import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { RefreshToken } from '../src/models/refreshToken.model.js';
import { User } from '../src/models/user.model.js';
import { hashRefreshToken } from '../src/services/token.service.js';
import { REFRESH_COOKIE_NAME } from '../src/utils/authCookies.js';
import { clearTestDb, connectTestDb, disconnectTestDb } from './helpers/db.js';
import {
  DEFAULT_PASSWORD,
  api,
  getRefreshCookie,
  getSetCookies,
  logoutWithCookie,
  refreshWithCookie,
  registerUser,
} from './helpers/http.js';

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(clearTestDb);

describe('POST /api/v1/auth/register', () => {
  test('creates a customer, returns an access token, and sets an HttpOnly refresh cookie', async () => {
    const res = await registerUser();

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user).toMatchObject({
      name: 'Asha Customer',
      email: 'asha@example.com',
      role: 'customer',
    });
    expect(res.body.data.user.id).toEqual(expect.any(String));
    expect(res.body.data.user.passwordHash).toBeUndefined();
    expect(res.body.data.refreshToken).toBeUndefined();
    expect(typeof res.body.data.accessToken).toBe('string');

    const cookieHeader = getSetCookies(res).find((cookie) =>
      cookie.startsWith(`${REFRESH_COOKIE_NAME}=`),
    );
    expect(cookieHeader).toMatch(/HttpOnly/i);
    expect(cookieHeader).toMatch(/Path=\/api\/v1\/auth/);
    expect(cookieHeader).toMatch(/SameSite=Lax/i);
    expect(cookieHeader).toMatch(/Max-Age=604800/);

    // The raw refresh token must never be stored in MongoDB.
    const rawRefreshToken = getRefreshCookie(res);
    const storedTokens = await RefreshToken.find({});
    expect(storedTokens).toHaveLength(1);
    expect(storedTokens[0].tokenHash).toBe(hashRefreshToken(rawRefreshToken));
    expect(storedTokens[0].tokenHash).not.toBe(rawRefreshToken);

    // Passwords are stored as bcrypt hashes, never as plain text.
    const dbUser = await User.findOne({ email: 'asha@example.com' }).select('+passwordHash');
    expect(dbUser.passwordHash).not.toBe(DEFAULT_PASSWORD);
    expect(await bcrypt.compare(DEFAULT_PASSWORD, dbUser.passwordHash)).toBe(true);

    const publicUser = await User.findOne({ email: 'asha@example.com' });
    expect(publicUser.passwordHash).toBeUndefined();
  });

  test('normalises email casing and rejects duplicate emails with 409', async () => {
    const first = await registerUser({ email: '  ASHA@Example.COM ' });
    expect(first.status).toBe(201);
    expect(first.body.data.user.email).toBe('asha@example.com');

    const duplicate = await registerUser({ email: 'asha@example.com', name: 'Second User' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body).toEqual({
      success: false,
      error: {
        code: 'EMAIL_ALREADY_EXISTS',
        message: 'An account with this email already exists',
      },
    });
  });

  test.each([
    ['admin role', { role: 'admin' }],
    ['unknown field', { isAdmin: true }],
    ['weak password', { password: 'onlyletters' }],
    ['invalid email', { email: 'not-an-email' }],
  ])('rejects invalid registration: %s', async (_label, overrides) => {
    const res = await registerUser(overrides);

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(Array.isArray(res.body.error.details)).toBe(true);
    expect(res.body.error.details.length).toBeGreaterThan(0);
  });
});

describe('POST /api/v1/auth/login', () => {
  test('returns the same generic error for wrong password and unknown email', async () => {
    await registerUser();

    const wrongPassword = await api()
      .post('/api/v1/auth/login')
      .send({ email: 'asha@example.com', password: 'WrongPass123' });

    const unknownEmail = await api()
      .post('/api/v1/auth/login')
      .send({ email: 'nobody@example.com', password: DEFAULT_PASSWORD });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(unknownEmail.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(unknownEmail.body.error.message).toBe(wrongPassword.body.error.message);
  });

  test('logs in with valid credentials and creates a new login session', async () => {
    await registerUser();

    const res = await api()
      .post('/api/v1/auth/login')
      .send({ email: 'ASHA@example.com', password: DEFAULT_PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body.data.user.email).toBe('asha@example.com');
    expect(res.body.data.user.passwordHash).toBeUndefined();
    expect(getRefreshCookie(res)).toEqual(expect.any(String));

    const decoded = jwt.decode(res.body.data.accessToken);
    expect(decoded).toMatchObject({
      sub: res.body.data.user.id,
      role: 'customer',
      type: 'access',
      iss: env.JWT_ISSUER,
      aud: env.JWT_AUDIENCE,
    });
    expect(decoded.jti).toEqual(expect.any(String));
    expect(decoded.exp - decoded.iat).toBe(15 * 60);

    // Register + login = two independent sessions (two token families).
    const activeSessions = await RefreshToken.find({ revokedAt: null });
    expect(activeSessions).toHaveLength(2);
    expect(new Set(activeSessions.map((token) => token.familyId)).size).toBe(2);
  });
});

describe('GET /api/v1/auth/me', () => {
  test('returns the current user for a valid token and rejects missing/invalid/expired tokens', async () => {
    const registered = await registerUser();
    const { accessToken, user } = registered.body.data;

    const noToken = await api().get('/api/v1/auth/me');
    expect(noToken.status).toBe(401);
    expect(noToken.body.error.code).toBe('UNAUTHORIZED');

    const badToken = await api()
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer not.a.valid.token');
    expect(badToken.status).toBe(401);
    expect(badToken.body.error.code).toBe('INVALID_ACCESS_TOKEN');

    const valid = await api()
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(valid.status).toBe(200);
    expect(valid.body.data.user).toMatchObject({
      id: user.id,
      email: 'asha@example.com',
      role: 'customer',
    });
    expect(valid.body.data.user.passwordHash).toBeUndefined();

    const expiredToken = jwt.sign(
      { sub: user.id, role: 'customer', type: 'access' },
      env.JWT_ACCESS_SECRET,
      {
        algorithm: 'HS256',
        expiresIn: -10,
        issuer: env.JWT_ISSUER,
        audience: env.JWT_AUDIENCE,
      },
    );
    const expired = await api()
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${expiredToken}`);
    expect(expired.status).toBe(401);
    expect(expired.body.error.code).toBe('ACCESS_TOKEN_EXPIRED');
  });
});

describe('POST /api/v1/auth/refresh', () => {
  test('rotates the refresh token and revokes the family when an old token is replayed', async () => {
    const registered = await registerUser();
    const firstToken = getRefreshCookie(registered);

    const rotated = await refreshWithCookie(firstToken);
    expect(rotated.status).toBe(200);
    expect(rotated.body.data.accessToken).toEqual(expect.any(String));
    expect(rotated.body.data.user.email).toBe('asha@example.com');

    const secondToken = getRefreshCookie(rotated);
    expect(secondToken).toEqual(expect.any(String));
    expect(secondToken).not.toBe(firstToken);

    const tokens = await RefreshToken.find({});
    expect(tokens).toHaveLength(2);

    const firstDoc = tokens.find((token) => token.tokenHash === hashRefreshToken(firstToken));
    const secondDoc = tokens.find((token) => token.tokenHash === hashRefreshToken(secondToken));
    expect(firstDoc.revokedAt).toBeInstanceOf(Date);
    expect(secondDoc.revokedAt).toBeNull();
    expect(secondDoc.familyId).toBe(firstDoc.familyId);

    // Replaying the already-rotated token is treated as token theft.
    const replay = await refreshWithCookie(firstToken);
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('INVALID_REFRESH_TOKEN');

    // The whole family is now revoked, including the newest token.
    const afterReplay = await refreshWithCookie(secondToken);
    expect(afterReplay.status).toBe(401);
    expect(await RefreshToken.countDocuments({ revokedAt: null })).toBe(0);
  });

  test('replaying one session family does not log out a different session', async () => {
    const registered = await registerUser();
    const sessionAToken = getRefreshCookie(registered);

    const loggedIn = await api()
      .post('/api/v1/auth/login')
      .send({ email: 'asha@example.com', password: DEFAULT_PASSWORD });
    expect(loggedIn.status).toBe(200);
    const sessionBToken = getRefreshCookie(loggedIn);
    expect(sessionBToken).not.toBe(sessionAToken);

    // Rotate session A, then replay its old token -> family A is revoked.
    const rotatedA = await refreshWithCookie(sessionAToken);
    expect(rotatedA.status).toBe(200);
    const sessionANewToken = getRefreshCookie(rotatedA);

    const replayA = await refreshWithCookie(sessionAToken);
    expect(replayA.status).toBe(401);
    expect((await refreshWithCookie(sessionANewToken)).status).toBe(401);

    // Session B is a separate family and still works.
    const rotatedB = await refreshWithCookie(sessionBToken);
    expect(rotatedB.status).toBe(200);
    expect(getRefreshCookie(rotatedB)).not.toBe(sessionBToken);
  });

  test('concurrent refreshes with the same token cannot both succeed or leave an active token', async () => {
    const registered = await registerUser();
    const firstToken = getRefreshCookie(registered);

    const [firstAttempt, secondAttempt] = await Promise.all([
      refreshWithCookie(firstToken),
      refreshWithCookie(firstToken),
    ]);

    const attempts = [firstAttempt, secondAttempt];
    const successes = attempts.filter((res) => res.status === 200);
    expect(successes.length).toBeLessThanOrEqual(1);

    for (const attempt of attempts) {
      if (attempt.status !== 200) {
        expect(attempt.status).toBe(401);
        expect(attempt.body.error.code).toBe('INVALID_REFRESH_TOKEN');
      }
    }

    // Whether the winner returned 200 before the replay was detected or got a
    // 401 itself, no usable refresh token may remain after both requests finish.
    expect(await RefreshToken.countDocuments({ revokedAt: null })).toBe(0);
  });

  test('rejects missing, unknown, and expired refresh tokens and clears the cookie', async () => {
    const missing = await api().post('/api/v1/auth/refresh');
    expect(missing.status).toBe(401);
    expect(missing.body.error.code).toBe('INVALID_REFRESH_TOKEN');
    expect(
      getSetCookies(missing).some((cookie) => cookie.startsWith(`${REFRESH_COOKIE_NAME}=;`)),
    ).toBe(true);

    const unknown = await refreshWithCookie('not-a-real-refresh-token');
    expect(unknown.status).toBe(401);
    expect(unknown.body.error.code).toBe('INVALID_REFRESH_TOKEN');

    const expiredRawToken = crypto.randomBytes(48).toString('base64url');
    await RefreshToken.create({
      user: new mongoose.Types.ObjectId(),
      tokenHash: hashRefreshToken(expiredRawToken),
      familyId: crypto.randomUUID(),
      expiresAt: new Date(Date.now() - 60_000),
    });

    const expired = await refreshWithCookie(expiredRawToken);
    expect(expired.status).toBe(401);
    expect(expired.body.error.code).toBe('INVALID_REFRESH_TOKEN');
  });
});

describe('POST /api/v1/auth/logout', () => {
  test('revokes the current refresh token, clears the cookie, and is idempotent', async () => {
    const registered = await registerUser();
    const rawRefreshToken = getRefreshCookie(registered);

    const loggedOut = await logoutWithCookie(rawRefreshToken);
    expect(loggedOut.status).toBe(204);
    expect(loggedOut.text).toBe('');
    expect(
      getSetCookies(loggedOut).some((cookie) => cookie.startsWith(`${REFRESH_COOKIE_NAME}=;`)),
    ).toBe(true);

    // The revoked token can no longer be used.
    const afterLogout = await refreshWithCookie(rawRefreshToken);
    expect(afterLogout.status).toBe(401);
    expect(afterLogout.body.error.code).toBe('INVALID_REFRESH_TOKEN');

    // Calling logout again is harmless.
    const secondLogout = await logoutWithCookie(rawRefreshToken);
    expect(secondLogout.status).toBe(204);
  });
});
