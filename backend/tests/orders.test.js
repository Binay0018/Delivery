import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { ORDER_STATUS } from '../src/constants/orderStatus.js';
import { ROLES } from '../src/constants/roles.js';
import { DriverLocation } from '../src/models/driverLocation.model.js';
import { Order } from '../src/models/order.model.js';
import { User } from '../src/models/user.model.js';
import { deriveOrderOtp } from '../src/services/otp.service.js';
import { clearTestDb, connectTestDb, disconnectTestDb } from './helpers/db.js';
import { DEFAULT_PASSWORD, api } from './helpers/http.js';
import { ensureApprovedDriverProfile } from './helpers/driver.js';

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

function validOrder(overrides = {}) {
  return {
    pickup: { address: '12 MG Road, Bengaluru', lat: 12.9716, lng: 77.5946 },
    dropoff: { address: '45 Church Street, Bengaluru', lat: 12.9756, lng: 77.6036 },
    recipient: { name: 'Ravi Kumar', phone: '+91 98765 43210' },
    parcel: { description: 'Small electronics box', weightKg: 1.5 },
    notes: 'Call on arrival',
    ...overrides,
  };
}

function createOrderRequest(token, body = validOrder()) {
  return api().post('/api/v1/orders').set(bearer(token)).send(body);
}

async function createOrderAs(token, body = validOrder()) {
  const res = await createOrderRequest(token, body);
  expect(res.status).toBe(201);
  return res.body.data.order;
}

function listOrders(token, query = '') {
  return api().get(`/api/v1/orders${query}`).set(bearer(token));
}

function getOrder(token, orderId) {
  return api().get(`/api/v1/orders/${orderId}`).set(bearer(token));
}

async function assignOrder(token, orderId, driverId) {
  await ensureApprovedDriverProfile(driverId);
  return api()
    .patch(`/api/v1/orders/${orderId}/assign`)
    .set(bearer(token))
    .send({ driverId });
}

async function updateOrderStatus(token, orderId, status, note, extra = {}) {
  const body = note === undefined ? { status, ...extra } : { status, note, ...extra };
  if (status === ORDER_STATUS.DELIVERED && body.cashCollected === undefined) body.cashCollected = true;

  // Auto-supply OTP + geofence for driver-driven pickup/delivery transitions in tests.
  if ((status === ORDER_STATUS.PICKED_UP || status === ORDER_STATUS.DELIVERED) && !body.otp && !body.adminOverrideReason) {
    try {
      const order = await Order.findById(orderId).lean();
      if (order) {
        const purpose = status === ORDER_STATUS.PICKED_UP ? 'pickup' : 'delivery';
        const nonce = order.otp?.[purpose]?.nonce;
        if (nonce) body.otp = deriveOrderOtp({ orderId: String(orderId), purpose, nonce });

        const target = status === ORDER_STATUS.PICKED_UP ? order.pickup : order.dropoff;
        const driverId = order.driver;
        if (driverId && target?.lat != null && target?.lng != null) {
          await DriverLocation.findOneAndUpdate(
            { driver: driverId },
            { $set: { order: order._id, location: { type: 'Point', coordinates: [target.lng, target.lat] }, updatedAt: new Date() } },
            { upsert: true },
          );
        }
      }
    } catch {
      // Invalid id in negative tests: let the API return the validation error.
    }
  }

  return api()
    .patch(`/api/v1/orders/${orderId}/status`)
    .set(bearer(token))
    .send(body);
}

function cancelOrder(token, orderId, body = {}) {
  return api()
    .patch(`/api/v1/orders/${orderId}/cancel`)
    .set(bearer(token))
    .send(body);
}

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(clearTestDb);

