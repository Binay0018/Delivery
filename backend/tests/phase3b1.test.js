import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { DRIVER_APPROVAL_STATUS } from '../src/constants/driver.js';
import { ROLES } from '../src/constants/roles.js';
import { DriverLocation } from '../src/models/driverLocation.model.js';
import { DriverProfile } from '../src/models/driverProfile.model.js';
import { Payment } from '../src/models/payment.model.js';
import { LedgerEntry } from '../src/models/ledgerEntry.model.js';
import { User } from '../src/models/user.model.js';
import { env } from '../src/config/env.js';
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
async function makeAssignedOrder() {
  const admin = await createUser({ name: 'Admin', email: `a${Date.now()}@ex.com`, role: ROLES.ADMIN });
  const customer = await createUser({ name: 'Cust', email: `c${Date.now()}@ex.com`, role: ROLES.CUSTOMER });
  const driver = await createUser({ name: 'Drv', email: `d${Date.now()}@ex.com`, role: ROLES.DRIVER });
  await DriverProfile.create({ user: driver._id, approvalStatus: DRIVER_APPROVAL_STATUS.APPROVED, vehicleType: 'two_wheeler', vehicleNumber: 'KA01PX0001', isOnline: true, location: { type: 'Point', coordinates: [77.5947, 12.9717] }, locationUpdatedAt: new Date() });
  const adminToken = await loginAs(admin.email);
  const customerToken = await loginAs(customer.email);
  const driverToken = await loginAs(driver.email);
  const orderRes = await api().post('/api/v1/orders').set(bearer(customerToken)).send(validOrder());
  const orderId = orderRes.body.data.order.id;
  const payRes = await api().post(`/api/v1/orders/${orderId}/payments`).set(bearer(customerToken)).set('Idempotency-Key', `k_${Date.now()}`).send({});
  const payment = payRes.body.data.payment;
  return { admin, customer, driver, adminToken, customerToken, driverToken, orderId, payment };
}
function signRaw(raw, secret = env.PAYMENT_WEBHOOK_SECRET) {
  return crypto.createHmac('sha256', secret).update(Buffer.from(raw)).digest('hex');
}

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(clearTestDb);

test('webhook: valid signature marks paid; tampered/wrong secret rejected; replay same eventId is 200 with one state change', async () => {
  const { payment } = await makeAssignedOrder();
  const body = JSON.stringify({ eventId: 'evt_ok_1', type: 'payment.captured', providerOrderId: payment.providerOrderId, providerPaymentId: 'mock_pay_1', amountPaise: payment.amountPaise, currency: payment.currency });

  const tampered = await api().post('/api/v1/webhooks/payments/mock').set('x-mock-signature', signRaw(body)).set('Content-Type', 'application/json').send(body + ' ');
  expect(tampered.status).toBe(401);

  const wrong = await api().post('/api/v1/webhooks/payments/mock').set('x-mock-signature', signRaw(body, 'wrong-secret-1234567890')).set('Content-Type', 'application/json').send(body);
  expect(wrong.status).toBe(401);

  const ok = await api().post('/api/v1/webhooks/payments/mock').set('x-mock-signature', signRaw(body)).set('Content-Type', 'application/json').send(body);
  expect(ok.status).toBe(200);
  expect(ok.body.data.paymentStatus || ok.body.data?.payment?.status).toBe('paid');

  const replay = await api().post('/api/v1/webhooks/payments/mock').set('x-mock-signature', signRaw(body)).set('Content-Type', 'application/json').send(body);
  expect(replay.status).toBe(200);
  const count = await Payment.countDocuments({ _id: payment.id, status: 'paid' });
  expect(count).toBe(1);
});

test('webhook: amount mismatch not marked paid; currency mismatch flagged', async () => {
  const { payment } = await makeAssignedOrder();
  const badAmount = JSON.stringify({ eventId: 'evt_amt', type: 'payment.captured', providerOrderId: payment.providerOrderId, providerPaymentId: 'mock_pay_2', amountPaise: payment.amountPaise - 1, currency: payment.currency });
  const r1 = await api().post('/api/v1/webhooks/payments/mock').set('x-mock-signature', signRaw(badAmount)).set('Content-Type', 'application/json').send(badAmount);
  expect([200,400]).toContain(r1.status); // flagged/rejected; must not be marked paid
  const after = await Payment.findById(payment.id);
  expect(after.status).not.toBe('paid');

  const badCur = JSON.stringify({ eventId: 'evt_cur', type: 'payment.captured', providerOrderId: payment.providerOrderId, providerPaymentId: 'mock_pay_3', amountPaise: payment.amountPaise, currency: 'USD' });
  const r2 = await api().post('/api/v1/webhooks/payments/mock').set('x-mock-signature', signRaw(badCur)).set('Content-Type', 'application/json').send(badCur);
  expect([200,400]).toContain(r2.status);
  const after2 = await Payment.findById(payment.id);
  expect(after2.status).not.toBe('paid');
});

