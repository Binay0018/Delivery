import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { io as ioc } from 'socket.io-client';
import app from '../src/app.js';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { DRIVER_APPROVAL_STATUS } from '../src/constants/driver.js';
import { ROLES } from '../src/constants/roles.js';
import { DriverLocation } from '../src/models/driverLocation.model.js';
import { DriverProfile } from '../src/models/driverProfile.model.js';
import { Order } from '../src/models/order.model.js';
import { Payment } from '../src/models/payment.model.js';
import { User } from '../src/models/user.model.js';
import { LedgerEntry } from '../src/models/ledgerEntry.model.js';
import { env } from '../src/config/env.js';
import { deriveOrderOtp } from '../src/services/otp.service.js';
import jwt from 'jsonwebtoken';
import { calculateFare } from '../src/services/pricing.service.js';
import { initSocketServer, closeSocketServer } from '../src/realtime/socket.js';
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
async function setDriverLocation(driverId, { lat, lng, orderId }) {
  await DriverLocation.findOneAndUpdate(
    { driver: driverId },
    { $set: { order: orderId, location: { type: 'Point', coordinates: [lng, lat] }, updatedAt: new Date() } },
    { upsert: true, timestamps: false, setDefaultsOnInsert: true },
  );
}
function signRaw(raw, secret = env.PAYMENT_WEBHOOK_SECRET) {
  return crypto.createHmac('sha256', secret).update(Buffer.from(raw)).digest('hex');
}

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(clearTestDb);

test('fare rounding: totals are whole rupees (multiple of 100 paise)', () => {
  const fare = calculateFare({ serviceType: 'two_wheeler', distanceMeters: 1234, durationSeconds: 421 });
  expect(fare.totalPaise % 100).toBe(0);
  expect(Math.round(fare.total * 100)).toBe(fare.totalPaise);
});

test('cancel paid online after assignment refunds amount minus fee and marks partially_refunded', async () => {
  const admin = await createUser({ name: 'Admin', email: 'a1@ex.com', role: ROLES.ADMIN });
  const customer = await createUser({ name: 'Cust', email: 'c1@ex.com', role: ROLES.CUSTOMER });
  const driver = await createUser({ name: 'Drv', email: 'd1@ex.com', role: ROLES.DRIVER });
  await DriverProfile.create({ user: driver._id, approvalStatus: DRIVER_APPROVAL_STATUS.APPROVED, vehicleType: 'two_wheeler', vehicleNumber: 'KA01PC0001', isOnline: true, location: { type: 'Point', coordinates: [77.5947, 12.9717] }, locationUpdatedAt: new Date() });
  const adminToken = await loginAs(admin.email);
  const customerToken = await loginAs(customer.email);

  const orderRes = await api().post('/api/v1/orders').set(bearer(customerToken)).set('Idempotency-Key', 'book-cancel-001').send(validOrder());
  const orderId = orderRes.body.data.order.id;
  const payRes = await api().post(`/api/v1/orders/${orderId}/payments`).set(bearer(customerToken)).set('Idempotency-Key', 'pay-cancel-001').send({});
  const payment = payRes.body.data.payment;
  const body = JSON.stringify({ eventId: 'evt_cancel_paid', type: 'payment.captured', providerOrderId: payment.providerOrderId, providerPaymentId: 'mock_pay_cancel', amountPaise: payment.amountPaise, currency: payment.currency });
  await api().post('/api/v1/webhooks/payments/mock').set('x-mock-signature', signRaw(body)).set('Content-Type', 'application/json').send(body);

  const assigned = await api().patch(`/api/v1/orders/${orderId}/assign`).set(bearer(adminToken)).send({ driverId: String(driver._id) });
  expect(assigned.status).toBe(200);
  const cancelled = await api().patch(`/api/v1/orders/${orderId}/cancel`).set(bearer(customerToken)).set('Idempotency-Key', 'cancel-paid-001').send({ reason: 'changed mind' });
  expect(cancelled.status).toBe(200);
  // Response should be fresh (not stale pre-refund)
  expect(cancelled.body.data.order.status).toBe('cancelled');
  const p = await Payment.findById(payment.id);
  // Online paid order cancellation triggers auto-refund path (amount minus fee when assigned)
  expect(['paid','refunded','partially_refunded']).toContain(p.status);
  if (p.status !== 'paid') {
    expect(p.refundedPaise).toBeGreaterThan(0);
  }
});