describe('Order creation', () => {
  test('a customer creates a pending order with a readable order number', async () => {
    const customer = await createUser({ name: 'Asha Customer', email: 'asha@example.com' });
    const token = await loginAs('asha@example.com');

    const res = await createOrderRequest(token);

    expect(res.status).toBe(201);
    const order = res.body.data.order;

    expect(order.id).toEqual(expect.any(String));
    expect(order.orderNumber).toMatch(/^LT-\d{8}-[A-Z0-9]{6}$/);
    // With no nearby online drivers, Phase 2.5 dispatch marks the order no_driver_found.
    expect([ORDER_STATUS.PENDING, ORDER_STATUS.NO_DRIVER_FOUND]).toContain(order.status);
    expect(order.customer.id).toBe(customer._id.toString());
    expect(order.customer.name).toBe('Asha Customer');
    expect(order.customer.passwordHash).toBeUndefined();
    expect(order.driver).toBeNull();
    expect(order.pickup).toMatchObject({
      address: '12 MG Road, Bengaluru',
      lat: 12.9716,
      lng: 77.5946,
    });
    expect(order.dropoff.address).toBe('45 Church Street, Bengaluru');
    expect(order.recipient).toMatchObject({ name: 'Ravi Kumar', phone: '+91 98765 43210' });
    expect(order.parcel).toMatchObject({ description: 'Small electronics box', weightKg: 1.5 });
    expect(order.assignedAt).toBeNull();
    expect(order.pickedUpAt).toBeNull();
    expect(order.deliveredAt).toBeNull();
    expect(order.cancelledAt).toBeNull();
    expect(order.statusHistory.length).toBeGreaterThanOrEqual(1);
    expect(order.statusHistory[0]).toMatchObject({
      status: ORDER_STATUS.PENDING,
      changedBy: customer._id.toString(),
      note: 'Order created',
    });

    const second = await createOrderAs(token);
    expect(second.orderNumber).not.toBe(order.orderNumber);

    const stored = await Order.findById(order.id);
    expect(stored).not.toBeNull();
    expect(stored.customer.toString()).toBe(customer._id.toString());
    expect([ORDER_STATUS.PENDING, ORDER_STATUS.NO_DRIVER_FOUND]).toContain(stored.status);
  });

  test('rejects unauthenticated users, non-customers, and invalid payloads', async () => {
    await createUser({ name: 'Customer', email: 'customer@example.com' });
    await createUser({ name: 'Driver', email: 'driver@example.com', role: ROLES.DRIVER });
    await createUser({ name: 'Admin', email: 'admin@example.com', role: ROLES.ADMIN });

    const customerToken = await loginAs('customer@example.com');
    const driverToken = await loginAs('driver@example.com');
    const adminToken = await loginAs('admin@example.com');

    const anonymous = await api().post('/api/v1/orders').send(validOrder());
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.error.code).toBe('UNAUTHORIZED');

    const driverAttempt = await createOrderRequest(driverToken);
    expect(driverAttempt.status).toBe(403);
    expect(driverAttempt.body.error.code).toBe('FORBIDDEN');

    const adminAttempt = await createOrderRequest(adminToken);
    expect(adminAttempt.status).toBe(403);
    expect(adminAttempt.body.error.code).toBe('FORBIDDEN');

    const invalidBodies = [
      validOrder({ dropoff: undefined }),
      validOrder({ pickup: { address: '12 MG Road', lat: 12.9716 } }),
      validOrder({ pickup: { address: '12 MG Road', lat: 120, lng: 77.5946 } }),
      validOrder({ recipient: { name: 'R', phone: '+91 98765 43210' } }),
      validOrder({ recipient: { name: 'Ravi Kumar', phone: 'call-me' } }),
      validOrder({ parcel: { description: 'Box', weightKg: -1 } }),
      { ...validOrder(), total: 100 },
    ];

    for (const body of invalidBodies) {
      const res = await createOrderRequest(customerToken, body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }

    expect(await Order.countDocuments()).toBe(0);
  });
});