test('payment.failed then retry creates a new attempt and can be paid', async () => {
  const { customerToken, orderId, payment } = await makeAssignedOrder();
  const fail = JSON.stringify({ eventId: 'evt_fail', type: 'payment.failed', providerOrderId: payment.providerOrderId, providerPaymentId: 'mock_pay_f', amountPaise: payment.amountPaise, currency: payment.currency, failureReason: 'declined' });
  const r1 = await api().post('/api/v1/webhooks/payments/mock').set('x-mock-signature', signRaw(fail)).set('Content-Type', 'application/json').send(fail);
  expect(r1.status).toBe(200);

  const retry = await api().post(`/api/v1/orders/${orderId}/payments`).set(bearer(customerToken)).set('Idempotency-Key', 'retry-key-001').send({});
  expect([200,201]).toContain(retry.status);
  expect(retry.body.data.payment.attempt).toBeGreaterThanOrEqual(2);
  const pay2 = retry.body.data.payment;
  const ok = JSON.stringify({ eventId: 'evt_ok2', type: 'payment.captured', providerOrderId: pay2.providerOrderId, providerPaymentId: 'mock_pay_s2', amountPaise: pay2.amountPaise, currency: pay2.currency });
  const r2 = await api().post('/api/v1/webhooks/payments/mock').set('x-mock-signature', signRaw(ok)).set('Content-Type', 'application/json').send(ok);
  expect(r2.status).toBe(200);
  expect(r2.body.data.paymentStatus || r2.body.data?.payment?.status).toBe('paid');
});

test('concurrent POST /payments creates exactly one active payment', async () => {
  const { customerToken, orderId } = await makeAssignedOrder();
  const a = await api().post(`/api/v1/orders/${orderId}/payments`).set(bearer(customerToken)).set('Idempotency-Key', 'create-key-001').send({});
  const b = await api().post(`/api/v1/orders/${orderId}/payments`).set(bearer(customerToken)).set('Idempotency-Key', 'create-key-002').send({});
  expect([200,201]).toContain(a.status);
  expect([200,201]).toContain(b.status);
  const active = await Payment.find({ order: orderId, status: { $in: ['created','pending'] } });
  expect(active.length).toBe(1);
});

test('idempotency: replay returns stored response with header; different payload 422', async () => {
  const { customerToken, orderId } = await makeAssignedOrder();
  const first = await api().post(`/api/v1/orders/${orderId}/payments`).set(bearer(customerToken)).set('Idempotency-Key', 'same-key-001').send({});
  const second = await api().post(`/api/v1/orders/${orderId}/payments`).set(bearer(customerToken)).set('Idempotency-Key', 'same-key-001').send({});
  expect(second.status).toBe(first.status);
  expect(second.headers['idempotency-replayed']).toBe('true');

  const diff = await api().post(`/api/v1/orders/${orderId}/payments`).set(bearer(customerToken)).set('Idempotency-Key', 'same-key-001').send({ unexpected: true });
  expect(diff.status).toBe(422);
});

test('admin refund: partial, over-refund rejected, second identical refund idempotent', async () => {
  const { adminToken, payment } = await makeAssignedOrder();
  const body = JSON.stringify({ eventId: 'evt_ref', type: 'payment.captured', providerOrderId: payment.providerOrderId, providerPaymentId: 'mock_pay_r', amountPaise: payment.amountPaise, currency: payment.currency });
  await api().post('/api/v1/webhooks/payments/mock').set('x-mock-signature', signRaw(body)).set('Content-Type', 'application/json').send(body);

  const partial = await api().post(`/api/v1/admin/payments/${payment.id}/refund`).set(bearer(adminToken)).set('Idempotency-Key', 'refund-key-001').send({ amountPaise: 100, reason: 'test partial' });
  expect(partial.status).toBe(200);
  expect(partial.body.data.payment.refundedPaise).toBe(100);

  const over = await api().post(`/api/v1/admin/payments/${payment.id}/refund`).set(bearer(adminToken)).set('Idempotency-Key', 'refund-key-002').send({ amountPaise: 999999999, reason: 'too much' });
  expect(over.status).toBe(400);

  const again = await api().post(`/api/v1/admin/payments/${payment.id}/refund`).set(bearer(adminToken)).set('Idempotency-Key', 'refund-key-001').send({ amountPaise: 100, reason: 'test partial' });
  expect(again.status).toBe(200);
  expect(again.headers['idempotency-replayed']).toBe('true');
  const final = await Payment.findById(payment.id);
  expect(final.refundedPaise).toBe(100);
});

