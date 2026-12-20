import bcrypt from 'bcryptjs';
import { DRIVER_APPROVAL_STATUS } from '../src/constants/driver.js';
import { ORDER_STATUS } from '../src/constants/orderStatus.js';
import { ROLES } from '../src/constants/roles.js';
import { DriverLocation } from '../src/models/driverLocation.model.js';
import { DriverProfile } from '../src/models/driverProfile.model.js';
import { LocationPing } from '../src/models/locationPing.model.js';
import { Order } from '../src/models/order.model.js';
import { User } from '../src/models/user.model.js';
import { deriveOrderOtp } from '../src/services/otp.service.js';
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
    paymentMethod: 'cod',
    ...overrides,
  };
}
async function setDriverLocation(driverId, { lat, lng, updatedAt = new Date(), orderId = undefined }) {
  const set = { location: { type: 'Point', coordinates: [lng, lat] }, updatedAt };
  if (orderId) set.order = orderId;
  await DriverLocation.findOneAndUpdate({ driver: driverId }, { $set: set }, { upsert: true, timestamps: false, setDefaultsOnInsert: true });
}

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(clearTestDb);

test('geofence: stale ping rejected; admin override with reason logged', async () => {
  const admin = await createUser({ name: 'Admin', email: 'admin-geo@example.com', role: ROLES.ADMIN });
  const customer = await createUser({ name: 'Customer', email: 'c-geo@example.com', role: ROLES.CUSTOMER });
  const driver = await createUser({ name: 'Driver', email: 'd-geo@example.com', role: ROLES.DRIVER });
  await DriverProfile.create({ user: driver._id, approvalStatus: DRIVER_APPROVAL_STATUS.APPROVED, vehicleType: 'two_wheeler', vehicleNumber: 'KA01GEO01', isOnline: true });

  const adminToken = await loginAs(admin.email);
  const customerToken = await loginAs(customer.email);
  const driverToken = await loginAs(driver.email);
  const orderRes = await api().post('/api/v1/orders').set(bearer(customerToken)).send(validOrder());
  const orderId = orderRes.body.data.order.id;
  await api().patch(`/api/v1/orders/${orderId}/assign`).set(bearer(adminToken)).send({ driverId: String(driver._id) });

  const order = await Order.findById(orderId).lean();
  const pickupOtp = deriveOrderOtp({ orderId, purpose: 'pickup', nonce: order.otp.pickup.nonce });

  // Stale location
  await setDriverLocation(driver._id, { lat: 12.9716, lng: 77.5946, updatedAt: new Date(Date.now() - 10 * 60 * 1000), orderId });
  const stale = await api().patch(`/api/v1/orders/${orderId}/status`).set(bearer(driverToken)).send({ status: ORDER_STATUS.PICKED_UP, otp: pickupOtp });
  expect(stale.status).toBe(422);
  expect(stale.body.error.code).toBe('GEOFENCE_VIOLATION');

  // Admin override with reason (skips OTP/geofence, logged)
  const override = await api().patch(`/api/v1/orders/${orderId}/status`).set(bearer(adminToken)).send({ status: ORDER_STATUS.PICKED_UP, adminOverrideReason: 'Driver GPS unavailable; pickup confirmed by phone' });
  expect(override.status).toBe(200);
  const updated = await Order.findById(orderId).lean();
  expect(updated.status).toBe(ORDER_STATUS.PICKED_UP);
  const logged = (updated.statusHistory || []).some((h) => String(h.note || '').includes('[ADMIN OVERRIDE OTP:pickup]') && String(h.note || '').includes('GPS unavailable'));
  expect(logged).toBe(true);
});