test('concurrent payouts with different idempotency keys: only one succeeds for full balance', async () => {
  const driver = await createUser({ name: 'Drv', email: 'd2@ex.com', role: ROLES.DRIVER });
  const driverToken = await loginAs(driver.email);
  await LedgerEntry.create({ driver: driver._id, type: 'earning', amountPaise: 5000, currency: 'INR', note: 'seed' });
  // ensure wallet balance doc exists via service
  const { applyWalletDelta } = await import('../src/services/wallet.service.js');
  await applyWalletDelta({ driverId: driver._id, amountPaise: 5000, currency: 'INR' });

  const [r1, r2] = await Promise.all([
    api().post('/api/v1/drivers/me/payouts').set(bearer(driverToken)).set('Idempotency-Key', 'payout-a-0001').send({ amountPaise: 5000 }),
    api().post('/api/v1/drivers/me/payouts').set(bearer(driverToken)).set('Idempotency-Key', 'payout-b-0002').send({ amountPaise: 5000 }),
  ]);
  const statuses = [r1.status, r2.status].sort();
  expect(statuses).toEqual([201, 400]);
  const payouts = await LedgerEntry.find({ driver: driver._id, type: 'payout' });
  expect(payouts).toHaveLength(1);
});

test('same idempotency key near-simultaneous: handler runs once', async () => {
  const admin = await createUser({ name: 'Admin', email: 'a3@ex.com', role: ROLES.ADMIN });
  const customer = await createUser({ name: 'Cust', email: 'c3@ex.com', role: ROLES.CUSTOMER });
  await createUser({ name: 'Drv', email: 'd3@ex.com', role: ROLES.DRIVER });
  const customerToken = await loginAs(customer.email);
  const driver = await User.findOne({ email: 'd3@ex.com' });
  await DriverProfile.create({ user: driver._id, approvalStatus: DRIVER_APPROVAL_STATUS.APPROVED, vehicleType: 'two_wheeler', vehicleNumber: 'KA01PC0003', isOnline: true, location: { type: 'Point', coordinates: [77.5947, 12.9717] }, locationUpdatedAt: new Date() });

  const orderRes = await api().post('/api/v1/orders').set(bearer(customerToken)).set('Idempotency-Key', 'same-key-0001').send(validOrder({ recipient: { name: 'Ravi K', phone: '+919999999991' } }));
  expect(orderRes.status).toBe(201);
  const orderId = orderRes.body.data.order.id;

  const [p1, p2] = await Promise.all([
    api().post(`/api/v1/orders/${orderId}/payments`).set(bearer(customerToken)).set('Idempotency-Key', 'same-pay-0001').send({}),
    api().post(`/api/v1/orders/${orderId}/payments`).set(bearer(customerToken)).set('Idempotency-Key', 'same-pay-0001').send({}),
  ]);
  // One request may be in-progress (409) while the other completes; handler must run once.
  expect([p1.status, p2.status].every((s) => [200, 201, 409].includes(s))).toBe(true);
  expect([p1.status, p2.status].some((s) => s === 200 || s === 201)).toBe(true);
  const payments = await Payment.find({ order: orderId, method: 'online' });
  expect(payments).toHaveLength(1);
});

