import bcrypt from 'bcryptjs';
import { DRIVER_APPROVAL_STATUS } from '../src/constants/driver.js';
import { ORDER_STATUS } from '../src/constants/orderStatus.js';
import { ROLES } from '../src/constants/roles.js';
import { DriverLocation } from '../src/models/driverLocation.model.js';
import { DriverProfile } from '../src/models/driverProfile.model.js';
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
    paymentMethod: 'mock_upi',
    ...overrides,
  };
}
async function setDriverLocation(driverId, { lat, lng, updatedAt = new Date() }) {
  await DriverLocation.findOneAndUpdate(
    { driver: driverId },
    { $set: { location: { type: 'Point', coordinates: [lng, lat] }, updatedAt } },
    { upsert: true, returnDocument: 'after' },
  );
}

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(clearTestDb);

test('Phase 3a: server-issued OTP (derived), customer can read active stage, driver cannot, wrong/lockout, geofence gate, delivery creates earnings', async () => {
  const admin = await createUser({ name: 'Admin', email: 'admin3a@example.com', role: ROLES.ADMIN });
  const customer = await createUser({ name: 'Customer', email: 'c3a@example.com', role: ROLES.CUSTOMER });
  const otherCustomer = await createUser({ name: 'Other', email: 'c3b@example.com', role: ROLES.CUSTOMER });
  const driver = await createUser({ name: 'Driver', email: 'd3a@example.com', role: ROLES.DRIVER });
  await DriverProfile.create({ user: driver._id, approvalStatus: DRIVER_APPROVAL_STATUS.APPROVED, vehicleType: 'two_wheeler', vehicleNumber: 'KA01PH3A01', isOnline: true, location: { type: 'Point', coordinates: [77.5947, 12.9717] }, locationUpdatedAt: new Date() });

  const adminToken = await loginAs(admin.email);
  const customerToken = await loginAs(customer.email);
  const otherToken = await loginAs(otherCustomer.email);
  const driverToken = await loginAs(driver.email);

  const orderRes = await api().post('/api/v1/orders').set(bearer(customerToken)).send(validOrder());
  expect(orderRes.status).toBe(201);
  const orderId = orderRes.body.data.order.id;

  // Payment still works (Phase 3 untouched).
  const intent = await api().post(`/api/v1/orders/${orderId}/payment/intent`).set(bearer(customerToken)).send({});
  expect(intent.status).toBe(200);
  const confirm = await api().post(`/api/v1/orders/${orderId}/payment/confirm`).set(bearer(customerToken)).send({});
  expect(confirm.status).toBe(200);
  expect(confirm.body.data.order.payment.status).toBe('paid');

  // Assign (manual admin assign). This should issue pickup OTP.
  const assign = await api().patch(`/api/v1/orders/${orderId}/assign`).set(bearer(adminToken)).send({ driverId: String(driver._id) });
  expect([200, 409]).toContain(assign.status);
  const assignedOrder = (await Order.findById(orderId)).toObject();
  expect(assignedOrder.status).toBe(ORDER_STATUS.ASSIGNED);
  expect(assignedOrder.otp.pickup.nonce).toBeTruthy();
  expect(assignedOrder.otp.pickup.attemptCount).toBe(0);

  // Customer can read active pickup OTP; other customer cannot; driver cannot.
  const otpRes = await api().get(`/api/v1/orders/${orderId}/otp`).set(bearer(customerToken));
  expect(otpRes.status).toBe(200);
  expect(otpRes.body.data.otp.purpose).toBe('pickup');
  expect(otpRes.body.data.otp.code).toMatch(/^\d{4}$/);

  const driverOtp = await api().get(`/api/v1/orders/${orderId}/otp`).set(bearer(driverToken));
  expect(driverOtp.status).toBe(403);
  const otherOtp = await api().get(`/api/v1/orders/${orderId}/otp`).set(bearer(otherToken));
  expect(otherOtp.status).toBe(403);

  // Derived code matches server.
  const expectedPickup = deriveOrderOtp({ orderId, purpose: 'pickup', nonce: assignedOrder.otp.pickup.nonce });
  expect(otpRes.body.data.otp.code).toBe(expectedPickup);

  // Geofence: driver far away cannot pick up.
  await setDriverLocation(driver._id, { lat: 12.99, lng: 77.7 }); // far
  const farPickup = await api().patch(`/api/v1/orders/${orderId}/status`).set(bearer(driverToken)).send({ status: ORDER_STATUS.PICKED_UP, otp: expectedPickup });
  expect(farPickup.status).toBe(422);
  expect(farPickup.body.error.code).toBe('GEOFENCE_VIOLATION');

  // Move driver near pickup.
  await setDriverLocation(driver._id, { lat: 12.9717, lng: 77.5947 });

  // Wrong OTP increments attempts and does not change status.
  const wrong = await api().patch(`/api/v1/orders/${orderId}/status`).set(bearer(driverToken)).send({ status: ORDER_STATUS.PICKED_UP, otp: '0000' });
  expect(wrong.status).toBe(400);
  expect(wrong.body.error.code).toBe('OTP_INVALID');
  const afterWrong = await Order.findById(orderId).lean();
  expect(afterWrong.status).toBe(ORDER_STATUS.ASSIGNED);
  expect(afterWrong.otp.pickup.attemptCount).toBe(1);

  // Correct OTP picks up; delivery OTP is issued on pickup.
  const pickup = await api().patch(`/api/v1/orders/${orderId}/status`).set(bearer(driverToken)).send({ status: ORDER_STATUS.PICKED_UP, otp: expectedPickup });
  expect(pickup.status).toBe(200);
  const picked = await Order.findById(orderId).lean();
  expect(picked.status).toBe(ORDER_STATUS.PICKED_UP);
  expect(picked.otp.pickup.verifiedAt).toBeTruthy();
  expect(picked.otp.delivery.nonce).toBeTruthy();
  expect(picked.otp.delivery.nonce).not.toBe(picked.otp.pickup.nonce);

  // Customer can now read delivery OTP (pickup stage no longer active).
  const deliveryOtpRes = await api().get(`/api/v1/orders/${orderId}/otp`).set(bearer(customerToken));
  expect(deliveryOtpRes.status).toBe(200);
  expect(deliveryOtpRes.body.data.otp.purpose).toBe('delivery');
  const expectedDelivery = deriveOrderOtp({ orderId, purpose: 'delivery', nonce: picked.otp.delivery.nonce });
  expect(deliveryOtpRes.body.data.otp.code).toBe(expectedDelivery);

  // Move to in_transit (no OTP gate) then deliver with geofence + OTP.
  const inTransit = await api().patch(`/api/v1/orders/${orderId}/status`).set(bearer(driverToken)).send({ status: ORDER_STATUS.IN_TRANSIT });
  expect(inTransit.status).toBe(200);

  // Far from drop -> geofence fail
  await setDriverLocation(driver._id, { lat: 12.9717, lng: 77.5947 }); // near pickup but far from drop
  const farDeliver = await api().patch(`/api/v1/orders/${orderId}/status`).set(bearer(driverToken)).send({ status: ORDER_STATUS.DELIVERED, otp: expectedDelivery });
  expect(farDeliver.status).toBe(422);
  expect(farDeliver.body.error.code).toBe('GEOFENCE_VIOLATION');

  await setDriverLocation(driver._id, { lat: 12.9756, lng: 77.6036 }); // near drop
  const delivered = await api().patch(`/api/v1/orders/${orderId}/status`).set(bearer(driverToken)).send({ status: ORDER_STATUS.DELIVERED, otp: expectedDelivery });
  expect(delivered.status).toBe(200);

  const earnings = await api().get('/api/v1/drivers/me/earnings').set(bearer(driverToken));
  expect(earnings.status).toBe(200);
  expect(earnings.body.data.count).toBe(1);
  expect(earnings.body.data.total).toBeGreaterThan(0);
});

