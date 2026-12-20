import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { ROLES } from '../src/constants/roles.js';
import { User } from '../src/models/user.model.js';
import { clearTestDb, connectTestDb, disconnectTestDb } from './helpers/db.js';
import { DEFAULT_PASSWORD, api } from './helpers/http.js';

async function createUser({
  name = 'Test User',
  email,
  password = DEFAULT_PASSWORD,
  role = ROLES.CUSTOMER,
}) {
  const passwordHash = await bcrypt.hash(password, 4);
  return User.create({ name, email, passwordHash, role });
}

async function loginAs(email, password = DEFAULT_PASSWORD) {
  const res = await api().post('/api/v1/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.data.accessToken;
}

function getUsers(accessToken, query = '') {
  return api()
    .get(`/api/v1/admin/users${query}`)
    .set('Authorization', `Bearer ${accessToken}`);
}

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(clearTestDb);

describe('RBAC on /api/v1/admin', () => {
  test('rejects unauthenticated requests with 401', async () => {
    const noToken = await api().get('/api/v1/admin/users');
    expect(noToken.status).toBe(401);
    expect(noToken.body.error.code).toBe('UNAUTHORIZED');

    const badToken = await api()
      .get('/api/v1/admin/users')
      .set('Authorization', 'Bearer garbage.token.value');
    expect(badToken.status).toBe(401);
    expect(badToken.body.error.code).toBe('INVALID_ACCESS_TOKEN');
  });

  test('allows only admins to list users (customer and driver get 403)', async () => {
    await createUser({ name: 'Customer', email: 'customer@example.com', role: ROLES.CUSTOMER });
    await createUser({ name: 'Driver', email: 'driver@example.com', role: ROLES.DRIVER });
    await createUser({ name: 'Admin', email: 'admin@example.com', role: ROLES.ADMIN });

    const customerToken = await loginAs('customer@example.com');
    const driverToken = await loginAs('driver@example.com');
    const adminToken = await loginAs('admin@example.com');

    const customerRes = await getUsers(customerToken);
    expect(customerRes.status).toBe(403);
    expect(customerRes.body.error.code).toBe('FORBIDDEN');

    const driverRes = await getUsers(driverToken);
    expect(driverRes.status).toBe(403);
    expect(driverRes.body.error.code).toBe('FORBIDDEN');

    const adminRes = await getUsers(adminToken);
    expect(adminRes.status).toBe(200);
    expect(adminRes.body.data.users).toHaveLength(3);
    expect(adminRes.body.meta).toEqual({
      page: 1,
      limit: 20,
      total: 3,
      totalPages: 1,
    });

    for (const user of adminRes.body.data.users) {
      expect(user.passwordHash).toBeUndefined();
      expect(user.id).toEqual(expect.any(String));
    }
  });

  test('filters by role, paginates, and validates query parameters', async () => {
    await createUser({ name: 'Customer', email: 'customer@example.com', role: ROLES.CUSTOMER });
    await createUser({ name: 'Driver One', email: 'driver1@example.com', role: ROLES.DRIVER });
    await createUser({ name: 'Driver Two', email: 'driver2@example.com', role: ROLES.DRIVER });
    await createUser({ name: 'Driver Three', email: 'driver3@example.com', role: ROLES.DRIVER });
    await createUser({ name: 'Admin', email: 'admin@example.com', role: ROLES.ADMIN });

    const adminToken = await loginAs('admin@example.com');

    const pageOne = await getUsers(adminToken, '?role=driver&page=1&limit=2');
    expect(pageOne.status).toBe(200);
    expect(pageOne.body.data.users).toHaveLength(2);
    expect(pageOne.body.data.users.every((user) => user.role === 'driver')).toBe(true);
    expect(pageOne.body.meta).toEqual({
      page: 1,
      limit: 2,
      total: 3,
      totalPages: 2,
    });

    const pageTwo = await getUsers(adminToken, '?role=driver&page=2&limit=2');
    expect(pageTwo.status).toBe(200);
    expect(pageTwo.body.data.users).toHaveLength(1);
    expect(pageTwo.body.meta.page).toBe(2);

    const badLimit = await getUsers(adminToken, '?limit=500');
    expect(badLimit.status).toBe(400);
    expect(badLimit.body.error.code).toBe('VALIDATION_ERROR');

    const unknownQueryParam = await getUsers(adminToken, '?sort=name');
    expect(unknownQueryParam.status).toBe(400);
    expect(unknownQueryParam.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('admin can change roles, and the change applies to existing access tokens immediately', async () => {
    await createUser({ name: 'Customer', email: 'customer@example.com', role: ROLES.CUSTOMER });
    await createUser({ name: 'Admin', email: 'admin@example.com', role: ROLES.ADMIN });

    const customerToken = await loginAs('customer@example.com');
    const adminToken = await loginAs('admin@example.com');

    // Before promotion: customer token is forbidden.
    expect((await getUsers(customerToken)).status).toBe(403);

    const customer = await User.findOne({ email: 'customer@example.com' });

    const promote = await api()
      .patch(`/api/v1/admin/users/${customer._id}/role`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: ROLES.ADMIN });
    expect(promote.status).toBe(200);
    expect(promote.body.data.user.role).toBe(ROLES.ADMIN);
    expect(promote.body.data.user.passwordHash).toBeUndefined();

    // The SAME customer access token now works, because authenticate() reloads
    // the user from MongoDB instead of trusting the role inside the JWT forever.
    expect((await getUsers(customerToken)).status).toBe(200);

    // Demote again: the same token loses access immediately.
    const demote = await api()
      .patch(`/api/v1/admin/users/${customer._id}/role`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: ROLES.DRIVER });
    expect(demote.status).toBe(200);
    expect(demote.body.data.user.role).toBe(ROLES.DRIVER);
    expect((await getUsers(customerToken)).status).toBe(403);
  });

  test('admin cannot remove their own admin role, and invalid updates are rejected', async () => {
    const admin = await createUser({
      name: 'Admin',
      email: 'admin@example.com',
      role: ROLES.ADMIN,
    });
    await createUser({
      name: 'Customer',
      email: 'customer@example.com',
      role: ROLES.CUSTOMER,
    });
    const adminToken = await loginAs('admin@example.com');
    const customer = await User.findOne({ email: 'customer@example.com' });

    const selfDemote = await api()
      .patch(`/api/v1/admin/users/${admin._id}/role`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: ROLES.CUSTOMER });
    expect(selfDemote.status).toBe(400);
    expect(selfDemote.body.error.code).toBe('CANNOT_CHANGE_OWN_ROLE');

    // ObjectId hex strings are case-insensitive: an uppercase own id must not bypass the guard.
    const selfDemoteUppercase = await api()
      .patch(`/api/v1/admin/users/${admin._id.toString().toUpperCase()}/role`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: ROLES.CUSTOMER });
    expect(selfDemoteUppercase.status).toBe(400);
    expect(selfDemoteUppercase.body.error.code).toBe('CANNOT_CHANGE_OWN_ROLE');

    const invalidRole = await api()
      .patch(`/api/v1/admin/users/${customer._id}/role`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'superadmin' });
    expect(invalidRole.status).toBe(400);
    expect(invalidRole.body.error.code).toBe('VALIDATION_ERROR');

    const invalidId = await api()
      .patch('/api/v1/admin/users/not-an-object-id/role')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: ROLES.DRIVER });
    expect(invalidId.status).toBe(400);
    expect(invalidId.body.error.code).toBe('VALIDATION_ERROR');

    const missingUser = await api()
      .patch(`/api/v1/admin/users/${new mongoose.Types.ObjectId()}/role`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: ROLES.DRIVER });
    expect(missingUser.status).toBe(404);
    expect(missingUser.body.error.code).toBe('USER_NOT_FOUND');
  });
});
