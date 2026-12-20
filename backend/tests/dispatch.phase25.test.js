import bcrypt from 'bcryptjs';
import { DRIVER_APPROVAL_STATUS, OFFER_STATUS } from '../src/constants/driver.js';
import { ORDER_STATUS } from '../src/constants/orderStatus.js';
import { ROLES } from '../src/constants/roles.js';
import { DriverOffer } from '../src/models/driverOffer.model.js';
import { DriverProfile } from '../src/models/driverProfile.model.js';
import { Order } from '../src/models/order.model.js';
import { User } from '../src/models/user.model.js';
import { sweepExpiredOffers } from '../src/services/dispatch.service.js';
import { clearTestDb, connectTestDb, disconnectTestDb } from './helpers/db.js';
import { DEFAULT_PASSWORD, api } from './helpers/http.js';

async function createUser({ name = 'Test User', email, role = ROLES.CUSTOMER, password = DEFAULT_PASSWORD }) {
  const passwordHash = await bcrypt.hash(password, 4);
  return User.create({ name, email, passwordHash, role });
}
async function loginAs(email, password = DEFAULT_PASSWORD) {
  const res = await api().post('/api/v1/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.data.accessToken;
}
function bearer(token) { return { Authorization: `Bearer ${token}` }; }
function validOrder(overrides = {}) {
  return {
    pickup: { address: '12 MG Road, Bengaluru', lat: 12.9716, lng: 77.5946 },
    dropoff: { address: '45 Church Street, Bengaluru', lat: 12.9756, lng: 77.6036 },
    recipient: { name: 'Ravi Kumar', phone: '+91 98765 43210' },
    parcel: { description: 'Small electronics box', weightKg: 1.5 },
    serviceType: 'two_wheeler',
    ...overrides,
  };
}
async function createOrderAs(token, body = validOrder()) {
  const res = await api().post('/api/v1/orders').set(bearer(token)).send(body);
  expect(res.status).toBe(201);
  return res.body.data.order;
}
async function seedApprovedDriver({ name, email, lat = 12.9719, lng = 77.5948, vehicleType = 'two_wheeler' }) {
  const driver = await createUser({ name, email, role: ROLES.DRIVER });
  const token = await loginAs(email);
  await DriverProfile.findOneAndUpdate(
    { user: driver._id },
    { $set: { user: driver._id, approvalStatus: DRIVER_APPROVAL_STATUS.APPROVED, vehicleType, vehicleNumber: `KA01${email.slice(0,2).toUpperCase()}1234`, isOnline: true, location: { type: 'Point', coordinates: [lng, lat] }, locationUpdatedAt: new Date(), onlineSince: new Date() } },
    { upsert: true, returnDocument: 'after', runValidators: true },
  );
  return { driver, token };
}

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(clearTestDb);

describe('Phase 2.5 dispatch fixes', () => {
  test('no drivers -> no_driver_found and customer can retry after a driver comes online', async () => {
    await createUser({ name: 'Customer', email: 'ndf@example.com', role: ROLES.CUSTOMER });
    const customerToken = await loginAs('ndf@example.com');

    const order = await createOrderAs(customerToken, validOrder());
    const stored = await Order.findById(order.id);
    expect(stored.status).toBe(ORDER_STATUS.NO_DRIVER_FOUND);
    expect(stored.dispatch.status).toBe('exhausted');

    const { token: driverToken } = await seedApprovedDriver({ name: 'Late Driver', email: 'late@example.com', lat: 12.9718, lng: 77.5949 });
    const retry = await api().post(`/api/v1/orders/${order.id}/retry-dispatch`).set(bearer(customerToken)).send({});
    expect(retry.status).toBe(200);
    expect(retry.body.data.order.status).toBe(ORDER_STATUS.PENDING);

    const offers = await api().get('/api/v1/drivers/me/offers?status=pending').set(bearer(driverToken));
    expect(offers.status).toBe(200);
    expect(offers.body.data.offers.length).toBe(1);
  });

  test('concurrent sweeps expire an offer only once and advance dispatch', async () => {
    await createUser({ name: 'Customer', email: 'sweep@example.com', role: ROLES.CUSTOMER });
    const { token: d1 } = await seedApprovedDriver({ name: 'D1', email: 'd1@example.com', lat: 12.9717, lng: 77.5947 });
    const { driver: d2 } = await seedApprovedDriver({ name: 'D2', email: 'd2@example.com', lat: 12.9719, lng: 77.5949 });
    const customerToken = await loginAs('sweep@example.com');

    const order = await createOrderAs(customerToken, validOrder());
    const first = await DriverOffer.findOne({ order: order.id, status: OFFER_STATUS.PENDING });
    expect(first).toBeTruthy();

    // Force expiry in the past.
    await DriverOffer.updateOne({ _id: first._id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });

    await Promise.all([sweepExpiredOffers({ now: new Date() }), sweepExpiredOffers({ now: new Date() })]);

    const expired = await DriverOffer.findById(first._id);
    expect(expired.status).toBe(OFFER_STATUS.EXPIRED);

    const allOffers = await DriverOffer.find({ order: order.id }).lean();
    // first expired, then next driver offered once
    const expiredCount = allOffers.filter((o) => o.status === OFFER_STATUS.EXPIRED).length;
    const pendingCount = allOffers.filter((o) => o.status === OFFER_STATUS.PENDING).length;
    expect(expiredCount).toBe(1);
    expect(pendingCount).toBe(1);
    expect(String(allOffers.find((o) => o.status === OFFER_STATUS.PENDING).driver)).toBe(String(d2._id));
    // d1 should not be offered again
    const d1Offers = allOffers.filter((o) => String(o.driver) === String(first.driver));
    expect(d1Offers).toHaveLength(1);
  });
});
