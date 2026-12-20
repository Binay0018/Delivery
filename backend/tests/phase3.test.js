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
    paymentMethod: 'online',
    ...overrides,
  };
}
async function setDriverLocation(driverId, { lat, lng, updatedAt = new Date() }) {
  await DriverLocation.findOneAndUpdate(
    { driver: driverId },
    { $set: { location: { type: 'Point', coordinates: [lng, lat] }, updatedAt } },
    { upsert: true, timestamps: false, setDefaultsOnInsert: true },
  );
}

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(clearTestDb);

test('Phase 3b: online payment (mock gateway/webhook) then delivery creates earnings; customer cannot mark paid directly', async () => {
  const admin = await createUser({ name: 'Admin', email: 'admin3b@example.com', role: ROLES.ADMIN });
  const customer = await createUser({ name: 'Customer', email: 'c3b@example.com', role: ROLES.CUSTOMER });
  const driver = await createUser({ name: 'Driver', email: 'd3b@example.com', role: ROLES.DRIVER });
  await DriverProfile.create({ user: driver._id, approvalStatus: DRIVER_APPROVAL_STATUS.APPROVED, vehicleType: 'two_wheeler', vehicleNumber: 'KA01PH3B01', isOnline: true, location: { type: 'Point', coordinates: [77.5947, 12.9717] }, locationUpdatedAt: new Date() });

  const adminToken = await loginAs(admin.email);
  const customerToken = await loginAs(customer.email);
  const driverToken = await loginAs(driver.email);

  const orderRes = await api().post('/api/v1/orders').set(bearer(customerToken)).send(validOrder());
  expect(orderRes.status).toBe(201);
  const orderId = orderRes.body.data.order.id;
  expect(orderRes.body.data.order.payment.method).toBe('online');
  expect(orderRes.body.data.order.payment.status).toBe('pending');

  const createPay = await api().post(`/api/v1/orders/${orderId}/payments`).set(bearer(customerToken)).send({});
  expect([200,201]).toContain(createPay.status);
  const paymentId = createPay.body.data.payment.id;
  expect(createPay.body.data.checkout.checkoutUrl).toContain('/mock-checkout/');

  // old confirm endpoint removed (customer cannot mark paid directly)
  const oldConfirm = await api().post(`/api/v1/orders/${orderId}/payment/confirm`).set(bearer(customerToken)).send({});
  expect([404,405]).toContain(oldConfirm.status);

<<<<<<< HEAD
  // simulate mock checkout success -> signed webhook processed (requires owning customer auth)
  const gateway = await api().post(`/api/v1/mock-gateway/payments/${paymentId}/action`).set(bearer(customerToken)).send({ action: 'success' });
=======
  // simulate mock checkout success -> signed webhook processed
  const gateway = await api().post(`/api/v1/mock-gateway/payments/${paymentId}/action`).send({ action: 'success' });
>>>>>>> 1bf60e8f963deb6dc21d818ab6c37f014c799147
  expect(gateway.status).toBe(200);

  const paid = await api().get(`/api/v1/orders/${orderId}/payment`).set(bearer(customerToken));
  expect(paid.status).toBe(200);
  expect(paid.body.data.payment.status).toBe('paid');

  // assign and deliver
  const assign = await api().patch(`/api/v1/orders/${orderId}/assign`).set(bearer(adminToken)).send({ driverId: String(driver._id) });
  expect([200, 409]).toContain(assign.status);

  const order = await Order.findById(orderId).lean();
  const pickupOtp = deriveOrderOtp({ orderId, purpose: 'pickup', nonce: order.otp.pickup.nonce });
  await setDriverLocation(driver._id, { lat: 12.9716, lng: 77.5946 });
  const picked = await api().patch(`/api/v1/orders/${orderId}/status`).set(bearer(driverToken)).send({ status: ORDER_STATUS.PICKED_UP, otp: pickupOtp });
  expect(picked.status).toBe(200);

  const pickedOrder = await Order.findById(orderId).lean();
  const deliveryOtp = deriveOrderOtp({ orderId, purpose: 'delivery', nonce: pickedOrder.otp.delivery.nonce });
  await api().patch(`/api/v1/orders/${orderId}/status`).set(bearer(driverToken)).send({ status: ORDER_STATUS.IN_TRANSIT });
  await setDriverLocation(driver._id, { lat: 12.9756, lng: 77.6036 });
  const delivered = await api().patch(`/api/v1/orders/${orderId}/status`).set(bearer(driverToken)).send({ status: ORDER_STATUS.DELIVERED, otp: deliveryOtp });
  expect(delivered.status).toBe(200);

  const earnings = await api().get('/api/v1/drivers/me/earnings').set(bearer(driverToken));
  expect(earnings.status).toBe(200);
  expect(earnings.body.data.count).toBe(1);
  expect(earnings.body.data.total).toBeGreaterThan(0);
  expect(earnings.body.data.walletBalancePaise).not.toBe(0);
});
