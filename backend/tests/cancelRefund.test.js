import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { DRIVER_APPROVAL_STATUS } from '../src/constants/driver.js';
import { ROLES } from '../src/constants/roles.js';
import { DriverProfile } from '../src/models/driverProfile.model.js';
import { Order } from '../src/models/order.model.js';
import { Payment } from '../src/models/payment.model.js';
import { LedgerEntry } from '../src/models/ledgerEntry.model.js';
import { User } from '../src/models/user.model.js';
import { env } from '../src/config/env.js';
import { deriveOrderOtp } from '../src/services/otp.service.js';
import { DriverLocation } from '../src/models/driverLocation.model.js';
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
    paymentMethod: 'online',
    ...overrides,
  };
}
function signRaw(raw, secret = env.PAYMENT_WEBHOOK_SECRET) {
  return crypto.createHmac('sha256', secret).update(Buffer.from(raw)).digest('hex');
}
async function setDriverLocation(driverId, { lat, lng, orderId }) {
  await DriverLocation.findOneAndUpdate(
    { driver: driverId },
    { $set: { order: orderId, location: { type: 'Point', coordinates: [lng, lat] }, updatedAt: new Date() } },
    { upsert: true, timestamps: false, setDefaultsOnInsert: true },
  );
}

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(clearTestDb);

test('cancel PAID online after assignment charges fee: partial refund, fee stored, driver gets 80%', async () => {
  const admin = await createUser({ name: 'Admin', email: 'a1@ex.com', role: ROLES.ADMIN });
  const customer = await createUser({ name: 'Cust', email: 'c1@ex.com', role: ROLES.CUSTOMER });
  const driver = await createUser({ name: 'Drv', email: 'd1@ex.com', role: ROLES.DRIVER });
  await DriverProfile.create({ user: driver._id, approvalStatus: DRIVER_APPROVAL_STATUS.APPROVED, vehicleType: 'two_wheeler', vehicleNumber: 'KA01PX0001', isOnline: true, location: { type: 'Point', coordinates: [77.5947, 12.9717] }, locationUpdatedAt: new Date() });
  const adminToken = await loginAs(admin.email);
  const customerToken = await loginAs(customer.email);

  const orderRes = await api().post('/api/v1/orders').set(bearer(customerToken)).set('Idempotency-Key', 'book-fee-0001').send(validOrder());
  const orderId = orderRes.body.data.order.id;
  const payRes = await api().post(`/api/v1/orders/${orderId}/payments`).set(bearer(customerToken)).set('Idempotency-Key', 'pay-fee-0001').send({});
  const payment = payRes.body.data.payment;
  const body = JSON.stringify({ eventId: 'evt_fee', type: 'payment.captured', providerOrderId: payment.providerOrderId, providerPaymentId: 'mock_pay_fee', amountPaise: payment.amountPaise, currency: payment.currency });
  await api().post('/api/v1/webhooks/payments/mock').set('x-mock-signature', signRaw(body)).set('Content-Type', 'application/json').send(body);
  await api().patch(`/api/v1/orders/${orderId}/assign`).set(bearer(adminToken)).send({ driverId: String(driver._id) });

  const cancelled = await api().patch(`/api/v1/orders/${orderId}/cancel`).set(bearer(customerToken)).set('Idempotency-Key', 'cancel-fee-001').send({ reason: 'changed mind' });
  expect(cancelled.status).toBe(200);
  expect(cancelled.body.data.order.cancellationFeePaise).toBe(3000);
  expect(cancelled.body.data.order.payment.status).toBe('partially_refunded');
  expect(cancelled.body.data.order.payment.refundPaise).toBe(payment.amountPaise - 3000);

  const p = await Payment.findById(payment.id);
  expect(p.status).toBe('partially_refunded');
  expect(p.refundedPaise).toBe(payment.amountPaise - 3000);

  const comp = await LedgerEntry.findOne({ order: orderId, type: 'cancellation_compensation' });
  expect(comp).toBeTruthy();
  expect(comp.amountPaise).toBe(2400); // 80% of 3000
});