test('GPS plausibility: rejects implausible jump and does not persist/broadcast', async () => {
  const admin = await createUser({ name: 'Admin', email: 'admin-gps@example.com', role: ROLES.ADMIN });
  const customer = await createUser({ name: 'Customer', email: 'c-gps@example.com', role: ROLES.CUSTOMER });
  const driver = await createUser({ name: 'Driver', email: 'd-gps@example.com', role: ROLES.DRIVER });
  await DriverProfile.create({ user: driver._id, approvalStatus: DRIVER_APPROVAL_STATUS.APPROVED, vehicleType: 'two_wheeler', vehicleNumber: 'KA01GPS01', isOnline: true });
  const adminToken = await loginAs(admin.email);
  const customerToken = await loginAs(customer.email);
  const driverToken = await loginAs(driver.email);

  const orderRes = await api().post('/api/v1/orders').set(bearer(customerToken)).send(validOrder());
  const orderId = orderRes.body.data.order.id;
  await api().patch(`/api/v1/orders/${orderId}/assign`).set(bearer(adminToken)).send({ driverId: String(driver._id) });

  // First ping near pickup (accepted)
  const ok = await api().post(`/api/v1/orders/${orderId}/location`).set(bearer(driverToken)).send({ lat: 12.9716, lng: 77.5946 });
  expect(ok.status).toBe(201);

  // Make previous ping look 30s old so plausibility check applies (delta >= 1s).
  await DriverLocation.updateOne({ driver: driver._id }, { $set: { updatedAt: new Date(Date.now() - 30 * 1000) } }, { timestamps: false });

  // Implausible jump 500km away within 30s
  const bad = await api().post(`/api/v1/orders/${orderId}/location`).set(bearer(driverToken)).send({ lat: 17.3850, lng: 78.4867 });
  expect(bad.status).toBe(422);
  expect(bad.body.error.code).toBe('IMPLAUSIBLE_LOCATION');

  // Not persisted
  const pings = await LocationPing.find({ driver: driver._id }).lean();
  expect(pings.length).toBe(1);
  const snapshot = await DriverLocation.findOne({ driver: driver._id }).lean();
  expect(snapshot.location.coordinates[1]).toBeCloseTo(12.9716, 3);
});

test('two concurrent correct OTP transitions produce exactly one success', async () => {
  const admin = await createUser({ name: 'Admin', email: 'admin-race@example.com', role: ROLES.ADMIN });
  const customer = await createUser({ name: 'Customer', email: 'c-race@example.com', role: ROLES.CUSTOMER });
  const driver = await createUser({ name: 'Driver', email: 'd-race@example.com', role: ROLES.DRIVER });
  await DriverProfile.create({ user: driver._id, approvalStatus: DRIVER_APPROVAL_STATUS.APPROVED, vehicleType: 'two_wheeler', vehicleNumber: 'KA01RACE1', isOnline: true });
  const adminToken = await loginAs(admin.email);
  const customerToken = await loginAs(customer.email);
  const driverToken = await loginAs(driver.email);
  const orderRes = await api().post('/api/v1/orders').set(bearer(customerToken)).send(validOrder());
  const orderId = orderRes.body.data.order.id;
  await api().patch(`/api/v1/orders/${orderId}/assign`).set(bearer(adminToken)).send({ driverId: String(driver._id) });
  await setDriverLocation(driver._id, { lat: 12.9716, lng: 77.5946, orderId });

  const order = await Order.findById(orderId).lean();
  const pickupOtp = deriveOrderOtp({ orderId, purpose: 'pickup', nonce: order.otp.pickup.nonce });

  const [a, b] = await Promise.all([
    api().patch(`/api/v1/orders/${orderId}/status`).set(bearer(driverToken)).send({ status: ORDER_STATUS.PICKED_UP, otp: pickupOtp }),
    api().patch(`/api/v1/orders/${orderId}/status`).set(bearer(driverToken)).send({ status: ORDER_STATUS.PICKED_UP, otp: pickupOtp }),
  ]);
  const statuses = [a.status, b.status].sort();
  expect(statuses).toEqual([200, 409]);
  const final = await Order.findById(orderId).lean();
  expect(final.status).toBe(ORDER_STATUS.PICKED_UP);
});