test('Phase 3a: 5 wrong OTP attempts lock purpose; admin override unlocks with reason logged', async () => {
  const admin = await createUser({ name: 'Admin', email: 'admin-lock@example.com', role: ROLES.ADMIN });
  const customer = await createUser({ name: 'Customer', email: 'c-lock@example.com', role: ROLES.CUSTOMER });
  const driver = await createUser({ name: 'Driver', email: 'd-lock@example.com', role: ROLES.DRIVER });
  await DriverProfile.create({ user: driver._id, approvalStatus: DRIVER_APPROVAL_STATUS.APPROVED, vehicleType: 'two_wheeler', vehicleNumber: 'KA01PH3A02', isOnline: true, location: { type: 'Point', coordinates: [77.5947, 12.9717] }, locationUpdatedAt: new Date() });

  const adminToken = await loginAs(admin.email);
  const customerToken = await loginAs(customer.email);
  const driverToken = await loginAs(driver.email);

  const orderRes = await api().post('/api/v1/orders').set(bearer(customerToken)).send(validOrder());
  const orderId = orderRes.body.data.order.id;
  await api().patch(`/api/v1/orders/${orderId}/assign`).set(bearer(adminToken)).send({ driverId: String(driver._id) });
  await setDriverLocation(driver._id, { lat: 12.9716, lng: 77.5946 });

  for (let i = 0; i < 4; i += 1) {
    const r = await api().patch(`/api/v1/orders/${orderId}/status`).set(bearer(driverToken)).send({ status: ORDER_STATUS.PICKED_UP, otp: '0000' });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('OTP_INVALID');
  }
  const fifth = await api().patch(`/api/v1/orders/${orderId}/status`).set(bearer(driverToken)).send({ status: ORDER_STATUS.PICKED_UP, otp: '0000' });
  expect(fifth.status).toBe(423);
  expect(fifth.body.error.code).toBe('OTP_LOCKED');

  const sixth = await api().patch(`/api/v1/orders/${orderId}/status`).set(bearer(driverToken)).send({ status: ORDER_STATUS.PICKED_UP, otp: '0000' });
  expect(sixth.status).toBe(423);
  expect(sixth.body.error.code).toBe('OTP_LOCKED');

  // Admin override unlocks (reason logged).
  const override = await api().post(`/api/v1/admin/orders/${orderId}/otp/override`).set(bearer(adminToken)).send({ purpose: 'pickup', reason: 'Customer phone unreachable; verified manually' });
  expect(override.status).toBe(200);

  const order = await Order.findById(orderId).lean();
  expect(order.otp.pickup.lockedAt).toBeNull();
  expect(order.otp.pickup.attemptCount).toBe(0);
  const logged = (order.statusHistory || []).some((h) => String(h.note || '').includes('[OTP OVERRIDE:pickup]') && String(h.note || '').includes('verified manually'));
  expect(logged).toBe(true);
});