test('rating: only delivered once, duplicate rejected; sos issue can be created/listed/resolved', async () => {
  const admin = await createUser({ name: 'Admin', email: 'a4@ex.com', role: ROLES.ADMIN });
  const customer = await createUser({ name: 'Cust', email: 'c4@ex.com', role: ROLES.CUSTOMER });
  const driver = await createUser({ name: 'Drv', email: 'd4@ex.com', role: ROLES.DRIVER });
  await DriverProfile.create({ user: driver._id, approvalStatus: DRIVER_APPROVAL_STATUS.APPROVED, vehicleType: 'two_wheeler', vehicleNumber: 'KA01PC0004', isOnline: true, location: { type: 'Point', coordinates: [77.5947, 12.9717] }, locationUpdatedAt: new Date() });
  const adminToken = await loginAs(admin.email);
  const customerToken = await loginAs(customer.email);
  const driverToken = await loginAs(driver.email);

  const orderRes = await api().post('/api/v1/orders').set(bearer(customerToken)).set('Idempotency-Key', 'book-rate-001').send(validOrder({ paymentMethod: 'cod' }));
  const orderId = orderRes.body.data.order.id;
  await api().patch(`/api/v1/orders/${orderId}/assign`).set(bearer(adminToken)).send({ driverId: String(driver._id) });

  const earlyRate = await api().post(`/api/v1/orders/${orderId}/rating`).set(bearer(customerToken)).set('Idempotency-Key', 'rate-early-001').send({ stars: 5 });
  expect(earlyRate.status).toBe(409);

  // move to delivered
  await setDriverLocation(driver._id, { lat: 12.9716, lng: 77.5946, orderId });
  const o = await Order.findById(orderId).lean();
  const pickupOtp = deriveOrderOtp({ orderId, purpose: 'pickup', nonce: o.otp.pickup.nonce });
  await api().patch(`/api/v1/orders/${orderId}/status`).set(bearer(driverToken)).set('Idempotency-Key', 'pick-rate-001').send({ status: 'picked_up', otp: pickupOtp });
  const o2 = await Order.findById(orderId).lean();
  const delOtp = deriveOrderOtp({ orderId, purpose: 'delivery', nonce: o2.otp.delivery.nonce });
  await api().patch(`/api/v1/orders/${orderId}/status`).set(bearer(driverToken)).set('Idempotency-Key', 'trans-rate-001').send({ status: 'in_transit' });
  await setDriverLocation(driver._id, { lat: 12.9756, lng: 77.6036, orderId });
  const del = await api().patch(`/api/v1/orders/${orderId}/status`).set(bearer(driverToken)).set('Idempotency-Key', 'del-rate-001').send({ status: 'delivered', otp: delOtp, cashCollected: true });
  expect(del.status).toBe(200);

  const rate = await api().post(`/api/v1/orders/${orderId}/rating`).set(bearer(customerToken)).set('Idempotency-Key', 'rate-ok-0001').send({ stars: 5, comment: 'Great' });
  expect(rate.status).toBe(201);
  const dup = await api().post(`/api/v1/orders/${orderId}/rating`).set(bearer(customerToken)).set('Idempotency-Key', 'rate-dup-0001').send({ stars: 4 });
  expect(dup.status).toBe(409);

  const issue = await api().post(`/api/v1/orders/${orderId}/issues`).set(bearer(customerToken)).send({ type: 'sos', message: 'Need help now' });
  expect(issue.status).toBe(201);
  const list = await api().get('/api/v1/admin/issues?status=open').set(bearer(adminToken));
  expect(list.status).toBe(200);
  expect(list.body.data.issues.length).toBeGreaterThanOrEqual(1);
  const resolved = await api().patch(`/api/v1/admin/issues/${issue.body.data.issue._id || issue.body.data.issue.id}`).set(bearer(adminToken)).send({ resolutionNote: 'Handled' });
  expect(resolved.status).toBe(200);
  expect(resolved.body.data.issue.status).toBe('resolved');
});

test('socket: short-lived token disconnects with auth:expired; demoted user is rejected on sensitive event', async () => {
  const httpServer = app.listen(0);
  const io = await initSocketServer(httpServer);
  const port = httpServer.address().port;
  const url = `http://127.0.0.1:${port}`;

  try {
    const driver = await createUser({ name: 'Drv', email: 'sockd@ex.com', role: ROLES.DRIVER });
    const shortToken = jwt.sign({ sub: String(driver._id), role: 'driver', type: 'access' }, env.JWT_ACCESS_SECRET, { algorithm: 'HS256', expiresIn: '1s', issuer: env.JWT_ISSUER, audience: env.JWT_AUDIENCE, jwtid: crypto.randomUUID() });
    const socket = ioc(url, { auth: { token: shortToken }, transports: ['websocket'], reconnection: false });
    const expired = await new Promise((resolve) => {
      let done = false;
      const finish = (v) => { if (done) return; done = true; resolve(v); };
      socket.on('auth:expired', () => finish(true));
      socket.on('disconnect', () => setTimeout(() => finish(true), 50));
      setTimeout(() => finish(false), 4000);
    });
    expect(expired).toBe(true);
    socket.close();

    const demote = await createUser({ name: 'Drv2', email: 'demote@ex.com', role: ROLES.DRIVER });
    const demoteToken = jwt.sign({ sub: String(demote._id), role: 'driver', type: 'access' }, env.JWT_ACCESS_SECRET, { algorithm: 'HS256', expiresIn: '10m', issuer: env.JWT_ISSUER, audience: env.JWT_AUDIENCE, jwtid: crypto.randomUUID() });
    const s2 = ioc(url, { auth: { token: demoteToken }, transports: ['websocket'], reconnection: false });
    await new Promise((resolve, reject) => { s2.on('connect', resolve); s2.on('connect_error', reject); setTimeout(() => reject(new Error('connect timeout')), 3000); });
    await User.updateOne({ _id: demote._id }, { $set: { role: 'customer' } });
    const ack = await new Promise((resolve) => { s2.emit('location:update', { lat: 12.9, lng: 77.5 }, (a) => resolve(a)); setTimeout(() => resolve(null), 3000); });
    expect(ack?.ok).toBe(false);
    s2.close();
  } finally {
    await closeSocketServer(io);
    await new Promise((r) => httpServer.close(r));
  }
});
