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

    expect(res.status).toBe(211);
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
  });
}); // end describe('POST /api/v1/auth/register')

describe('POST /api/v1/auth/login', () => {
  test('logs in a customer, returns an access token, and sets an HttpOnly refresh cookie', async () => {
    const registered = await registerUser();
    const res = await loginUser({ email: 'asha@example.com', password: DEFAULT_PASSWORD });

    expect(res.status).toBe(200);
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
  });
}); // end describe('POST /api/v1/auth/login')

describe('POST /api/v1/auth/refresh', () => {
  test('refreshes the access token using the HttpOnly refresh cookie', async () => {
    const registered = await registerUser();
    const rawRefreshToken = getRefreshCookie(registered);

    const refreshed = await refreshWithCookie(rawRefreshToken);

    expect(refreshed.status).toBe(200);
    expect(refreshed.body.success).toBe(true);
    expect(typeof refreshed.body.data.accessToken).toBe('string');

    // The new refresh token must never be stored in MongoDB.
    const newRefreshToken = getRefreshCookie(refreshed);
    const storedTokens = await RefreshToken.find({});
    expect(storedTokens).toHaveLength(2);
    expect(hashRefreshToken(newRefreshToken)).not.toBe(hashRefreshToken(rawRefreshToken));
  });
}); // end describe('POST /api/v1/auth/refresh')

describe('POST /api/v1/auth/logout', () => {
  test('revokes the current refresh token, clears the cookie, and is idempotent', async () => {
    const registered = await registerUser();
    const rawRefreshToken = getRefreshCookie(registered);

    const loggedOut = await logoutWithCookie(rawRefreshToken);

    expect(loggedOut.status).toBe(204);
    expect(loggedOut.text).toBe('');

    // The revoked token can no longer be used.
    const afterLogout = await refreshWithCookie(rawRefreshToken);
    expect(afterLogout.status).toBe(401);
    expect(afterLogout.body.error.code).toBe('INVALID_REFRESH_TOKEN');

    // Calling logout again is harmless.
    const secondLogout = await logoutWithCookie(rawRefreshToken);
    expect(secondLogout.status).toBe(204);
  });
}); // end describe('POST /api/v1/auth/logout')

describe('GET /api/v1/auth/addresses and POST /api/v1/auth/addresses', () => {
  let customerToken;

  beforeAll(async () => {
    customer = await registerUser({ name: 'Test Customer', email: 'testcust@example.com' });
    customerToken = (await loginUser({ email: 'testcust@example.com', password: DEFAULT_PASSWORD })).body.data.accessToken;
  });

  test('auth required: GET /addresses returns 401 without token', async () => {
    const res = await api.get('/api/v1/auth/addresses');
    expect(res.status).toBe(401);
  });

  test('auth required: POST /addresses returns 401 without token', async () => {
    const res = await api.post('/api/v1/auth/addresses', { address: '123 Test St' });
    expect(res.status).toBe(401);
  });

  test('validation error: POST /addresses with invalid address length returns 400', async () => {
    const res = await api.post('/api/v1/auth/addresses', { address: 'Ab' }, { token: customerToken });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('validation error: POST /addresses with missing lat/lng returns 400', async () => {
    const res = await api.post('/api/v1/auth/addresses', { address: '123 Test St' }, { token: customerToken });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('valid address saved and retrievable', async () => {
    // Save a pickup address
    await api.post('/api/v1/auth/addresses', { label: 'Pickup', address: '123 Test St', lat: 12.9716, lng: 77.5946 }, { token: customerToken });
    // Save a dropoff address
    await api.post('/api/v1/auth/addresses', { label: 'Dropoff', address: '456 Sample Ave', lat: 12.975, lng: 77.6 }, { token: customerToken });
    // Retrieve addresses
    const res = await api.get('/api/v1/auth/addresses', { token: customerToken });
    expect(res.status).toBe(200);
    expect(res.body.data.addresses.length).toBe(2);
    expect(res.body.data.addresses.some((a) => a.label === 'Pickup')).toBe(true);
    expect(res.body.data.addresses.some((a) => a.label === 'Dropoff')).toBe(true);
  });

  test('dedupe: saving same address twice does not create duplicates', async () => {
    const addr = '789 Duplicate Lane';
    await api.post('/api/v1/auth/addresses', { label: 'dup', address: addr, lat: 12.97, lng: 77.6 }, { token: customerToken });
    await api.post('/api/v1/auth/addresses', { label: 'dup', address: addr, lat: 12.97, lng: 77.6 }, { token: customerToken });
    const res = await api.get('/api/v1/auth/addresses', { token: customerToken });
    expect(res.status).toBe(200);
    expect(res.body.data.addresses.length).toBe(1);
  });

  test('cap of 10: saving more than 10 addresses truncates to 10', async () => {
    for (let i = 0; i < 12; i += 1) {
      await api.post('/api/v1/auth/addresses', { label: `addr_${i}`, address: `Addr ${i}`, lat: 12.97, lng: 77.6 }, { token: customerToken });
    }
    const res = await api.get('/api/v1/auth/addresses', { token: customerToken });
    expect(res.status).toBe(200);
    expect(res.body.data.addresses.length).toBe(10);
  });

  test('customer cannot read another user\'s addresses', async () => {
    const other = await registerUser({ name: 'Other User', email: 'other@example.com' });
    const otherToken = (await loginUser({ email: 'other@example.com', password: DEFAULT_PASSWORD })).body.data.accessToken;
    // Save an address under the other user
    await api.post('/api/v1/auth/addresses', { label: 'Other', address: 'Other St', lat: 1, lng: 2 }, { token: otherToken });
    // Customer retrieves their own (empty) addresses
    const res = await api.get('/api/v1/auth/addresses', { token: customerToken });
    expect(res.status).toBe(200);
    expect(res.body.data.addresses.length).toBe(0);
    // Other user retrieves their own
    const otherRes = await api.get('/api/v1/auth/addresses', { token: otherToken });
    expect(otherRes.status).toBe(200);
    expect(otherRes.body.data.addresses.length).toBe(1);
  });
}); // end describe addresses