test('Phase 3a: OTP wrong-stage 409 for customer', async () => {
  const admin = await createUser({ name: 'Admin', email: 'admin-ws@example.com', role: ROLES.ADMIN });
  const customer = await createUser({ name: 'Customer', email: 'c-ws@example.com', role: ROLES.CUSTOMER });
  const driver = await createUser({ name: 'Driver', email: 'd-ws@example.com', role: ROLES.DRIVER });
  await DriverProfile.create({ user: driver._id, approvalStatus: DRIVER_APPROVAL_STATUS.APPROVED, vehicleType: 'two_wheeler', vehicleNumber: 'KA01PH3A03', isOnline: true, location: { type: 'Point', coordinates: [77.5947, 12.9717] }, locationUpdatedAt: new Date() });
  const adminToken = await loginAs(admin.email);
  const customerToken = await loginAs(customer.email);
  const orderRes = await api().post('/api/v1/orders').set(bearer(customerToken)).send(validOrder());
  const orderId = orderRes.body.data.order.id;

  const beforeAssign = await api().get(`/api/v1/orders/${orderId}/otp`).set(bearer(customerToken));
  expect(beforeAssign.status).toBe(409);

  await api().patch(`/api/v1/orders/${orderId}/assign`).set(bearer(adminToken)).send({ driverId: String(driver._id) });
  const assigned = await api().get(`/api/v1/orders/${orderId}/otp`).set(bearer(customerToken));
  expect(assigned.status).toBe(200);
  expect(assigned.body.data.otp.purpose).toBe('pickup');
});
