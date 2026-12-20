import { jest } from '@jest/globals';
import bcrypt from 'bcryptjs';
import { ORDER_STATUS } from '../src/constants/orderStatus.js';
import { ROLES } from '../src/constants/roles.js';
import { DriverLocation } from '../src/models/driverLocation.model.js';
import { Notification } from '../src/models/notification.model.js';
import { Order } from '../src/models/order.model.js';
import { User } from '../src/models/user.model.js';
import { deriveOrderOtp } from '../src/services/otp.service.js';
import { clearTestDb, connectTestDb, disconnectTestDb } from './helpers/db.js';
import { DEFAULT_PASSWORD, api } from './helpers/http.js';
import { ensureApprovedDriverProfile } from './helpers/driver.js';

jest.setTimeout(20000);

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

function validOrder() {
  return {
    pickup: { address: '12 MG Road, Bengaluru', lat: 12.9716, lng: 77.5946 },
    dropoff: { address: '45 Church Street, Bengaluru', lat: 12.9756, lng: 77.6036 },
    recipient: { name: 'Ravi Kumar', phone: '+91 98765 43210' },
    parcel: { description: 'Small electronics box', weightKg: 1.5 },
    notes: 'Call on arrival',
  };
}

async function createOrder(customerToken) {
  const res = await api()
    .post('/api/v1/orders')
    .set(bearer(customerToken))
    .send(validOrder());
  expect(res.status).toBe(201);
  return res.body.data.order;
}

async function assignOrder(adminToken, orderId, driverId) {
  await ensureApprovedDriverProfile(driverId);
  const res = await api()
    .patch(`/api/v1/orders/${orderId}/assign`)
    .set(bearer(adminToken))
    .send({ driverId });
  expect(res.status).toBe(200);
  return res.body.data.order;
}

async function updateOrderStatus(driverToken, orderId, status) {
  const body = { status };
  if (status === ORDER_STATUS.DELIVERED) body.cashCollected = true;
  if ((status === ORDER_STATUS.PICKED_UP || status === ORDER_STATUS.DELIVERED)) {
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
  }
  const res = await api()
    .patch(`/api/v1/orders/${orderId}/status`)
    .set(bearer(driverToken))
    .send(body);
  expect(res.status).toBe(200);
  return res.body.data.order;
}