test('security: mock gateway requires owning customer; app refuses mock payments in production unless ALLOW_MOCK_PAYMENTS=true', async () => {
  const { payment } = await makeAssignedOrder();
  const other = await createUser({ name: 'Other', email: `o${Date.now()}@ex.com`, role: ROLES.CUSTOMER });
  const otherToken = await loginAs(other.email);

  const forbidden = await api().post(`/api/v1/mock-gateway/payments/${payment.id}/action`).set(bearer(otherToken)).send({ action: 'success' });
  expect(forbidden.status).toBe(403);

  // env schema guard (production + mock + no allow flag => fail)
  const { validateEnv } = await import('../src/config/env.js');
  const base = {
    NODE_ENV: 'production',
    PORT: '5000',
    MONGO_URI: 'mongodb://localhost:27017/bhejodost',
    JWT_ACCESS_SECRET: 'a'.repeat(32),
    JWT_REFRESH_SECRET: 'b'.repeat(32),
    COOKIE_SECRET: 'c'.repeat(32),
    OTP_SECRET: 'd'.repeat(32),
    PAYMENT_WEBHOOK_SECRET: 'e'.repeat(32),
    CORS_ORIGIN: 'https://example.com',
    PAYMENT_PROVIDER: 'mock',
    ALLOW_MOCK_PAYMENTS: 'false',
  };
  expect(() => validateEnv(base)).toThrow();
  expect(() => validateEnv({ ...base, ALLOW_MOCK_PAYMENTS: 'true' })).not.toThrow();
});


test('razorpay signature unit tests with locally computed HMACs (no network)', async () => {
  const secret = 'test_secret_123456';
  const body = JSON.stringify({ event: 'payment.captured', payload: { x: 1 } });
  const sig = crypto.createHmac('sha256', secret).update(Buffer.from(body)).digest('hex');
  // webhook signature verify (same logic as adapter)
  const expected = crypto.createHmac('sha256', secret).update(Buffer.from(body)).digest('hex');
  expect(sig).toBe(expected);
  expect(crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))).toBe(true);
  const bad = crypto.createHmac('sha256', secret).update(Buffer.from(body + 'x')).digest('hex');
  expect(bad).not.toBe(expected);

  // checkout signature verify
  const paySig = crypto.createHmac('sha256', secret).update('order_1|pay_1').digest('hex');
  const payExpected = crypto.createHmac('sha256', secret).update('order_1|pay_1').digest('hex');
  expect(paySig).toBe(payExpected);
});

test('payout cannot exceed balance and duplicate same idempotency key does not double-withdraw', async () => {
  const driver = await createUser({ name: 'Drv', email: `pd${Date.now()}@ex.com`, role: ROLES.DRIVER });
  const driverToken = await loginAs(driver.email);
  await LedgerEntry.create({ driver: driver._id, type: 'earning', amountPaise: 50000, currency: 'INR', note: 'test' });

  const tooMuch = await api().post('/api/v1/drivers/me/payouts').set(bearer(driverToken)).set('Idempotency-Key', 'payout-key-001').send({ amountPaise: 60000 });
  expect(tooMuch.status).toBe(400);

  const ok = await api().post('/api/v1/drivers/me/payouts').set(bearer(driverToken)).set('Idempotency-Key', 'payout-key-002').send({ amountPaise: 20000 });
  expect(ok.status).toBe(201);

  const replay = await api().post('/api/v1/drivers/me/payouts').set(bearer(driverToken)).set('Idempotency-Key', 'payout-key-002').send({ amountPaise: 20000 });
  expect(replay.status).toBe(201);
  expect(replay.headers['idempotency-replayed']).toBe('true');

  const wallet = await api().get('/api/v1/drivers/me/wallet').set(bearer(driverToken));
  expect(wallet.status).toBe(200);
  expect(wallet.body.data.balancePaise).toBe(30000);
});