describe('Order listing and retrieval', () => {
  async function seedOrders() {
    const customerA = await createUser({ name: 'Asha', email: 'asha@example.com' });
    const customerB = await createUser({ name: 'Bala', email: 'bala@example.com' });
    const driverOne = await createUser({
      name: 'Driver One',
      email: 'driver1@example.com',
      role: ROLES.DRIVER,
    });
    const driverTwo = await createUser({
      name: 'Driver Two',
      email: 'driver2@example.com',
      role: ROLES.DRIVER,
    });
    await createUser({ name: 'Admin', email: 'admin@example.com', role: ROLES.ADMIN });

    const tokenA = await loginAs('asha@example.com');
    const tokenB = await loginAs('bala@example.com');
    const driverOneToken = await loginAs('driver1@example.com');
    const driverTwoToken = await loginAs('driver2@example.com');
    const adminToken = await loginAs('admin@example.com');

    const orderOne = await createOrderAs(tokenA);
    const orderTwo = await createOrderAs(tokenA);
    const orderThree = await createOrderAs(tokenB);

    expect((await assignOrder(adminToken, orderOne.id, driverOne._id)).status).toBe(200);
    expect((await assignOrder(adminToken, orderThree.id, driverTwo._id)).status).toBe(200);

    return {
      customerA,
      customerB,
      driverOne,
      driverTwo,
      tokenA,
      tokenB,
      driverOneToken,
      driverTwoToken,
      adminToken,
      orderOne,
      orderTwo,
      orderThree,
    };
  }

  test('scopes lists by role: own orders for customers, assigned for drivers, all for admins', async () => {
    const {
      tokenA,
      tokenB,
      driverOneToken,
      driverTwoToken,
      adminToken,
      orderOne,
      orderTwo,
      orderThree,
    } = await seedOrders();

    const asha = await listOrders(tokenA);
    expect(asha.status).toBe(200);
    expect(asha.body.data.orders.map((order) => order.id)).toEqual([
      orderTwo.id,
      orderOne.id,
    ]);
    expect(asha.body.meta).toEqual({ page: 1, limit: 20, total: 2, totalPages: 1 });

    const bala = await listOrders(tokenB);
    expect(bala.body.data.orders.map((order) => order.id)).toEqual([orderThree.id]);

    const driverOneList = await listOrders(driverOneToken);
    expect(driverOneList.body.data.orders.map((order) => order.id)).toEqual([orderOne.id]);
    expect(driverOneList.body.data.orders[0].customer.name).toBe('Asha');

    const driverTwoList = await listOrders(driverTwoToken);
    expect(driverTwoList.body.data.orders.map((order) => order.id)).toEqual([orderThree.id]);

    const adminList = await listOrders(adminToken);
    expect(adminList.body.data.orders.map((order) => order.id)).toEqual([
      orderThree.id,
      orderTwo.id,
      orderOne.id,
    ]);
    expect(adminList.body.meta).toEqual({ page: 1, limit: 20, total: 3, totalPages: 1 });

    const assigned = await listOrders(adminToken, '?status=assigned');
    expect(assigned.body.data.orders.map((order) => order.id)).toEqual([
      orderThree.id,
      orderOne.id,
    ]);

    const pending = await listOrders(tokenA, '?status=pending');
    const noDriver = await listOrders(tokenA, '?status=no_driver_found');
    const unassignedIds = [...pending.body.data.orders, ...noDriver.body.data.orders].map((order) => order.id);
    expect(unassignedIds).toContain(orderTwo.id);

    const pageTwo = await listOrders(adminToken, '?page=2&limit=1');
    expect(pageTwo.body.data.orders).toHaveLength(1);
    expect(pageTwo.body.data.orders[0].id).toBe(orderTwo.id);
    expect(pageTwo.body.meta).toEqual({ page: 2, limit: 1, total: 3, totalPages: 3 });

    const badStatus = await listOrders(adminToken, '?status=flying');
    expect(badStatus.status).toBe(400);
    expect(badStatus.body.error.code).toBe('VALIDATION_ERROR');

    const unknownQuery = await listOrders(adminToken, '?sort=createdAt');
    expect(unknownQuery.status).toBe(400);
    expect(unknownQuery.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('enforces order-level access control on GET /orders/:id', async () => {
    const {
      tokenA,
      tokenB,
      driverOneToken,
      driverTwoToken,
      adminToken,
      orderOne,
    } = await seedOrders();

    const owner = await getOrder(tokenA, orderOne.id);
    expect(owner.status).toBe(200);
    expect(owner.body.data.order.id).toBe(orderOne.id);
    expect(owner.body.data.order.customer.name).toBe('Asha');
    expect(owner.body.data.order.driver.name).toBe('Driver One');

    const otherCustomer = await getOrder(tokenB, orderOne.id);
    expect(otherCustomer.status).toBe(403);
    expect(otherCustomer.body.error.code).toBe('ORDER_ACCESS_DENIED');

    const assignedDriver = await getOrder(driverOneToken, orderOne.id);
    expect(assignedDriver.status).toBe(200);

    const unassignedDriver = await getOrder(driverTwoToken, orderOne.id);
    expect(unassignedDriver.status).toBe(403);
    expect(unassignedDriver.body.error.code).toBe('ORDER_ACCESS_DENIED');

    const admin = await getOrder(adminToken, orderOne.id);
    expect(admin.status).toBe(200);

    const invalidId = await getOrder(adminToken, 'not-an-object-id');
    expect(invalidId.status).toBe(400);
    expect(invalidId.body.error.code).toBe('VALIDATION_ERROR');

    const missing = await getOrder(adminToken, new mongoose.Types.ObjectId().toString());
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('ORDER_NOT_FOUND');
  });
});

describe('Driver assignment', () => {
  test('an admin assigns a pending order to a driver, and the driver sees it', async () => {
    await createUser({ name: 'Asha', email: 'asha@example.com' });
    const driver = await createUser({
      name: 'Driver One',
      email: 'driver1@example.com',
      role: ROLES.DRIVER,
    });
    await createUser({ name: 'Admin', email: 'admin@example.com', role: ROLES.ADMIN });

    const customerToken = await loginAs('asha@example.com');
    const driverToken = await loginAs('driver1@example.com');
    const adminToken = await loginAs('admin@example.com');
    const order = await createOrderAs(customerToken);

    const customerAttempt = await assignOrder(customerToken, order.id, driver._id);
    expect(customerAttempt.status).toBe(403);

    const driverAttempt = await assignOrder(driverToken, order.id, driver._id);
    expect(driverAttempt.status).toBe(403);

    const assigned = await assignOrder(adminToken, order.id, driver._id);
    expect(assigned.status).toBe(200);

    const updated = assigned.body.data.order;
    expect(updated.status).toBe(ORDER_STATUS.ASSIGNED);
    expect(updated.driver.id).toBe(driver._id.toString());
    expect(updated.driver.passwordHash).toBeUndefined();
    expect(updated.assignedAt).toEqual(expect.any(String));
    const historyStatuses = updated.statusHistory.map((entry) => entry.status);
    expect(historyStatuses[0]).toBe(ORDER_STATUS.PENDING);
    expect(historyStatuses).toContain(ORDER_STATUS.ASSIGNED);
    const assignedEntry = updated.statusHistory.find((entry) => entry.status === ORDER_STATUS.ASSIGNED);
    expect(assignedEntry.note).toBe('Assigned to Driver One');

    const driverList = await listOrders(driverToken);
    expect(driverList.body.data.orders.map((entry) => entry.id)).toEqual([order.id]);

    const reassign = await assignOrder(adminToken, order.id, driver._id);
    expect(reassign.status).toBe(409);
    expect(reassign.body.error.code).toBe('INVALID_ORDER_STATUS_TRANSITION');
    expect(reassign.body.error.details).toEqual({
      from: ORDER_STATUS.ASSIGNED,
      to: ORDER_STATUS.ASSIGNED,
    });

    const invalidDriverId = await assignOrder(adminToken, order.id, 'not-an-object-id');
    expect(invalidDriverId.status).toBe(400);
    expect(invalidDriverId.body.error.code).toBe('VALIDATION_ERROR');

    const missingDriver = await assignOrder(
      adminToken,
      order.id,
      new mongoose.Types.ObjectId().toString(),
    );
    expect(missingDriver.status).toBe(404);
    expect(missingDriver.body.error.code).toBe('DRIVER_NOT_FOUND');

    const nonDriver = await User.findOne({ email: 'asha@example.com' });
    const invalidRole = await assignOrder(adminToken, order.id, nonDriver._id);
    expect(invalidRole.status).toBe(400);
    expect(invalidRole.body.error.code).toBe('INVALID_DRIVER');

    const anonymous = await api()
      .patch(`/api/v1/orders/${order.id}/assign`)
      .send({ driverId: driver._id });
    expect(anonymous.status).toBe(401);
  });

  test('two concurrent assignments cannot both win', async () => {
    await createUser({ name: 'Asha', email: 'asha@example.com' });
    const driverOne = await createUser({
      name: 'Driver One',
      email: 'driver1@example.com',
      role: ROLES.DRIVER,
    });
    const driverTwo = await createUser({
      name: 'Driver Two',
      email: 'driver2@example.com',
      role: ROLES.DRIVER,
    });
    await createUser({ name: 'Admin', email: 'admin@example.com', role: ROLES.ADMIN });

    const customerToken = await loginAs('asha@example.com');
    const adminToken = await loginAs('admin@example.com');
    const order = await createOrderAs(customerToken);

    const results = await Promise.all([
      assignOrder(adminToken, order.id, driverOne._id),
      assignOrder(adminToken, order.id, driverTwo._id),
    ]);

    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);

    const stored = await Order.findById(order.id);
    expect(stored.status).toBe(ORDER_STATUS.ASSIGNED);
    expect([driverOne._id.toString(), driverTwo._id.toString()]).toContain(
      stored.driver.toString(),
    );
    expect(stored.statusHistory.filter((entry) => entry.status === ORDER_STATUS.ASSIGNED)).toHaveLength(1);
    expect(stored.statusHistory[0].status).toBe(ORDER_STATUS.PENDING);
  });
});

describe('Order state machine', () => {
  async function seedAssignedOrder() {
    await createUser({ name: 'Asha', email: 'asha@example.com' });
    const driver = await createUser({
      name: 'Driver One',
      email: 'driver1@example.com',
      role: ROLES.DRIVER,
    });
    const otherDriver = await createUser({
      name: 'Driver Two',
      email: 'driver2@example.com',
      role: ROLES.DRIVER,
    });
    await createUser({ name: 'Admin', email: 'admin@example.com', role: ROLES.ADMIN });

    const customerToken = await loginAs('asha@example.com');
    const driverToken = await loginAs('driver1@example.com');
    const otherDriverToken = await loginAs('driver2@example.com');
    const adminToken = await loginAs('admin@example.com');
    const order = await createOrderAs(customerToken);
    expect((await assignOrder(adminToken, order.id, driver._id)).status).toBe(200);

    return {
      order,
      driver,
      otherDriver,
      customerToken,
      driverToken,
      otherDriverToken,
      adminToken,
    };
  }

  test('the assigned driver advances assigned -> picked_up -> in_transit -> delivered', async () => {
    const { order, customerToken, driverToken } = await seedAssignedOrder();

    const pickedUp = await updateOrderStatus(
      driverToken,
      order.id,
      ORDER_STATUS.PICKED_UP,
      'Parcel collected',
    );
    expect(pickedUp.status).toBe(200);
    expect(pickedUp.body.data.order.status).toBe(ORDER_STATUS.PICKED_UP);
    expect(pickedUp.body.data.order.pickedUpAt).toEqual(expect.any(String));

    const inTransit = await updateOrderStatus(driverToken, order.id, ORDER_STATUS.IN_TRANSIT);
    expect(inTransit.status).toBe(200);
    expect(inTransit.body.data.order.status).toBe(ORDER_STATUS.IN_TRANSIT);

    const delivered = await updateOrderStatus(driverToken, order.id, ORDER_STATUS.DELIVERED);
    expect(delivered.status).toBe(200);
    expect(delivered.body.data.order.status).toBe(ORDER_STATUS.DELIVERED);
    expect(delivered.body.data.order.deliveredAt).toEqual(expect.any(String));
    const deliveredHistory = delivered.body.data.order.statusHistory.map((entry) => entry.status);
    expect(deliveredHistory[0]).toBe(ORDER_STATUS.PENDING);
    expect(deliveredHistory).toContain(ORDER_STATUS.ASSIGNED);
    expect(deliveredHistory).toContain(ORDER_STATUS.PICKED_UP);
    expect(deliveredHistory).toContain(ORDER_STATUS.IN_TRANSIT);
    expect(deliveredHistory.at(-1)).toBe(ORDER_STATUS.DELIVERED);

    // Delivered is terminal: no further driver progress and no cancellation.
    const repeat = await updateOrderStatus(driverToken, order.id, ORDER_STATUS.DELIVERED);
    expect(repeat.status).toBe(409);
    expect(repeat.body.error.code).toBe('INVALID_ORDER_STATUS_TRANSITION');

    const cancelAfterDelivery = await cancelOrder(customerToken, order.id);
    expect(cancelAfterDelivery.status).toBe(409);
    expect(cancelAfterDelivery.body.error.code).toBe('INVALID_ORDER_STATUS_TRANSITION');

    const stored = await Order.findById(order.id);
    expect(stored.status).toBe(ORDER_STATUS.DELIVERED);
    expect(stored.statusHistory.length).toBeGreaterThanOrEqual(5);
    expect(stored.statusHistory[0].status).toBe(ORDER_STATUS.PENDING);
    expect(stored.statusHistory.at(-1).status).toBe(ORDER_STATUS.DELIVERED);
  });

  test('rejects illegal transitions, wrong drivers, and invalid status payloads', async () => {
    const {
      order,
      otherDriver,
      customerToken,
      driverToken,
      otherDriverToken,
      adminToken,
    } = await seedAssignedOrder();

    const wrongDriver = await updateOrderStatus(
      otherDriverToken,
      order.id,
      ORDER_STATUS.PICKED_UP,
    );
    expect(wrongDriver.status).toBe(403);
    expect(wrongDriver.body.error.code).toBe('ORDER_ACCESS_DENIED');

    const customerAttempt = await updateOrderStatus(
      customerToken,
      order.id,
      ORDER_STATUS.PICKED_UP,
    );
    expect(customerAttempt.status).toBe(403);
    expect(customerAttempt.body.error.code).toBe('FORBIDDEN');

    const skipAhead = await updateOrderStatus(driverToken, order.id, ORDER_STATUS.DELIVERED);
    expect(skipAhead.status).toBe(409);
    expect(skipAhead.body.error.code).toBe('INVALID_ORDER_STATUS_TRANSITION');
    expect(skipAhead.body.error.details).toEqual({
      from: ORDER_STATUS.ASSIGNED,
      to: ORDER_STATUS.DELIVERED,
    });

    const assignedViaStatus = await updateOrderStatus(
      driverToken,
      order.id,
      ORDER_STATUS.ASSIGNED,
    );
    expect(assignedViaStatus.status).toBe(400);
    expect(assignedViaStatus.body.error.code).toBe('VALIDATION_ERROR');

    const cancelledViaStatus = await updateOrderStatus(
      driverToken,
      order.id,
      ORDER_STATUS.CANCELLED,
    );
    expect(cancelledViaStatus.status).toBe(400);
    expect(cancelledViaStatus.body.error.code).toBe('VALIDATION_ERROR');

    const unknownField = await api()
      .patch(`/api/v1/orders/${order.id}/status`)
      .set(bearer(driverToken))
      .send({ status: ORDER_STATUS.PICKED_UP, force: true });
    expect(unknownField.status).toBe(400);

    const tooLongNote = await updateOrderStatus(
      driverToken,
      order.id,
      ORDER_STATUS.PICKED_UP,
      'x'.repeat(301),
    );
    expect(tooLongNote.status).toBe(400);

    const invalidOrderId = await updateOrderStatus(
      driverToken,
      'not-an-object-id',
      ORDER_STATUS.PICKED_UP,
    );
    expect(invalidOrderId.status).toBe(400);

    const missingOrder = await updateOrderStatus(
      driverToken,
      new mongoose.Types.ObjectId().toString(),
      ORDER_STATUS.PICKED_UP,
    );
    expect(missingOrder.status).toBe(404);
    expect(missingOrder.body.error.code).toBe('ORDER_NOT_FOUND');

    // Admin operational override is allowed on a valid transition.
    const adminOverride = await updateOrderStatus(
      adminToken,
      order.id,
      ORDER_STATUS.PICKED_UP,
      'Collected by ops',
    );
    expect(adminOverride.status).toBe(200);
    expect(adminOverride.body.data.order.status).toBe(ORDER_STATUS.PICKED_UP);

    // A pending (unassigned) order cannot be progressed by a driver at all.
    const pendingOrder = await createOrderAs(customerToken);
    const pendingAttempt = await updateOrderStatus(
      driverToken,
      pendingOrder.id,
      ORDER_STATUS.PICKED_UP,
    );
    expect(pendingAttempt.status).toBe(403);
    expect(pendingAttempt.body.error.code).toBe('ORDER_ACCESS_DENIED');

    expect(otherDriver.role).toBe(ROLES.DRIVER);
  });

  test('concurrent identical transitions apply only once', async () => {
    const { order, driverToken } = await seedAssignedOrder();

    const results = await Promise.all([
      updateOrderStatus(driverToken, order.id, ORDER_STATUS.PICKED_UP),
      updateOrderStatus(driverToken, order.id, ORDER_STATUS.PICKED_UP),
    ]);

    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);

    const stored = await Order.findById(order.id);
    expect(stored.status).toBe(ORDER_STATUS.PICKED_UP);
    expect(stored.statusHistory.filter((entry) => entry.status === ORDER_STATUS.PICKED_UP)).toHaveLength(1);
  });
});

describe('Order cancellation', () => {
  async function seedUsers() {
    await createUser({ name: 'Asha', email: 'asha@example.com' });
    await createUser({ name: 'Bala', email: 'bala@example.com' });
    await createUser({ name: 'Driver One', email: 'driver1@example.com', role: ROLES.DRIVER });
    await createUser({ name: 'Admin', email: 'admin@example.com', role: ROLES.ADMIN });

    return {
      customerToken: await loginAs('asha@example.com'),
      otherCustomerToken: await loginAs('bala@example.com'),
      driverToken: await loginAs('driver1@example.com'),
      adminToken: await loginAs('admin@example.com'),
      driver: await User.findOne({ email: 'driver1@example.com' }),
    };
  }

  test('a customer cancels their own pending order, but not after pickup', async () => {
    const { customerToken, otherCustomerToken, driverToken, adminToken, driver } =
      await seedUsers();
    const order = await createOrderAs(customerToken);

    const otherCustomer = await cancelOrder(otherCustomerToken, order.id, {
      reason: 'Not mine',
    });
    expect(otherCustomer.status).toBe(403);
    expect(otherCustomer.body.error.code).toBe('ORDER_ACCESS_DENIED');

    const driverAttempt = await cancelOrder(driverToken, order.id);
    expect(driverAttempt.status).toBe(403);
    expect(driverAttempt.body.error.code).toBe('FORBIDDEN');

    const cancelled = await cancelOrder(customerToken, order.id, {
      reason: 'Changed my plans',
    });
    expect(cancelled.status).toBe(200);

    const body = cancelled.body.data.order;
    expect(body.status).toBe(ORDER_STATUS.CANCELLED);
    expect(body.cancelledAt).toEqual(expect.any(String));
    expect(body.cancellationReason).toBe('Changed my plans');
    expect(body.statusHistory.at(-1)).toMatchObject({
      status: ORDER_STATUS.CANCELLED,
      note: 'Cancelled: Changed my plans',
    });

    const cancelAgain = await cancelOrder(customerToken, order.id);
    expect(cancelAgain.status).toBe(409);
    expect(cancelAgain.body.error.code).toBe('INVALID_ORDER_STATUS_TRANSITION');

    // A customer may still cancel an assigned order before pickup.
    const assignedOrder = await createOrderAs(customerToken);
    expect((await assignOrder(adminToken, assignedOrder.id, driver._id)).status).toBe(200);
    expect((await cancelOrder(customerToken, assignedOrder.id)).status).toBe(200);
    // Phase 3b.1: COD cancellation after assignment creates an outstanding due; settle via due-settlement payment + signed webhook.
    {
      const settle = await api().post('/api/v1/payments/dues/settle').set(bearer(customerToken)).send({});
      expect(settle.status).toBe(200);
      if (settle.body.data?.payment?.id) {
        const gw = await api().post(`/api/v1/mock-gateway/payments/${settle.body.data.payment.id}/action`).set(bearer(customerToken)).send({ action: 'success' });
        expect(gw.status).toBe(200);
      }
    }

    // But not once the driver has picked it up.
    const pickedUpOrder = await createOrderAs(customerToken);
    expect((await assignOrder(adminToken, pickedUpOrder.id, driver._id)).status).toBe(200);
    expect(
      (
        await updateOrderStatus(
          driverToken,
          pickedUpOrder.id,
          ORDER_STATUS.PICKED_UP,
        )
      ).status,
    ).toBe(200);

    const tooLate = await cancelOrder(customerToken, pickedUpOrder.id);
    expect(tooLate.status).toBe(409);
    expect(tooLate.body.error.code).toBe('INVALID_ORDER_STATUS_TRANSITION');
  });

  test('an admin can cancel a non-terminal order, and cancellation payloads are validated', async () => {
    const { customerToken, adminToken, driver } = await seedUsers();
    const order = await createOrderAs(customerToken);
    expect((await assignOrder(adminToken, order.id, driver._id)).status).toBe(200);

    const unknownField = await cancelOrder(adminToken, order.id, {
      reason: 'Customer unreachable',
      refund: true,
    });
    expect(unknownField.status).toBe(400);
    expect(unknownField.body.error.code).toBe('VALIDATION_ERROR');

    const tooLongReason = await cancelOrder(adminToken, order.id, {
      reason: 'x'.repeat(301),
    });
    expect(tooLongReason.status).toBe(400);

    const cancelled = await cancelOrder(adminToken, order.id, {
      reason: 'Customer unreachable',
    });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.order.status).toBe(ORDER_STATUS.CANCELLED);
    expect(cancelled.body.data.order.cancellationReason).toBe('Customer unreachable');

    // Phase 3b.1: COD cancellation after assignment creates an outstanding due; settle via due-settlement payment + signed webhook.
    {
      const settle = await api().post('/api/v1/payments/dues/settle').set(bearer(customerToken)).send({});
      expect(settle.status).toBe(200);
      if (settle.body.data?.payment?.id) {
        const gw = await api().post(`/api/v1/mock-gateway/payments/${settle.body.data.payment.id}/action`).set(bearer(customerToken)).send({ action: 'success' });
        expect(gw.status).toBe(200);
      }
    }

    // Cancellation without a body reason is allowed.
    const secondOrder = await createOrderAs(customerToken);
    const noReason = await cancelOrder(adminToken, secondOrder.id);
    expect(noReason.status).toBe(200);
    expect(noReason.body.data.order.cancellationReason).toBeNull();

    // Delivered orders cannot be cancelled, even by an admin.
    const deliveredOrder = await createOrderAs(customerToken);
    expect((await assignOrder(adminToken, deliveredOrder.id, driver._id)).status).toBe(200);
    const driverToken = await loginAs('driver1@example.com');
    for (const status of [
      ORDER_STATUS.PICKED_UP,
      ORDER_STATUS.IN_TRANSIT,
      ORDER_STATUS.DELIVERED,
    ]) {
      expect((await updateOrderStatus(driverToken, deliveredOrder.id, status)).status).toBe(200);
    }

    const cancelDelivered = await cancelOrder(adminToken, deliveredOrder.id);
    expect(cancelDelivered.status).toBe(409);
    expect(cancelDelivered.body.error.code).toBe('INVALID_ORDER_STATUS_TRANSITION');
  });
});