async function seedActors() {
  const customer = await createUser({ name: 'Asha', email: 'asha@example.com' });
  const otherCustomer = await createUser({ name: 'Bala', email: 'bala@example.com' });
  const driver = await createUser({
    name: 'Driver One',
    email: 'driver1@example.com',
    role: ROLES.DRIVER,
  });
  const admin = await createUser({ name: 'Admin', email: 'admin@example.com', role: ROLES.ADMIN });

  return {
    customer,
    otherCustomer,
    driver,
    admin,
    tokens: {
      customer: await loginAs('asha@example.com'),
      otherCustomer: await loginAs('bala@example.com'),
      driver: await loginAs('driver1@example.com'),
      admin: await loginAs('admin@example.com'),
    },
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function notificationsFor(userId) {
  return Notification.find({ user: userId }).sort({ createdAt: -1, _id: -1 });
}

async function waitForNotificationCount(userId, count, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const notifications = await notificationsFor(userId);
    if (notifications.length >= count) return notifications;
    await sleep(25);
  }

  throw new Error(`Timed out waiting for ${count} notification(s) for user ${userId}`);
}

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(clearTestDb);

describe('Notification creation', () => {
  test('creates notifications for lifecycle events and skips the actor', async () => {
    const { customer, driver, admin, tokens } = await seedActors();

    const orderOne = await createOrder(tokens.customer);
    const orderTwo = await createOrder(tokens.customer);

    await assignOrder(tokens.admin, orderOne.id, driver._id);
    await assignOrder(tokens.admin, orderTwo.id, driver._id);

    const customerAfterAssign = await waitForNotificationCount(customer._id, 2);
    const driverAfterAssign = await waitForNotificationCount(driver._id, 2);
    expect(customerAfterAssign.map((entry) => entry.type)).toEqual([
      'order_assigned',
      'order_assigned',
    ]);
    expect(driverAfterAssign.map((entry) => entry.type)).toEqual([
      'order_assigned',
      'order_assigned',
    ]);

    const customerAssigned = customerAfterAssign.find(
      (entry) => entry.data.orderId.toString() === orderOne.id,
    );
    expect(customerAssigned).toMatchObject({
      title: 'Driver assigned',
      message: `A driver has been assigned to order ${orderOne.orderNumber}.`,
      readAt: null,
    });
    expect(customerAssigned.data).toMatchObject({
      orderNumber: orderOne.orderNumber,
      status: ORDER_STATUS.ASSIGNED,
    });

    const driverAssigned = driverAfterAssign.find(
      (entry) => entry.data.orderId.toString() === orderOne.id,
    );
    expect(driverAssigned).toMatchObject({
      title: 'New delivery assigned',
      message: `Order ${orderOne.orderNumber} has been assigned to you.`,
    });

    // The driver performs the status change: customer is notified, driver is not.
    await updateOrderStatus(tokens.driver, orderOne.id, ORDER_STATUS.PICKED_UP);
    const customerAfterPickup = await waitForNotificationCount(customer._id, 3);
    expect(customerAfterPickup[0]).toMatchObject({
      type: 'order_status_changed',
      title: 'Order picked up',
      message: `Order ${orderOne.orderNumber} has been picked up.`,
    });
    expect(customerAfterPickup[0].data.status).toBe(ORDER_STATUS.PICKED_UP);
    expect(await Notification.countDocuments({ user: driver._id })).toBe(2);

    // The admin cancels order two: both customer and driver are notified.
    const cancelRes = await api()
      .patch(`/api/v1/orders/${orderTwo.id}/cancel`)
      .set(bearer(tokens.admin))
      .send({ reason: 'Operational issue' });
    expect(cancelRes.status).toBe(200);

    const customerAfterCancel = await waitForNotificationCount(customer._id, 4);
    const driverAfterCancel = await waitForNotificationCount(driver._id, 3);

    const customerCancelled = customerAfterCancel.find(
      (entry) => entry.type === 'order_cancelled' && entry.data.orderId.toString() === orderTwo.id,
    );
    const driverCancelled = driverAfterCancel.find(
      (entry) => entry.type === 'order_cancelled' && entry.data.orderId.toString() === orderTwo.id,
    );

    expect(customerCancelled).toMatchObject({
      title: 'Order cancelled',
      message: `Order ${orderTwo.orderNumber} has been cancelled.`,
    });
    expect(driverCancelled).toMatchObject({
      title: 'Delivery cancelled',
      message: `Order ${orderTwo.orderNumber} has been cancelled.`,
    });

    // Admins only receive live order broadcasts, not per-user inbox rows.
    expect(await Notification.countDocuments({ user: admin._id })).toBe(0);
  });
});

describe('Notification REST endpoints', () => {
  test('lists, filters, and marks notifications read with ownership enforcement', async () => {
    const { customer, driver, tokens } = await seedActors();
    const order = await createOrder(tokens.customer);
    await assignOrder(tokens.admin, order.id, driver._id);
    await waitForNotificationCount(customer._id, 1);
    await waitForNotificationCount(driver._id, 1);

    await updateOrderStatus(tokens.driver, order.id, ORDER_STATUS.PICKED_UP);
    await waitForNotificationCount(customer._id, 2);

    await updateOrderStatus(tokens.driver, order.id, ORDER_STATUS.IN_TRANSIT);
    await waitForNotificationCount(customer._id, 3);

    await updateOrderStatus(tokens.driver, order.id, ORDER_STATUS.DELIVERED);
    const customerNotifications = await waitForNotificationCount(customer._id, 4);

    // Newest first: delivered, in_transit, picked_up, assigned.
    expect(customerNotifications.map((entry) => entry.type)).toEqual([
      'order_status_changed',
      'order_status_changed',
      'order_status_changed',
      'order_assigned',
    ]);

    const list = await api().get('/api/v1/notifications').set(bearer(tokens.customer));
    expect(list.status).toBe(200);
    expect(list.body.data.notifications).toHaveLength(4);
    expect(list.body.data.notifications[0]).toMatchObject({
      type: 'order_status_changed',
      title: 'Order delivered',
      readAt: null,
      data: {
        orderId: order.id,
        orderNumber: order.orderNumber,
        status: ORDER_STATUS.DELIVERED,
      },
    });
    expect(list.body.meta).toEqual({
      page: 1,
      limit: 20,
      total: 4,
      totalPages: 1,
      unreadCount: 4,
    });

    const unreadPage = await api()
      .get('/api/v1/notifications?unread=true&page=2&limit=2')
      .set(bearer(tokens.customer));
    expect(unreadPage.status).toBe(200);
    expect(unreadPage.body.data.notifications).toHaveLength(2);
    expect(unreadPage.body.data.notifications.map((entry) => entry.title)).toEqual([
      'Order picked up',
      'Driver assigned',
    ]);
    expect(unreadPage.body.meta).toEqual({
      page: 2,
      limit: 2,
      total: 4,
      totalPages: 2,
      unreadCount: 4,
    });

    const target = customerNotifications[0];
    const markRead = await api()
      .patch(`/api/v1/notifications/${target._id}/read`)
      .set(bearer(tokens.customer));
    expect(markRead.status).toBe(200);
    expect(markRead.body.data.notification.readAt).toEqual(expect.any(String));

    // Idempotent: reading it again keeps the original readAt.
    const markAgain = await api()
      .patch(`/api/v1/notifications/${target._id}/read`)
      .set(bearer(tokens.customer));
    expect(markAgain.status).toBe(200);
    expect(markAgain.body.data.notification.readAt).toBe(
      markRead.body.data.notification.readAt,
    );

    // Another user cannot see or mark someone else's notification.
    const foreignRead = await api()
      .patch(`/api/v1/notifications/${target._id}/read`)
      .set(bearer(tokens.otherCustomer));
    expect(foreignRead.status).toBe(404);
    expect(foreignRead.body.error.code).toBe('NOTIFICATION_NOT_FOUND');

    const unreadAfterOne = await api()
      .get('/api/v1/notifications?unread=true')
      .set(bearer(tokens.customer));
    expect(unreadAfterOne.status).toBe(200);
    expect(unreadAfterOne.body.data.notifications).toHaveLength(3);
    expect(unreadAfterOne.body.meta.unreadCount).toBe(3);

    const markAll = await api()
      .patch('/api/v1/notifications/read-all')
      .set(bearer(tokens.customer));
    expect(markAll.status).toBe(200);
    expect(markAll.body.data).toEqual({ modifiedCount: 3 });

    const afterReadAll = await api()
      .get('/api/v1/notifications?unread=true')
      .set(bearer(tokens.customer));
    expect(afterReadAll.status).toBe(200);
    expect(afterReadAll.body.data.notifications).toHaveLength(0);
    expect(afterReadAll.body.meta).toMatchObject({ total: 0, totalPages: 0, unreadCount: 0 });

    // Driver only sees their own assignment notification.
    const driverList = await api().get('/api/v1/notifications').set(bearer(tokens.driver));
    expect(driverList.status).toBe(200);
    expect(driverList.body.data.notifications).toHaveLength(1);
    expect(driverList.body.data.notifications[0].title).toBe('New delivery assigned');

    // Validation and authentication.
    const badId = await api()
      .patch('/api/v1/notifications/not-an-id/read')
      .set(bearer(tokens.customer));
    expect(badId.status).toBe(400);
    expect(badId.body.error.code).toBe('VALIDATION_ERROR');

    const badUnread = await api()
      .get('/api/v1/notifications?unread=maybe')
      .set(bearer(tokens.customer));
    expect(badUnread.status).toBe(400);

    const unknownQuery = await api()
      .get('/api/v1/notifications?foo=bar')
      .set(bearer(tokens.customer));
    expect(unknownQuery.status).toBe(400);

    const anonymous = await api().get('/api/v1/notifications');
    expect(anonymous.status).toBe(401);
  });
});
