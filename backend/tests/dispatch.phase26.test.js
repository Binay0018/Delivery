import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { DRIVER_APPROVAL_STATUS, OFFER_STATUS } from '../src/constants/driver.js';
import { ORDER_STATUS } from '../src/constants/orderStatus.js';
import { ROLES } from '../src/constants/roles.js';
import { DriverOffer } from '../src/models/driverOffer.model.js';
import { DriverProfile } from '../src/models/driverProfile.model.js';
import { Order } from '../src/models/order.model.js';
import { User } from '../src/models/user.model.js';
import { startDispatchScheduler, stopDispatchScheduler, sweepExpiredOffers } from '../src/services/dispatch.service.js';
import { recordDriverLocation } from '../src/services/location.service.js';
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

describe('Phase 2.6 cleanup', () => {
  test('location ping updates DriverProfile.location and affects dispatch selection', async () => {
    await createUser({ name: 'Customer', email: 'loc@example.com', role: ROLES.CUSTOMER });
    const customerToken = await loginAs('loc@example.com');

    // Driver A is near by stale profile, but ping moves them far away.
    const { driver: driverA } = await seedApprovedDriver({ name: 'Driver A', email: 'a@example.com', lat: 12.9717, lng: 77.5947 });
    // Driver B starts far, then pings near pickup.
    const { driver: driverB } = await seedApprovedDriver({ name: 'Driver B', email: 'b@example.com', lat: 20.0, lng: 78.0 });

    // Make A far via a real location ping (same path used by REST/socket service).
    const orderForPing = await createOrderAs(customerToken, validOrder());
    await Order.updateOne({ _id: orderForPing.id }, { $set: { driver: driverA._id, status: ORDER_STATUS.ASSIGNED, assignedAt: new Date(), 'dispatch.status': 'assigned' } });
    await DriverProfile.updateOne({ user: driverA._id }, { $set: { activeOrder: orderForPing.id } });

    await recordDriverLocation({
      actor: { _id: driverA._id, role: ROLES.DRIVER },
      orderId: orderForPing.id,
      input: { lat: 20.1, lng: 78.1, accuracyMeters: 10 },
    });

    // Move B near pickup and clear active order so dispatch can consider them.
    const orderForPingB = await createOrderAs(customerToken, validOrder());
    await Order.updateOne({ _id: orderForPingB.id }, { $set: { driver: driverB._id, status: ORDER_STATUS.ASSIGNED, assignedAt: new Date(), 'dispatch.status': 'assigned' } });
    await DriverProfile.updateOne({ user: driverB._id }, { $set: { activeOrder: orderForPingB.id } });
    await recordDriverLocation({
      actor: { _id: driverB._id, role: ROLES.DRIVER },
      orderId: orderForPingB.id,
      input: { lat: 12.9718, lng: 77.5948, accuracyMeters: 8 },
    });
    // Free both drivers for the dispatch under test (A is far now, B is near).
    await Order.updateOne({ _id: orderForPingB.id }, { $set: { status: ORDER_STATUS.DELIVERED, deliveredAt: new Date() } });
    await DriverProfile.updateOne({ user: driverA._id }, { $set: { activeOrder: null } });
    await DriverProfile.updateOne({ user: driverB._id }, { $set: { activeOrder: null } });

    const profileA = await DriverProfile.findOne({ user: driverA._id });
    const profileB = await DriverProfile.findOne({ user: driverB._id });
    expect(profileA.location.coordinates).toEqual([78.1, 20.1]);
    expect(profileB.location.coordinates).toEqual([77.5948, 12.9718]);
    expect(profileA.locationUpdatedAt).toBeTruthy();

    const order = await createOrderAs(customerToken, validOrder());
    const offers = await DriverOffer.find({ order: order.id, status: OFFER_STATUS.PENDING }).lean();
    expect(offers).toHaveLength(1);
    expect(String(offers[0].driver)).toBe(String(driverB._id));
  });

  test('driver goes offline while holding pending offer -> offer cancelled and next driver offered', async () => {
    await createUser({ name: 'Customer', email: 'off@example.com', role: ROLES.CUSTOMER });
    const customerToken = await loginAs('off@example.com');
    const { token: t1, driver: d1 } = await seedApprovedDriver({ name: 'D1', email: 'd1off@example.com', lat: 12.9717, lng: 77.5947 });
    const { token: t2, driver: d2 } = await seedApprovedDriver({ name: 'D2', email: 'd2off@example.com', lat: 12.9722, lng: 77.5952 });

    const order = await createOrderAs(customerToken, validOrder());
    const first = await DriverOffer.findOne({ order: order.id, status: OFFER_STATUS.PENDING }).lean();
    expect(String(first.driver)).toBe(String(d1._id));

    const offlineRes = await api().patch('/api/v1/drivers/me/availability').set(bearer(t1)).send({ isOnline: false });
    expect(offlineRes.status).toBe(200);

    const offers = await DriverOffer.find({ order: order.id }).sort({ createdAt: 1 }).lean();
    const d1Offer = offers.find((o) => String(o.driver) === String(d1._id));
    const d2Pending = offers.find((o) => String(o.driver) === String(d2._id) && o.status === OFFER_STATUS.PENDING);
    expect(d1Offer.status).toBe(OFFER_STATUS.CANCELLED);
    expect(d2Pending).toBeTruthy();
  });

  test('pending offer survives restart (scheduler re-init) and still expires/advances', async () => {
    await createUser({ name: 'Customer', email: 'restart@example.com', role: ROLES.CUSTOMER });
    const customerToken = await loginAs('restart@example.com');
    const { driver: d1 } = await seedApprovedDriver({ name: 'D1', email: 'd1r@example.com', lat: 12.9717, lng: 77.5947 });
    const { driver: d2 } = await seedApprovedDriver({ name: 'D2', email: 'd2r@example.com', lat: 12.9722, lng: 77.5952 });

    const order = await createOrderAs(customerToken, validOrder());
    const first = await DriverOffer.findOne({ order: order.id, status: OFFER_STATUS.PENDING });
    expect(String(first.driver)).toBe(String(d1._id));

    // simulate restart: stop/start scheduler
    startDispatchScheduler();
    stopDispatchScheduler();
    startDispatchScheduler();

    await DriverOffer.updateOne({ _id: first._id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    await sweepExpiredOffers({ now: new Date() });

    const offers = await DriverOffer.find({ order: order.id }).sort({ createdAt: 1 }).lean();
    expect(offers.find((o) => String(o.driver) === String(d1._id)).status).toBe(OFFER_STATUS.EXPIRED);
    expect(offers.some((o) => String(o.driver) === String(d2._id) && o.status === OFFER_STATUS.PENDING)).toBe(true);

    stopDispatchScheduler();
  });
});