test('cancel while pending (paid online) gives full refund, no fee', async () => {
  const customer = await createUser({ name: 'Cust', email: 'c2@ex.com', role: ROLES.CUSTOMER });
  const customerToken = await loginAs(customer.email);
  const orderRes = await api().post('/api/v1/orders').set(bearer(customerToken)).set('Idempotency-Key', 'book-pend-001').send(validOrder());
  const orderId = orderRes.body.data.order.id;
  const payRes = await api().post(`/api/v1/orders/${orderId}/payments`).set(bearer(customerToken)).set('Idempotency-Key', 'pay-pend-001').send({});
  const payment = payRes.body.data.payment;
  const body = JSON.stringify({ eventId: 'evt_pend', type: 'payment.captured', providerOrderId: payment.providerOrderId, providerPaymentId: 'mock_pay_pend', amountPaise: payment.amountPaise, currency: payment.currency });
  await api().post('/api/v1/webhooks/payments/mock').set('x-mock-signature', signRaw(body)).set('Content-Type', 'application/json').send(body);

  const cancelled = await api().patch(`/api/v1/orders/${orderId}/cancel`).set(bearer(customerToken)).set('Idempotency-Key', 'cancel-pend-001').send({ reason: 'changed mind' });
  expect(cancelled.status).toBe(200);
  expect(cancelled.body.data.order.cancellationFeePaise).toBe(0);
  expect(cancelled.body.data.order.payment.status).toBe('refunded');
  expect(cancelled.body.data.order.payment.refundPaise).toBe(payment.amountPaise);
});

test('cancel in no_driver_found (paid online) gives full refund, no fee', async () => {
  const customer = await createUser({ name: 'Cust', email: 'c3@ex.com', role: ROLES.CUSTOMER });
  const customerToken = await loginAs(customer.email);
  const orderRes = await api().post('/api/v1/orders').set(bearer(customerToken)).set('Idempotency-Key', 'book-ndf-0001').send(validOrder());
  const orderId = orderRes.body.data.order.id;
  const payRes = await api().post(`/api/v1/orders/${orderId}/payments`).set(bearer(customerToken)).set('Idempotency-Key', 'pay-ndf-0001').send({});
  const payment = payRes.body.data.payment;
  const body = JSON.stringify({ eventId: 'evt_ndf', type: 'payment.captured', providerOrderId: payment.providerOrderId, providerPaymentId: 'mock_pay_ndf', amountPaise: payment.amountPaise, currency: payment.currency });
  await api().post('/api/v1/webhooks/payments/mock').set('x-mock-signature', signRaw(body)).set('Content-Type', 'application/json').send(body);

  // force to no_driver_found
  await Order.updateOne({ _id: orderId }, { $set: { status: 'no_driver_found', 'dispatch.status': 'no_driver_found' } });
  const cancelled = await api().patch(`/api/v1/orders/${orderId}/cancel`).set(bearer(customerToken)).set('Idempotency-Key', 'cancel-ndf-001').send({ reason: 'changed mind' });
  expect(cancelled.status).toBe(200);
  expect(cancelled.body.data.order.cancellationFeePaise).toBe(0);
  expect(cancelled.body.data.order.payment.status).toBe('refunded');
  expect(cancelled.body.data.order.payment.refundPaise).toBe(payment.amountPaise);
});

test('cancel after pickup is rejected', async () => {
  const admin = await createUser({ name: 'Admin', email: 'a4@ex.com', role: ROLES.ADMIN });
  const customer = await createUser({ name: 'Cust', email: 'c4@ex.com', role: ROLES.CUSTOMER });
  const driver = await createUser({ name: 'Drv', email: 'd4@ex.com', role: ROLES.DRIVER });
  await DriverProfile.create({ user: driver._id, approvalStatus: DRIVER_APPROVAL_STATUS.APPROVED, vehicleType: 'two_wheeler', vehicleNumber: 'KA01PX0004', isOnline: true, location: { type: 'Point', coordinates: [77.5947, 12.9717] }, locationUpdatedAt: new Date() });
  const adminToken = await loginAs(admin.email);
  const customerToken = await loginAs(customer.email);
  const driverToken = await loginAs(driver.email);

  const orderRes = await api().post('/api/v1/orders').set(bearer(customerToken)).set('Idempotency-Key', 'book-pick-001').send(validOrder({ paymentMethod: 'cod' }));
  const orderId = orderRes.body.data.order.id;
  await api().patch(`/api/v1/orders/${orderId}/assign`).set(bearer(adminToken)).send({ driverId: String(driver._id) });
  await setDriverLocation(driver._id, { lat: 12.9716, lng: 77.5946, orderId });
  const o = await Order.findById(orderId).lean();
  const pickupOtp = deriveOrderOtp({ orderId, purpose: 'pickup', nonce: o.otp.pickup.nonce });
  const picked = await api().patch(`/api/v1/orders/${orderId}/status`).set(bearer(driverToken)).set('Idempotency-Key', 'pick-001').send({ status: 'picked_up', otp: pickupOtp });
  expect(picked.status).toBe(200);

  const cancelled = await api().patch(`/api/v1/orders/${orderId}/cancel`).set(bearer(customerToken)).set('Idempotency-Key', 'cancel-pick-001').send({ reason: 'too late' });
  expect(cancelled.status).toBe(409);
});
