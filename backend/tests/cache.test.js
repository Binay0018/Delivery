import { jest } from '@jest/globals';
import bcrypt from 'bcryptjs';
import { ORDER_STATUS } from '../src/constants/orderStatus.js';
import { ROLES } from '../src/constants/roles.js';
import { DriverLocation } from '../src/models/driverLocation.model.js';
import { LocationPing } from '../src/models/locationPing.model.js';
import { Order } from '../src/models/order.model.js';
import { User } from '../src/models/user.model.js';
import { clearTestDb, connectTestDb, disconnectTestDb } from './helpers/db.js';
import { DEFAULT_PASSWORD, api } from './helpers/http.js';
import { ensureApprovedDriverProfile } from './helpers/driver.js';

jest.setTimeout(20000);

async function createUser({
  name = 'Test User',
  email,
  role = ROLES.CUSTOMER,
  password = DEFAULT_PASSWORD,
}) {
  const passwordHash = await bcrypt.hash(password, 4);
  return User.create({ name, email, passwordHash, role });
}

async function loginAs(email, password = DEFAULT_PASSWORD) {
  const res = await api().post('/api/v1/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.data.accessToken;
}

function bearer(token) {
  return { Authorization: `Bearer ${token}` };
}

function validOrder() {
  return {
    pickup: { address: '12 MG Road, Bengaluru', lat: 12.9716, lng: 77.5946 },
    dropoff: { address: '45 Church Street, Bengaluru', lat: 12.9756, lng: 77.6036 },
    recipient: { name: 'Ravi Kumar', phone: '+91 98765 43210' },
    parcel: { description: 'Small electronics box', weightKg: 1.5 },
    notes: 'Call on arrival',
  };
}

async function createOrder(customerToken) {
  const res = await api()
    .post('/api/v1/orders')
    .set(bearer(customerToken))
    .send(validOrder());
  expect(res.status).toBe(201);
  return res.body.data.order;
}

async function assignOrder(adminToken, orderId, driverId) {
  await ensureApprovedDriverProfile(driverId);
  const res = await api()
    .patch(`/api/v1/orders/${orderId}/assign`)
    .set(bearer(adminToken))
    .send({ driverId });
  expect(res.status).toBe(200);
  return res.body.data.order;
}

async function seedActors() {
  const customer = await createUser({ name: 'Asha', email: 'asha@example.com' });
  const otherCustomer = await createUser({ name: 'Bala', email: 'bala@example.com' });
  const driver = await createUser({
    name: 'Driver One',
    email: 'driver1@example.com',
    role: ROLES.DRIVER,
  });
  const admin = await createUser({ name: 'Admin', email: 'admin@example.com', role: ROLES.ADMIN });

  return {
    customer,
    otherCustomer,
    driver,
    admin,
    tokens: {
      customer: await loginAs('asha@example.com'),
      otherCustomer: await loginAs('bala@example.com'),
      driver: await loginAs('driver1@example.com'),
      admin: await loginAs('admin@example.com'),
    },
  };
}

function getOrder(token, orderId) {
  return api().get(`/api/v1/orders/${orderId}`).set(bearer(token));
}

function postLocation(token, orderId, body) {
  return api()
    .post(`/api/v1/orders/${orderId}/location`)
    .set(bearer(token))
    .send(body);
}

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(clearTestDb);

describe('Cache-aside reads', () => {
  test('order detail reads are cached, still authorized, and invalidated on updates', async () => {
    const { driver, tokens } = await seedActors();
    const order = await createOrder(tokens.customer);

    const first = await getOrder(tokens.customer, order.id);
    expect(first.status).toBe(200);
    expect(first.body.data.order.notes).toBe('Call on arrival');

    // Bypass the service: the cached copy should still be served.
    await Order.updateOne(
      { _id: order.id },
      { $set: { notes: 'Updated directly in MongoDB' } },
    );

    const cached = await getOrder(tokens.customer, order.id);
    expect(cached.status).toBe(200);
    expect(cached.body.data.order.notes).toBe('Call on arrival');

    // Authorization is enforced on every hit, including cached ones.
    const forbidden = await getOrder(tokens.otherCustomer, order.id);
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.error.code).toBe('ORDER_ACCESS_DENIED');

    // A service write invalidates the cache; the next read sees fresh data.
    await assignOrder(tokens.admin, order.id, driver._id);

    const fresh = await getOrder(tokens.customer, order.id);
    expect(fresh.status).toBe(200);
    expect(fresh.body.data.order.status).toBe(ORDER_STATUS.ASSIGNED);
    expect(fresh.body.data.order.notes).toBe('Updated directly in MongoDB');

    // Cache hits still work for the newly assigned driver.
    const asDriver = await getOrder(tokens.driver, order.id);
    expect(asDriver.status).toBe(200);
    expect(asDriver.body.data.order.id).toBe(order.id);
  });

  test('latest location reads are cached and invalidated by a new ping', async () => {
    const { driver, tokens } = await seedActors();
    const order = await createOrder(tokens.customer);
    await assignOrder(tokens.admin, order.id, driver._id);

    const firstPing = await postLocation(tokens.driver, order.id, {
      lat: 12.91,
      lng: 77.51,
      accuracyMeters: 6,
    });
    expect(firstPing.status).toBe(201);

    const firstRead = await api()
      .get(`/api/v1/orders/${order.id}/location`)
      .set(bearer(tokens.customer));
    expect(firstRead.status).toBe(200);
    expect(firstRead.body.data.location.lat).toBe(12.91);

    // Insert a newer ping directly in MongoDB without going through the
    // service, so the cache invalidation hook does not run.
    const newer = await LocationPing.create({
      driver: driver._id,
      order: order.id,
      location: { type: 'Point', coordinates: [77.61, 13.01] },
      recordedAt: new Date(),
    });

    const cachedRead = await api()
      .get(`/api/v1/orders/${order.id}/location`)
      .set(bearer(tokens.customer));
    expect(cachedRead.status).toBe(200);
    expect(cachedRead.body.data.location.lat).toBe(12.91);

    // History is not cached, confirming MongoDB already has the newer ping.
    const history = await api()
      .get(`/api/v1/orders/${order.id}/location/history`)
      .set(bearer(tokens.customer));
    expect(history.status).toBe(200);
    expect(history.body.data.locations[0].id).toBe(newer._id.toString());

    // Wait a tick so the next server-assigned recordedAt is strictly newer.
    await new Promise((resolve) => setTimeout(resolve, 20));

    // The follow-up ping is ~44 km away; make the previous snapshot stale
    // (>10 min) so this cache-invalidation test does not assert GPS speed.
    await DriverLocation.updateOne(
      { driver: driver._id },
      { $set: { updatedAt: new Date(Date.now() - 11 * 60 * 1000) } },
      { timestamps: false },
    );

    // A real ping through the service invalidates the cache.
    const latestPing = await postLocation(tokens.driver, order.id, {
      lat: 13.25,
      lng: 77.75,
    });
    expect(latestPing.status).toBe(201);

    const freshRead = await api()
      .get(`/api/v1/orders/${order.id}/location`)
      .set(bearer(tokens.customer));
    expect(freshRead.status).toBe(200);
    expect(freshRead.body.data.location).toMatchObject({
      id: latestPing.body.data.location.id,
      lat: 13.25,
      lng: 77.75,
    });
  });
});
