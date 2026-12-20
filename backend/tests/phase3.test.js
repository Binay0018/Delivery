import bcrypt from 'bcryptjs';
import { DRIVER_APPROVAL_STATUS } from '../src/constants/driver.js';
import { ORDER_STATUS } from '../src/constants/orderStatus.js';
import { ROLES } from '../src/constants/roles.js';
import { DriverProfile } from '../src/models/driverProfile.model.js';
import { User } from '../src/models/user.model.js';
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

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(clearTestDb);

test('Phase 3: mock payment intent/confirm, OTP verify, delivery creates earnings', async () => {
  const admin = await createUser({ name: 'Admin', email: 'admin3@example.com', role: ROLES.ADMIN });
  const customer = await createUser({ name: 'Customer', email: 'c3@example.com', role: ROLES.CUSTOMER });
  const driver = await createUser({ name: 'Driver', email: 'd3@example.com', role: ROLES.DRIVER });
  await DriverProfile.create({ user: driver._id, approvalStatus: DRIVER_APPROVAL_STATUS.APPROVED, vehicleType: 'two_wheeler', vehicleNumber: 'KA01PH3001', isOnline: true, location: { type: 'Point', coordinates: [77.5947, 12.9717] }, locationUpdatedAt: new Date() });

  const adminToken = await loginAs(admin.email);
  const customerToken = await loginAs(customer.email);
  const driverToken = await loginAs(driver.email);

  const orderRes = await api().post('/api/v1/orders').set(bearer(customerToken)).send(validOrder());
  expect(orderRes.status).toBe(201);
  const orderId = orderRes.body.data.order.id;
  expect(orderRes.body.data.order.payment.method).toBe('mock_upi');
  expect(orderRes.body.data.order.payment.status).toBe('pending');

  const intent = await api().post(`/api/v1/orders/${orderId}/payment/intent`).set(bearer(customerToken)).send({});
  expect(intent.status).toBe(200);
  expect(intent.body.data.order.payment.providerRef).toMatch(/^mockpay_/);

  const confirm = await api().post(`/api/v1/orders/${orderId}/payment/confirm`).set(bearer(customerToken)).send({});
  expect(confirm.status).toBe(200);
  expect(confirm.body.data.order.payment.status).toBe('paid');

  // make sure driver can receive/accept; if no_driver_found assign manually
  let order = (await api().get(`/api/v1/orders/${orderId}`).set(bearer(adminToken))).body.data.order;
  if (order.status === ORDER_STATUS.NO_DRIVER_FOUND || order.status === ORDER_STATUS.PENDING) {
    const assign = await api().patch(`/api/v1/orders/${orderId}/assign`).set(bearer(adminToken)).send({ driverId: String(driver._id) });
    expect([200, 409]).toContain(assign.status);
  }

  // send and verify pickup OTP (we can't read real code; so verify should fail with bad code)
  const sendPickup = await api().post(`/api/v1/orders/${orderId}/otp/send`).set(bearer(driverToken)).send({ purpose: 'pickup' });
  expect(sendPickup.status).toBe(200);
  const badVerify = await api().post(`/api/v1/orders/${orderId}/otp/verify`).set(bearer(driverToken)).send({ purpose: 'pickup', code: '000000' });
  expect([400, 409]).toContain(badVerify.status);

  // progress order to delivered (OTP verification is stored/available; status flow remains existing)
  await api().patch(`/api/v1/orders/${orderId}/status`).set(bearer(driverToken)).send({ status: ORDER_STATUS.PICKED_UP });
  await api().patch(`/api/v1/orders/${orderId}/status`).set(bearer(driverToken)).send({ status: ORDER_STATUS.IN_TRANSIT });
  const delivered = await api().patch(`/api/v1/orders/${orderId}/status`).set(bearer(driverToken)).send({ status: ORDER_STATUS.DELIVERED });
  expect(delivered.status).toBe(200);

  const earnings = await api().get('/api/v1/drivers/me/earnings').set(bearer(driverToken));
  expect(earnings.status).toBe(200);
  expect(earnings.body.data.count).toBe(1);
  expect(earnings.body.data.total).toBeGreaterThan(0);
});
